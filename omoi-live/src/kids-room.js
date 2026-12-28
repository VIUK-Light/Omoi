// Kids は通常の提出・チャットと独立した進行。端末は班内の番号で区別する。
import { randomToken } from "./room-code.js";
import { verifyTurnstile } from "./turnstile.js";
import { validGroupCount } from "./group-count.js";

const STEPS = 3;
const OPINION_MAX = 180;
const TEACHER = "teacher";

export function kidsSettings({ cards, groupCount }) {
    if (!Array.isArray(cards) || cards.length < 1 || cards.length > 3 ||
        cards.some(n => typeof n !== "string" || !/^(0[1-9]|1[0-8])$/.test(n)) ||
        new Set(cards).size !== cards.length || !validGroupCount(groupCount)) {
        throw new Error("invalid Kids lesson");
    }
    return { cards, groups: Array.from({ length: groupCount }, () => ({
        position: 0, representative: null, opinions: {}, discussions: {}
    })) };
}

function connectedIds(server) {
    const ids = new Set();
    for (const socket of server.state.getWebSockets()) {
        if (socket.readyState === WebSocket.OPEN) ids.add(socket.deserializeAttachment()?.kids);
    }
    return ids;
}

// 班の変更で空いた番号は再利用しない。先生の古い画面で別の子を動かさないため。
function assignGroup({ kids, participants }, member, number) {
    const group = kids.groups[number - 1];
    member.group = number;
    if (!group) {
        member.number = participants.length + 1;
        return;
    }
    group.lastNumber ??= Math.max(0, ...participants.filter(p => p.group === number && p !== member).map(p => p.number));
    member.number = ++group.lastNumber;
    group.representative ??= member.number;
}

function invalidateVotes(votes, number) {
    // 未投票と区別して、選び直す必要がある子にだけ知らせる。
    for (const voter in votes) if (votes[voter] === number) votes[voter] = null;
}

// 未選択の意見は先生と自分の班だけ。共有は先生が確認した時点の内容で固定する。
export function kidsSnapshot(server, attachment) {
    const id = attachment?.kids;
    if (!id) return null;
    const { kids, participants, phase } = server.room;
    if (phase === "ended") return { phase };
    const { cards, groups, position, spotlight } = kids;
    const common = { phase, cards, position, spotlight, groupCount: groups.length };
    if (id === TEACHER) {
        const online = connectedIds(server);
        const card = cards[Math.floor(position / STEPS)];
        return {
            ...common, teacher: true,
            count: participants.filter(p => online.has(p.id)).length,
            groups: groups.map((g, i) => ({
                position: g.position, representative: g.representative,
                members: participants.filter(p => p.group === i + 1)
                    .map(p => ({ number: p.number, connected: online.has(p.id) })),
                opinion: g.opinions[card] || ""
            }))
        };
    }
    const member = participants.find(p => p.id === id);
    if (!member) return null;
    const group = groups[member.group - 1];
    if (!group) return common;
    const card = cards[Math.floor(group.position / STEPS)];
    const discussion = group.discussions[card];
    const votes = Object.values(discussion?.votes ?? {});
    return {
        ...common, position: group.position, group: member.group, number: member.number,
        representative: group.representative === member.number,
        opinion: group.opinions[card] || "",
        groupSize: participants.filter(p => p.group === member.group).length,
        ideas: Object.entries(discussion?.ideas ?? {}).map(([n, text]) => ({
            number: Number(n), text, count: votes.filter(v => v === Number(n)).length
        })),
        vote: discussion?.votes[member.number] ?? null,
        revote: discussion?.votes[member.number] === null
    };
}

async function join(server, ws, data, limit) {
    const room = server.room;
    const { kids, participants } = room;
    function reject(message, code) {
        server.sendError(ws, message, code);
        ws.close(1008, code);
    }
    if (data.hostKey != null) {
        if (data.hostKey !== kids.hostKey) return reject("先生の画面から開き直してください。", "invalid-host");
        ws.serializeAttachment({ kids: TEACHER });
    } else {
        let member = participants.find(p => p.id === data.ticket);
        if (!member) {
            if (data.ticket) return reject("もう一度入りなおしてね。", "invalid-ticket");
            const group = data.group;
            if (!(Number.isInteger(group) && (kids.groups.length ? group >= 1 && group <= kids.groups.length : group === 0))) {
                return reject("グループをえらんでね。", "invalid-group");
            }
            const check = await verifyTurnstile(server.env, data.turnstileToken, null);
            if (!server.canAdmit(ws, room)) return;
            if (!check.ok) return reject("入室の確認ができませんでした。もう一度お試しください。", "turnstile");
            if (participants.length >= limit) return reject("教室がいっぱいです。", "full");
            member = { id: randomToken(24) };
            assignGroup(room, member, group);
            participants.push(member);
            ws.serializeAttachment({ kids: member.id });
            await server.save();
            if (server.room !== room || room.phase === "ended" || ws.readyState !== WebSocket.OPEN) return;
        } else {
            ws.serializeAttachment({ kids: member.id });
        }
        ws.send(JSON.stringify({ t: "kids-ticket", ticket: member.id }));
    }
    server.broadcast();
}

export async function handleKidsMessage(server, ws, data, attachment, limit) {
    const room = server.room;
    const { kids, participants } = room;
    const id = attachment?.kids;
    const deny = () => server.sendError(ws, "この操作はできません。", "forbidden");
    if (!id) return data.t === "kids-join" ? join(server, ws, data, limit) : deny();
    if (data.t === "ping") return ws.send(JSON.stringify({ t: "pong" }));
    const teacher = id === TEACHER;
    const member = participants.find(p => p.id === id);
    const { groups, cards } = kids;
    const group = Number.isInteger(data.group) ? groups[data.group - 1] : null;
    const representative = group && member?.group === data.group && group.representative === member.number;
    const card = cards[Math.floor(kids.position / STEPS)];
    const acknowledge = () => ws.send(JSON.stringify({ t: "state", state: kidsSnapshot(server, attachment) }));
    const stale = () => {
        acknowledge();
        server.sendError(ws, "画面が変わりました。もう一度たしかめてください。", "stale");
    };
    switch (data.t) {
        case "kids-move": {
            const all = data.group === 0;
            if (!(all ? teacher : group && (teacher || representative))) return deny();
            const target = all ? kids : group;
            if (data.from !== target.position) return stale();
            if (!Number.isInteger(data.to) || data.to < 0 || data.to >= cards.length * STEPS ||
                (!teacher && (kids.spotlight || Math.abs(data.to - data.from) !== 1))) return deny();
            if (target.position === data.to && (!all || (!kids.spotlight &&
                groups.every(item => item.position === data.to)))) return acknowledge();
            target.position = data.to;
            if (all) {
                for (const other of groups) other.position = data.to;
                kids.spotlight = null;
            }
            break;
        }
        case "kids-representative": {
            if (!teacher || !group) return deny();
            const candidate = participants.find(p => p.group === data.group && p.number === data.number);
            if (!candidate || !connectedIds(server).has(candidate.id)) return stale();
            if (group.representative === candidate.number) return acknowledge();
            group.representative = candidate.number;
            break;
        }
        case "kids-transfer": {
            if (!teacher || !group || !Number.isInteger(data.toGroup) ||
                !groups[data.toGroup - 1] || data.toGroup === data.group) return deny();
            const child = participants.find(p => p.group === data.group && p.number === data.number);
            if (!child) return stale();
            // 提出したまとめは元の班に残し、全カードの個人案・投票は取り除く。
            for (const { ideas, votes } of Object.values(group.discussions)) {
                delete ideas[child.number];
                delete votes[child.number];
                invalidateVotes(votes, child.number);
            }
            if (group.representative === child.number) {
                const remaining = participants.filter(p => p.group === data.group && p !== child);
                const online = connectedIds(server);
                group.representative = (remaining.find(p => online.has(p.id)) ?? remaining[0])?.number ?? null;
            }
            assignGroup(room, child, data.toGroup);
            break;
        }
        case "kids-idea":
        case "kids-vote": {
            if (!group || member?.group !== data.group || kids.spotlight ||
                participants.filter(p => p.group === member.group).length < 2) return deny();
            if (data.card !== cards[Math.floor(group.position / STEPS)]) return stale();
            const discussion = group.discussions[data.card] ??= { ideas: {}, votes: {} };
            const { ideas, votes } = discussion;
            if (data.t === "kids-idea") {
                if (typeof data.text !== "string" || !data.text.trim() || data.text.length > OPINION_MAX) return deny();
                if (ideas[member.number] === data.text.trim()) return acknowledge();
                ideas[member.number] = data.text.trim();
                // 変更前の案への票を、別の内容に引き継がない。
                invalidateVotes(votes, member.number);
            } else {
                if (!Number.isInteger(data.number) || !ideas[data.number] || ideas[data.number] !== data.text) return stale();
                if (votes[member.number] === data.number) return acknowledge();
                votes[member.number] = data.number;
            }
            break;
        }
        case "kids-opinion": {
            if (!representative || kids.spotlight || typeof data.text !== "string" ||
                !data.text.trim() || data.text.length > OPINION_MAX) return deny();
            if (data.card !== cards[Math.floor(group.position / STEPS)]) return stale();
            // 1枚につき1班1件。送り直したときは前の文を残さない。
            if (group.opinions[data.card] === data.text.trim()) return acknowledge();
            group.opinions[data.card] = data.text.trim();
            break;
        }
        case "kids-share":
            if (!teacher || !group) return deny();
            if (data.card !== card || !group.opinions[card] || data.text !== group.opinions[card]) return stale();
            if (kids.spotlight?.group === data.group && kids.spotlight.card === card &&
                kids.spotlight.text === data.text) return acknowledge();
            kids.spotlight = { group: data.group, card, text: group.opinions[card] };
            break;
        case "kids-hide":
            if (!teacher) return deny();
            if (!kids.spotlight) return acknowledge();
            kids.spotlight = null;
            break;
        case "end":
            if (!teacher) return deny();
            room.phase = "ended";
            return server.destroy();
        default: return deny();
    }
    await server.save();
    server.broadcast();
}
