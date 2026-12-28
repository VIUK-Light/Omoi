import { verifyTurnstile } from "./turnstile.js";
import { validClassroomPassword, verifyClassroomPassword } from "./classroom-password.js";
import { CODE_LENGTH, randomToken } from "./room-code.js";
import { handleKidsMessage, kidsSnapshot } from "./kids-room.js";
import { validGroupCount } from "./group-count.js";

// RoomDO: 対話モードのルーム1つぶんの状態とWebSocket同期を担う。
// 通常の対話は2人以上で始まり、授業では教師が進行を担当する。
// 揮発性の設計:
// - 入力内容はこのDOのstorageにだけ存在する（他の保存先はない）
// - 無操作から3時間で storage 全削除（アラーム）
const NAME_MAX = 20;
const ANSWER_MAX = 1000;
const CLASSROOM_STUDENT_LIMIT = 40;
const GROUP_MESSAGE_MAX = 500;
const GROUP_HISTORY_LIMIT = 100;
const ANSWER_HISTORY_PAGE_SIZE = 10;
const INACTIVITY_MS = 3 * 60 * 60 * 1000;
const MIN_LIVE_PARTICIPANTS = 2;
const RECONNECT_GRACE_MS = 20 * 1000;
const AUTH_TIMEOUT_MS = 15_000;
const MAX_PENDING = 48; // 教師・投影画面・40人の一斉入室を許す
const MAX_CONNECTIONS = 96;
const MAX_JOIN_ATTEMPTS = 8;
const MAX_MESSAGE_LENGTH = 16 * 1024;

function joined(attachment) {
    return Boolean(attachment?.pid || attachment?.kids || attachment?.presentation);
}

function consume(bucket, now, capacity, perSecond) {
    const elapsed = Math.max(0, now - (bucket.time ?? now));
    bucket.time = now;
    bucket.tokens = Math.min(capacity, (bucket.tokens ?? capacity) + elapsed * perSecond / 1000);
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
}

function answerHistoryKey(qIndex) {
    return `answer-history:${qIndex}`;
}

function removedParticipantKey(id) {
    return `removed-participant:${id}`;
}

function normalizeRosterNumber(value) {
    if (typeof value === "string") {
        const digits = value.trim();
        if (!/^[0-9０-９]+$/.test(digits)) return null;
        value = Number(digits.normalize("NFKC"));
    }
    return Number.isInteger(value) && value >= 1 && value <= 999 ? value : null;
}

function classroomAnswerVisibility(classroom, participantId) {
    if (classroom.groupCodes?.length) return "group";
    return classroom.visibility === "class" && classroom.answerEpochs[participantId] === classroom.visibilityEpoch
        ? "class" : "teacher";
}

export class RoomDO {
    constructor(state, env) {
        this.state = state;
        this.env = env;
        this.room = undefined; // 遅延ロード
        this.roomBudget = {};
        this.teacherBudget = {};
    }

    async ensureRoom() {
        if (this.room !== undefined) return this.room;
        this.room = (await this.state.storage.get("room")) ?? null;
        return this.room;
    }

    nextAlarmAt() {
        const room = this.room;
        let next = room.lastActivity + INACTIVITY_MS;
        for (const p of room.participants) {
            if (p.offline === true && p.reconnectUntil) next = Math.min(next, p.reconnectUntil);
        }
        for (const ws of this.state.getWebSockets()) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            const deadline = ws.deserializeAttachment()?.authUntil;
            if (deadline) next = Math.min(next, deadline);
        }
        return next;
    }

    async save({ touch = true, entries } = {}) {
        if (touch) this.room.lastActivity = Date.now();
        const alarmAt = this.nextAlarmAt();
        const storage = this.state.storage;
        await Promise.all([
            entries ? storage.put({ ...entries, room: this.room }) : storage.put("room", this.room),
            storage.setAlarm(alarmAt)
        ]);
    }

    async alarm() {
        const room = await this.ensureRoom();
        if (!room) return;
        const now = Date.now();
        if (now >= room.lastActivity + INACTIVITY_MS) {
            if (room.kids) room.phase = "ended";
            await this.destroy();
            return;
        }
        // 認証待ち・再接続・無操作の期限を同じアラームで管理する。期限切れは活動に含めない。
        for (const ws of this.state.getWebSockets()) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            const attachment = ws.deserializeAttachment();
            if (attachment?.authUntil <= now) this.expireAdmission(ws);
        }
        if (!room.classroom && room.participants.some(p => p.offline && p.reconnectUntil && p.reconnectUntil <= now)) {
            await this.applyAndBroadcast({ touch: false });
        } else {
            await this.state.storage.setAlarm(this.nextAlarmAt());
        }
    }

    async destroy() {
        await this.state.storage.deleteAll();
        if (this.room?.phase === "ended") this.broadcast();
        this.room = null;
        for (const ws of this.state.getWebSockets()) {
            try { ws.close(1000, "room ended"); } catch (e) { /* ignore */ }
        }
    }

    // 終了しかけの接続は close イベント中も一覧に残るため、判定から除く。
    // ロビーに残った過去の参加記録や同じ人の接続を2人目として数えない。
    refreshConnections(excludedSocket, now = Date.now()) {
        const room = this.room;
        const pids = new Set();
        for (const ws of this.state.getWebSockets()) {
            if (ws === excludedSocket || ws.readyState !== WebSocket.OPEN) continue;
            try {
                const pid = ws.deserializeAttachment()?.pid;
                if (pid) pids.add(pid);
            } catch (e) { /* 閉じた接続は数えない */ }
        }
        for (const p of room.participants) {
            const wasOffline = p.offline === true;
            p.offline = !pids.has(p.id);
            if (!room.classroom && room.phase === "active" && p.offline && !wasOffline) {
                p.reconnectUntil = now + RECONNECT_GRACE_MS;
            } else if (!p.offline || p.reconnectUntil <= now) {
                delete p.reconnectUntil;
            }
        }
    }

    // チェック状況から、自動で進められるものを進める。
    evaluate(excludedSocket) {
        const room = this.room;
        if (room.classroom) return;
        this.refreshConnections(excludedSocket);
        const connected = room.participants.filter(p => p.offline !== true);
        if (room.phase === "lobby") {
            if (new Set(connected.map(p => p.id)).size >= MIN_LIVE_PARTICIPANTS && connected.every(p => p.lobbyReady)) {
                room.phase = "active";
            }
            return;
        }
        if (room.phase !== "active" || connected.length === 0) return;
        // 一時切断では、猶予中の参加者の提出・確認も待つ。
        const waiting = room.participants.filter(p => !p.offline || p.reconnectUntil);
        const qIndex = room.qIndex;
        if (!room.revealed[qIndex]) {
            // 全員が書き終えたら（空欄のままでも）一斉公開
            const answers = room.answers[qIndex] ?? {};
            if (waiting.every(p => typeof answers[p.id] === "string")) {
                room.revealed[qIndex] = true;
            }
            return;
        }
        // 全員が「次へ」にチェックしたら次の問いへ。最後の問いなら対話を終える
        const nextOk = room.nextOk[qIndex] ?? {};
        if (waiting.every(p => nextOk[p.id] === true)) {
            if (qIndex + 1 < room.questions.length) {
                room.qIndex = qIndex + 1;
            } else {
                room.phase = "ended";
            }
        }
    }

    // 終了時は保存済みの回答を削除してから、参加者へ終了を通知する。
    async applyAndBroadcast({ touch = true, excludedSocket, entries } = {}) {
        this.evaluate(excludedSocket);
        if (this.room.phase === "ended") {
            await this.destroy();
            return;
        }
        await this.save({ touch, entries });
        this.broadcast();
    }

    participantFor(attachment) {
        const pid = attachment?.pid;
        if (!pid) return null;
        return this.room?.participants.find(p => p.id === pid && p.offline !== true) ?? null;
    }

    // 接続ごとに見せないものを除いたスナップショット。
    // participants には各自のチェック状況も載せる（全員が同じ情報を持つ）
    snapshotFor(attachment) {
        if (this.room.kids) return kidsSnapshot(this, attachment);
        if (attachment?.presentation) return this.presentationSnapshot();
        const me = this.participantFor(attachment);
        if (!me) return null;
        const room = this.room;
        const qIndex = room.qIndex;
        const answers = room.answers[qIndex] ?? {};
        const nextOk = room.nextOk[qIndex] ?? {};
        const classroom = room.classroom;
        // 生徒には授業開始後、グループ討議では所属確定後に問いを送る。
        const canReadQuestion = !classroom || me.role === "teacher" ||
            (room.phase === "active" && (!classroom.groupCodes?.length || me.group));
        const question = canReadQuestion ? room.questions[qIndex] : null;
        const snapshot = {
            phase: room.phase,
            total: room.questions.length,
            qIndex,
            question: question?.question ?? null,
            scenario: question?.scenario ?? "",
            hints: question?.hints ?? [],
            summary: question?.summary ?? [],
            detail: question?.detail ?? "",
            sources: question?.sources ?? [],
            terms: question?.terms ?? [],
            participants: room.participants.map(p => ({
                id: p.id,
                name: p.name,
                ...(room.classroom ? { role: p.role } : {}),
                ...(classroom?.rosterNumberRequired && me.role === "teacher" && p.rosterNumber != null
                    ? { rosterNumber: p.rosterNumber } : {}),
                ...(p.group && (me.role === "teacher" || p.group === me.group) ? { group: p.group } : {}),
                connected: p.offline !== true,
                ...(!classroom && p.offline && p.reconnectUntil ? { reconnecting: true } : {}),
                lobbyReady: p.lobbyReady,
                submitted: typeof answers[p.id] === "string",
                nextOk: nextOk[p.id] === true
            })),
            revealed: Boolean(room.revealed[qIndex]),
            myAnswer: typeof answers[me.id] === "string" ? answers[me.id] : null,
            answers: null
        };
        if (room.classroom) return this.classroomSnapshot(snapshot, me, answers);
        if (snapshot.revealed) {
            snapshot.answers = room.participants.map(p => ({
                id: p.id,
                name: p.name,
                text: typeof answers[p.id] === "string" ? answers[p.id] : null
            }));
        }
        return snapshot;
    }

    classroomSnapshot(snapshot, me, answers) {
        const classroom = this.room.classroom;
        const teacher = me.role === "teacher";
        const groupCount = classroom.groupCodes?.length ?? 0;
        const discussionOpen = groupCount > 0 && snapshot.phase === "active" && snapshot.revealed;
        const visibleAnswers = this.classroomAnswers(answers, snapshot.revealed, me);
        return {
            ...snapshot,
            participants: groupCount && !teacher && snapshot.phase === "active"
                ? snapshot.participants.filter(p => p.id === me.id || (me.group && p.group === me.group))
                : snapshot.participants,
            mode: "classroom",
            role: me.role,
            passwordRequired: Boolean(classroom.passwordVerifier),
            ...(classroom.rosterNumberRequired ? { rosterNumberRequired: true } : {}),
            studentLimit: CLASSROOM_STUDENT_LIMIT,
            groupCount,
            group: me.group ?? null,
            ...(teacher ? { groupCodes: classroom.groupCodes ?? [], waitForAll: Boolean(classroom.waitForAll) } : {}),
            ...(teacher && classroom.admissionCode && snapshot.phase !== "ended"
                ? { admissionCode: classroom.admissionCode } : {}),
            ...(teacher && discussionOpen ? { teacherGroupMessages: classroom.groupMessages ?? {} } : {}),
            ...(!teacher && discussionOpen && me.group
                ? { groupMessages: classroom.groupMessages?.[me.group] ?? [] } : {}),
            visibility: classroom.visibility,
            visibilityEpoch: classroom.visibilityEpoch,
            myAnswerVisibility: snapshot.myAnswer === null ? null : classroomAnswerVisibility(classroom, me.id),
            spotlightId: visibleAnswers?.some(answer => answer.id === classroom.spotlightId)
                ? classroom.spotlightId : null,
            answers: visibleAnswers
        };
    }

    classroomAnswers(answers, revealed, viewer) {
        const { classroom, phase, participants } = this.room;
        const teacher = viewer?.role === "teacher";
        if (phase !== "active" || (!teacher && !revealed)) return null;
        const visible = participants
            .filter(p => typeof answers[p.id] === "string")
            .map(p => ({ id: p.id, name: p.name, text: answers[p.id], visibility: classroomAnswerVisibility(classroom, p.id),
                ...(p.group ? { group: p.group } : {}) }))
            .filter(answer => teacher || answer.visibility === "class" ||
                (answer.visibility === "group" && viewer?.group && answer.group === viewer.group));
        if (teacher) {
            for (const [id, text] of Object.entries(answers)) {
                const author = classroom.removedAuthors?.[id];
                if (author) visible.push({ id, text, ...author, removed: true, visibility: "teacher" });
            }
            // 公開後に範囲を狭めても、教師の記録には実際の公開先を残す。
            for (const answer of visible) {
                const publishedTo = classroom.publishedTo?.[answer.id];
                if (publishedTo) answer.publishedTo = publishedTo;
            }
        }
        return visible;
    }

    presentationSnapshot() {
        const { classroom, phase, qIndex, questions, answers, revealed } = this.room;
        if (phase !== "active") return { phase };
        const visible = this.classroomAnswers(answers[qIndex] ?? {}, revealed[qIndex], null) ?? [];
        const spotlight = visible.find(answer => answer.id === classroom.spotlightId);
        return {
            phase,
            qIndex,
            total: questions.length,
            question: questions[qIndex].question,
            scenario: questions[qIndex].scenario,
            revealed: Boolean(revealed[qIndex]),
            answers: visible.map(({ name, text }) => ({ name, text })),
            spotlight: spotlight ? { name: spotlight.name, text: spotlight.text } : null
        };
    }

    broadcast(group) {
        for (const ws of this.state.getWebSockets()) {
            try {
                if (ws.readyState !== WebSocket.OPEN) continue;
                const attachment = ws.deserializeAttachment();
                if (group) {
                    const participant = this.participantFor(attachment);
                    if (participant?.role !== "teacher" && participant?.group !== group) continue;
                }
                const snapshot = this.snapshotFor(attachment);
                if (snapshot) ws.send(JSON.stringify({ t: "state", state: snapshot }));
            } catch (e) { /* 切断済みは次のイベントで処理される */ }
        }
    }

    sendError(ws, message, code) {
        try { ws.send(JSON.stringify({ t: "error", message, code })); } catch (e) { /* ignore */ }
    }

    async fetch(request) {
        const url = new URL(request.url);

        // ホストからの初期投入
        if (url.pathname === "/setup" && request.method === "POST") {
            const body = await request.json();
            const room = await this.ensureRoom();
            if (room) return new Response(JSON.stringify({ occupied: true }), { status: 409 });
            if (body.mode === "kids") {
                this.room = {
                    phase: "active", participants: [],
                    kids: { ...body.kids, hostKey: body.hostKey, position: 0, spotlight: null }
                };
                await this.save();
                return Response.json({ ok: true });
            }
            if (!Array.isArray(body.questions) || body.questions.length === 0 ||
                typeof body.hostKey !== "string" || !body.hostKey) {
                return new Response("invalid", { status: 400 });
            }
            this.room = {
                createdAt: Date.now(),
                lastActivity: Date.now(),
                phase: "lobby",
                qIndex: 0,
                questions: body.questions,
                participants: [],
                answers: {},
                nextOk: {},
                revealed: {}
            };
            if (body.mode === "classroom") {
                this.room.classroom = {
                    hostKey: body.hostKey,
                    passwordVerifier: body.passwordVerifier ?? null,
                    rosterNumberRequired: body.rosterNumberRequired === true,
                    visibility: "teacher",
                    visibilityEpoch: 0,
                    answerEpochs: {},
                    spotlightId: null
                };
            }
            await this.save();
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }

        if (url.pathname === "/access" && request.method === "GET") {
            const room = await this.ensureRoom();
            const headers = { "Cache-Control": "no-store" };
            if (!room || room.phase === "ended") return new Response(null, { status: 404, headers });
            if (room.kids) return Response.json({ mode: "kids", groupCount: room.kids.groups.length }, { headers });
            return Response.json({
                passwordRequired: Boolean(room.classroom?.passwordVerifier),
                ...(room.classroom ? { mode: "classroom" } : {}),
                ...(room.classroom?.admissionCode ? { admissionCodeRequired: true } : {}),
                ...(room.classroom?.rosterNumberRequired ? { rosterNumberRequired: true } : {})
            }, { headers });
        }

        // WebSocket（Workerからは元のパス /api/rooms/:code/ws のまま転送される）
        if (url.pathname.endsWith("/ws")) {
            const room = await this.ensureRoom();
            const sockets = this.state.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN);
            if (sockets.length >= MAX_CONNECTIONS ||
                sockets.filter(ws => !joined(ws.deserializeAttachment())).length >= MAX_PENDING) {
                return new Response("room busy", { status: 429, headers: { "Retry-After": "15" } });
            }
            const pair = new WebSocketPair();
            const client = pair[0];
            const server = pair[1];

            this.state.acceptWebSocket(server);
            if (!room || room.phase === "ended") {
                this.sendError(server, "ルームが見つかりません。コードを確認してください。");
                try { server.close(1008, "not found"); } catch (e) { /* ignore */ }
            } else {
                server.serializeAttachment({ authUntil: Date.now() + AUTH_TIMEOUT_MS });
                await this.state.storage.setAlarm(this.nextAlarmAt());
            }
            return new Response(null, { status: 101, webSocket: client });
        }

        return new Response("not found", { status: 404 });
    }

    expireAdmission(ws) {
        this.sendError(ws, "入室の確認が時間内に完了しませんでした。もう一度入室してください。", "admission-timeout");
        ws.close(1008, "admission timeout");
    }

    canAdmit(ws, room) {
        if (this.room !== room || room.phase === "ended" || ws.readyState !== WebSocket.OPEN) return false;
        const pending = ws.deserializeAttachment();
        if (joined(pending)) return false;
        if (pending?.authUntil <= Date.now()) {
            this.expireAdmission(ws);
            return false;
        }
        return true;
    }

    async admit(ws, room, data, pending) {
        if (!this.canAdmit(ws, room) || pending?.checking) return;
        const valid = room.kids ? data.t === "kids-join" : data.t === "hello" || data.t === "present";
        const attempts = (pending?.attempts ?? 0) + 1;
        if (!valid || attempts > MAX_JOIN_ATTEMPTS) {
            ws.close(1008, "admission required");
            return;
        }
        // 非同期の検証中に届いた別の参加要求で、認証処理を重複させない。
        const ticket = { authUntil: pending?.authUntil ?? Date.now() + AUTH_TIMEOUT_MS, attempts };
        ws.serializeAttachment({ ...ticket, checking: true });
        try {
            if (room.kids) return await handleKidsMessage(this, ws, data, pending, CLASSROOM_STUDENT_LIMIT);
            if (data.t === "present") return this.handlePresentation(ws, data);
            return await this.handleHello(ws, data);
        } finally {
            if (ws.readyState === WebSocket.OPEN && ws.deserializeAttachment()?.checking) {
                ws.serializeAttachment(ticket);
            }
        }
    }

    allowMessage(ws, attachment, teacher, type) {
        // 接続ごとの枠は休止後も保持。部屋全体の枠は数秒で全回復し、教師の操作枠は独立させる。
        const now = Date.now();
        const budget = attachment.budget ??= {};
        const allowed = consume(budget, now, teacher ? 32 : 16, teacher ? 8 : 4) &&
            (teacher ? consume(this.teacherBudget, now, 40, 10) : consume(this.roomBudget, now, 96, 40));
        budget.rejected = allowed ? 0 : (budget.rejected ?? 0) + 1;
        ws.serializeAttachment(attachment);
        if (!allowed) {
            // 個別の送信待ち表示がある操作は、対応するエラーで再試行できる状態に戻す。
            const code = type === "group-message" ? "group-message-rate"
                : type === "rename-participant" || type === "remove-participant" ? "participant-rate" : "message-rate";
            this.sendError(ws, "少し待ってからもう一度操作してください。", code);
            if (budget.rejected >= 3) ws.close(1008, "message rate");
        }
        return allowed;
    }

    async webSocketMessage(ws, message) {
        const room = await this.ensureRoom();
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!room || room.phase === "ended") {
            await this.sendError(ws, "ルームは終了しました。");
            ws.close(1008, "gone");
            return;
        }
        if (typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) {
            ws.close(1009, "invalid message size");
            return;
        }
        const attachment = ws.deserializeAttachment();
        if (attachment?.presentation || attachment?.checking) return;
        let data;
        try {
            data = JSON.parse(message);
        } catch (e) {
            ws.close(1007, "invalid JSON");
            return;
        }
        if (!data || typeof data !== "object") return;
        if (!joined(attachment)) return this.admit(ws, room, data, attachment);
        const me = this.participantFor(attachment);
        // 教師端末の回答履歴は、再接続時に複数ページを連続で読み取る。
        if (me?.role === "teacher" && data.t === "classroom-answer-history") {
            return this.handleClassroomAnswerHistory(ws, me, data);
        }
        const teacher = me?.role === "teacher" || attachment.kids === "teacher";
        if (!this.allowMessage(ws, attachment, teacher, data.t)) return;
        if (room.kids) return handleKidsMessage(this, ws, data, attachment, CLASSROOM_STUDENT_LIMIT);
        switch (data.t) {
            case "present":
            case "hello": return this.sendError(ws, "この接続は入室済みです。", "already-joined");
            case "ready": return await this.handleReady(ws, me);
            case "start": return await this.handleStart(ws, me);
            case "classroom-settings": return await this.handleClassroomSettings(ws, me, data);
            case "rename-participant": return await this.handleRenameParticipant(ws, me, data);
            case "remove-participant": return await this.handleRemoveParticipant(ws, me, data);
            case "classroom-answer-history": return await this.handleClassroomAnswerHistory(ws, me, data);
            case "group-join": return await this.handleGroupJoin(ws, me, data);
            case "group-message": return await this.handleGroupMessage(ws, me, data);
            case "visibility": return await this.handleVisibility(ws, me, data);
            case "answer": return await this.handleAnswer(ws, me, data);
            case "reveal": return await this.handleReveal(ws, me, data);
            case "spotlight": return await this.handleSpotlight(ws, me, data);
            case "advance": return await this.handleAdvance(ws, me, data);
            case "end": return await this.handleEnd(ws, me);
            case "leave": return await this.handleLeave(ws, me);
            case "ping": try { ws.send(JSON.stringify({ t: "pong" })); } catch (e) { /* ignore */ } return;
            default: return;
        }
    }

    handlePresentation(ws, data) {
        const key = this.room.classroom?.presentationKey;
        if (!key || data.key !== key) {
            this.sendError(ws, "投影用リンクが無効です。先生の画面から開き直してください。", "invalid-presentation-key");
            ws.close(1008, "invalid presentation key");
            return;
        }
        ws.serializeAttachment({ presentation: true });
        ws.send(JSON.stringify({ t: "state", state: this.presentationSnapshot() }));
    }

    async handleHello(ws, data) {
        const room = this.room;
        const classroom = room.classroom;
        const hasHostKey = Boolean(classroom && data.hostKey != null);
        if (hasHostKey && data.hostKey !== classroom.hostKey) {
            return this.sendError(ws, "教師用リンクを確認してください。", "invalid-host-key");
        }
        const prevId = typeof data.prevId === "string" ? data.prevId : null;
        const prevToken = typeof data.token === "string" ? data.token : null;
        const resumed = hasHostKey
            ? room.participants.find(p => p.role === "teacher")
            : prevId && prevToken && room.participants.find(p => p.id === prevId && p.token === prevToken);
        if (classroom && !hasHostKey && !resumed && prevId?.length === 36 && prevToken?.length === 36) {
            // 強制退室時に接続していなかった生徒も、同じセッションでは復帰させない。
            const removedToken = await this.state.storage.get(removedParticipantKey(prevId));
            if (!this.canAdmit(ws, room)) return;
            if (removedToken === prevToken) return this.notifyRemoved(ws);
        }
        const name = resumed
            ? resumed.name
            : (typeof data.name === "string" ? data.name.trim() : "");

        if (!resumed && (!name || name.length > NAME_MAX)) {
            return this.sendError(ws, classroom ? "名前は1〜20文字で入力してください。" : "ニックネームは1〜20文字で入力してください。");
        }
        let rosterNumber = null;
        // 新規参加者には Turnstile 検証を要求する（再接続と教師用リンクからの入室はスキップ）。
        // シークレット未設定は fail-closed（テストモードのみ明示的にスキップ）
        if (!resumed && !hasHostKey) {
            const passwordVerifier = classroom?.passwordVerifier;
            if (passwordVerifier && !data.password) {
                return this.sendError(ws, "先生から受け取ったパスワードを入力してください。", "password-required");
            }
            if (classroom?.rosterNumberRequired) {
                rosterNumber = normalizeRosterNumber(data.rosterNumber);
                if (rosterNumber === null) {
                    return this.sendError(ws, "名簿番号は1〜999の数字で入力してください。", "invalid-roster-number");
                }
            }
            const check = await verifyTurnstile(this.env, data.turnstileToken, null);
            // 入室確認中にルームが終了したり、接続が閉じたりすることがある。
            if (!this.canAdmit(ws, room)) return;
            if (!check.ok) {
                const message = check.reason === "turnstile-not-configured"
                    ? "入室の確認をする設定が完了していません。管理者にお問い合わせください。"
                    : "入室の確認に失敗しました。ページを再読み込みして、もう一度お試しください。";
                await this.sendError(ws, message);
                try { ws.close(1008, "turnstile"); } catch (e) { /* ignore */ }
                return;
            }
            if (passwordVerifier) {
                const matches = validClassroomPassword(data.password) && await verifyClassroomPassword(data.password, passwordVerifier);
                if (!this.canAdmit(ws, room)) return;
                if (!matches) return this.sendError(ws, "パスワードが違います。先生から受け取ったパスワードを確認してください。", "invalid-password");
            }
        }
        if (classroom && !resumed && !hasHostKey) {
            // 検証中の強制退出や他の人の入室も反映し、確認から更新までの間は待機しない。
            if (room.participants.filter(p => p.role === "student").length >= CLASSROOM_STUDENT_LIMIT) {
                return this.sendError(ws, "この授業は生徒40名に達しました。", "room-full");
            }
            if (classroom.admissionCode) {
                if (typeof data.admissionCode !== "string" ||
                    data.admissionCode.trim().toUpperCase() !== classroom.admissionCode) {
                    return this.sendError(ws, "先生から新しい個別の入室コードを受け取ってください。", "admission-required");
                }
                classroom.admissionCode = randomToken(8);
            }
        }
        const id = resumed ? resumed.id : crypto.randomUUID();
        const pid = resumed || classroom ? id : id.slice(0, 8);
        const token = resumed ? resumed.token : crypto.randomUUID();
        const role = resumed?.role ?? (hasHostKey ? "teacher" : "student");
        if (resumed) {
            resumed.offline = false;
            delete resumed.reconnectUntil;
            // 前の接続が残っていれば閉じる（切断の検出が遅れても別人にならないように）
            for (const other of this.state.getWebSockets()) {
                if (other === ws) continue;
                try {
                    if (other.deserializeAttachment()?.pid !== pid) continue;
                    other.serializeAttachment(null);
                    other.send(JSON.stringify({ t: "superseded" }));
                    other.close(4001, "superseded");
                } catch (e) { /* 閉じ済みなどは無視する */ }
            }
        } else {
            room.participants.push({
                id: pid,
                token,
                name,
                ...(classroom ? { role } : {}),
                ...(rosterNumber === null ? {} : { rosterNumber }),
                offline: false,
                lobbyReady: false,
                joinedAt: Date.now()
            });
        }
        if (role === "teacher") classroom.presentationKey ??= crypto.randomUUID();
        ws.serializeAttachment({ pid });
        this.evaluate();
        if (room.phase === "ended") {
            await this.destroy();
            return;
        }
        await this.save();
        try {
            const currentAttachment = ws.deserializeAttachment();
            const snapshot = currentAttachment?.pid === pid ? this.snapshotFor(currentAttachment) : null;
            if (snapshot) {
                ws.send(JSON.stringify({
                    t: "welcome",
                    you: { id: pid, token, name, ...(classroom ? { role } : {}) },
                    ...(role === "teacher" ? { presentationKey: classroom.presentationKey } : {}),
                    state: snapshot
                }));
            }
        } catch (e) { /* ignore */ }
        this.broadcast();
    }

    // ロビーの「準備できた」。2人以上の接続中の全員が付けたら自動で始まる
    async handleReady(ws, me) {
        const room = this.room;
        if (room.classroom || !me || room.phase !== "lobby") {
            await this.sendError(ws, "いまは準備を受け付けられません。");
            return;
        }
        if (me.lobbyReady) {
            // 接続一覧だけ同期し、重複した操作では保存や全体配信をしない。
            this.refreshConnections();
            return;
        }
        me.lobbyReady = true;
        await this.applyAndBroadcast();
    }

    requireTeacher(ws, me) {
        if (this.room.classroom && me?.role === "teacher") return true;
        this.sendError(ws, "この操作は教師だけができます。", "teacher-only");
        return false;
    }

    notifyRemoved(ws) {
        try { ws.send(JSON.stringify({ t: "removed", message: "先生があなたを授業から退室させました。" })); } catch (e) { /* 切断済み */ }
        try { ws.close(4002, "removed"); } catch (e) { /* 切断済み */ }
    }

    async handleRenameParticipant(ws, me, data) {
        if (!this.requireTeacher(ws, me)) return;
        const participant = this.room.participants.find(p => p.id === data.participantId);
        if (!participant) return this.sendError(ws, "この参加者は授業にいません。", "participant-not-found");
        const name = typeof data.name === "string" ? data.name.trim() : "";
        if (!name || name.length > NAME_MAX) {
            return this.sendError(ws, "名前は1〜20文字で入力してください。", "participant-invalid-name");
        }
        if (participant.name !== name) {
            participant.name = name;
            for (const messages of Object.values(this.room.classroom.groupMessages ?? {})) {
                for (const message of messages) {
                    if (message.authorId === participant.id) message.name = name;
                }
            }
            await this.applyAndBroadcast();
        }
        try { ws.send(JSON.stringify({ t: "participant-moderated", action: "rename", participantId: participant.id })); } catch (e) { /* 切断済み */ }
    }

    async handleRemoveParticipant(ws, me, data) {
        if (!this.requireTeacher(ws, me)) return;
        const { classroom, participants, qIndex, answers } = this.room;
        const index = participants.findIndex(p => p.id === data.participantId);
        if (index === -1) return this.sendError(ws, "この参加者は授業にいません。", "participant-not-found");
        const participant = participants[index];
        if (participant.role !== "student") {
            return this.sendError(ws, "強制退室できるのは児童・生徒だけです。", "participant-remove-forbidden");
        }
        const { id, token, name, group, rosterNumber } = participant;
        if (participant.hasAnswered || typeof answers[qIndex]?.[id] === "string") {
            (classroom.removedAuthors ??= {})[id] = {
                name,
                ...(group ? { group } : {}),
                ...(rosterNumber != null ? { rosterNumber } : {})
            };
        }
        participants.splice(index, 1);
        // 共有リンク・パスワードを知っていても、新しい端末からは教師の許可が必要。
        classroom.admissionCode = randomToken(8);
        delete classroom.answerEpochs[id];
        if (classroom.spotlightId === id) classroom.spotlightId = null;
        await this.applyAndBroadcast({ entries: { [removedParticipantKey(id)]: token } });
        for (const other of this.state.getWebSockets()) {
            try {
                if (other.deserializeAttachment()?.pid !== id) continue;
                other.serializeAttachment(null);
                this.notifyRemoved(other);
            } catch (e) { /* 切断済み */ }
        }
        try { ws.send(JSON.stringify({ t: "participant-moderated", action: "remove", participantId: id })); } catch (e) { /* 切断済み */ }
    }

    async handleClassroomAnswerHistory(ws, me, data) {
        if (!this.requireTeacher(ws, me)) return;
        const room = this.room;
        const fromQIndex = data.fromQIndex;
        if (!Number.isInteger(fromQIndex) || fromQIndex < 0 || fromQIndex > room.qIndex) {
            return this.sendError(ws, "読み込む回答の範囲を確認してください。", "answer-history-invalid");
        }
        const nextQIndex = Math.min(fromQIndex + ANSWER_HISTORY_PAGE_SIZE, room.qIndex);
        const indices = Array.from({ length: nextQIndex - fromQIndex }, (_, index) => fromQIndex + index);
        const entries = indices.length ? await this.state.storage.get(indices.map(answerHistoryKey)) : new Map();
        if (this.room !== room || room.phase === "ended" || this.participantFor(ws.deserializeAttachment()) !== me) return;
        const participants = new Map(room.participants.map(p => [p.id, p]));
        const questions = indices.map(qIndex => ({
            qIndex,
            question: room.questions[qIndex].question,
            answers: (entries.get(answerHistoryKey(qIndex)) ?? []).map(answer => {
                const author = participants.get(answer.id) ?? room.classroom.removedAuthors?.[answer.id];
                return author ? { ...answer, name: author.name } : answer;
            })
        }));
        try { ws.send(JSON.stringify({ t: "classroom-answer-history", fromQIndex, nextQIndex, questions })); } catch (e) { /* 切断済み */ }
    }

    matchesQuestion(ws, data) {
        if (data.qIndex === this.room.qIndex) return true;
        this.sendError(ws, "表示中の問いが切り替わりました。", "stale-question");
        return false;
    }

    canManageQuestion(ws, me, data) {
        if (!this.requireTeacher(ws, me) || !this.matchesQuestion(ws, data)) return false;
        if (this.room.phase === "active") return true;
        this.sendError(ws, "いまは問いを操作できません。");
        return false;
    }

    async handleStart(ws, me) {
        if (!this.requireTeacher(ws, me)) return;
        if (this.room.phase !== "lobby") return;
        this.room.phase = "active";
        await this.applyAndBroadcast();
    }

    async handleClassroomSettings(ws, me, data) {
        if (!this.requireTeacher(ws, me)) return;
        const { classroom, phase, participants } = this.room;
        const { groupCount, waitForAll } = data;
        if ((waitForAll !== undefined && typeof waitForAll !== "boolean") ||
            (groupCount !== undefined && (phase !== "lobby" || !validGroupCount(groupCount)))) {
            return this.sendError(ws, "授業の設定を確認してください。");
        }
        if ((groupCount === undefined || groupCount === (classroom.groupCodes?.length ?? 0)) &&
            (waitForAll === undefined || waitForAll === Boolean(classroom.waitForAll))) return;
        if (groupCount !== undefined) {
            const codes = (classroom.groupCodes ?? []).slice(0, groupCount);
            while (codes.length < groupCount) {
                const code = randomToken(CODE_LENGTH);
                if (!codes.includes(code)) codes.push(code);
            }
            classroom.groupCodes = codes;
            classroom.visibility = groupCount ? "group" : "teacher";
            for (const participant of participants) {
                if (participant.group > groupCount) delete participant.group;
            }
        }
        if (waitForAll !== undefined) classroom.waitForAll = waitForAll;
        await this.applyAndBroadcast();
    }

    async handleGroupJoin(ws, me, data) {
        const { classroom, phase } = this.room;
        if (me?.role !== "student" || !classroom?.groupCodes?.length) return;
        const code = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
        const group = classroom.groupCodes.indexOf(code) + 1;
        if (!group) return this.sendError(ws, "グループコードが違います。先生から受け取ったコードを確認してください。", "invalid-group-code");
        if (me.group && phase !== "lobby" && me.group !== group) {
            return this.sendError(ws, "授業開始後は参加グループを変更できません。", "group-locked");
        }
        if (me.group === group) return;
        me.group = group;
        await this.applyAndBroadcast();
    }

    async handleGroupMessage(ws, me, data) {
        const { classroom, phase, qIndex, revealed } = this.room;
        const groupCount = classroom?.groupCodes?.length ?? 0;
        const teacher = me?.role === "teacher";
        if (!groupCount || (!teacher && (me?.role !== "student" || !me.group))) return;
        if (!this.matchesQuestion(ws, data)) return;
        if (phase !== "active" || !revealed[qIndex]) {
            return this.sendError(ws, "先生が討議を始めるまでお待ちください。", "discussion-not-open");
        }
        const group = teacher ? data.group : me.group;
        if (!Number.isInteger(group) || group < 1 || group > groupCount) {
            return this.sendError(ws, "送信先のグループを選んでください。", "invalid-group");
        }
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (typeof data.id !== "string" || data.id.length === 0 || data.id.length > 64 || !text || text.length > GROUP_MESSAGE_MAX) {
            return this.sendError(ws, `メッセージは1〜${GROUP_MESSAGE_MAX}文字で入力してください。`, "invalid-group-message");
        }
        const history = classroom.groupMessages?.[group] ?? [];
        if (history.some(message => message.authorId === me.id && message.id === data.id)) {
            try { ws.send(JSON.stringify({ t: "group-message-sent", id: data.id })); } catch (error) { /* 切断済み */ }
            return;
        }
        const now = Date.now();
        if (now - (me.lastGroupMessageAt ?? 0) < 700) {
            return this.sendError(ws, "少し待ってからもう一度送信してください。", "group-message-rate");
        }
        me.lastGroupMessageAt = now;
        history.push({ id: data.id, authorId: me.id, name: me.name, text, ...(teacher ? { role: "teacher" } : {}) });
        if (history.length > GROUP_HISTORY_LIMIT) history.shift();
        (classroom.groupMessages ??= {})[group] = history;
        await this.save();
        if (this.room?.phase !== "active" || this.room.qIndex !== qIndex) return;
        this.broadcast(group);
        try { ws.send(JSON.stringify({ t: "group-message-sent", id: data.id })); } catch (error) { /* 切断済み */ }
    }

    async handleVisibility(ws, me, data) {
        if (!this.canManageQuestion(ws, me, data)) return;
        if (this.room.classroom.groupCodes?.length) return this.sendError(ws, "グループ討議の回答は同じグループに共有されます。");
        if (data.visibility !== "teacher" && data.visibility !== "class") {
            return this.sendError(ws, "回答の公開先を確認してください。");
        }
        const classroom = this.room.classroom;
        if (classroom.visibility === data.visibility) return;
        classroom.visibility = data.visibility;
        classroom.visibilityEpoch += 1;
        classroom.spotlightId = null;
        await this.applyAndBroadcast();
    }

    // 「書き終えた」。空欄のままでも受け付ける（書かずに済ませる）。
    // 通常の対話は接続中・再接続待ちの全員が提出すると公開し、授業では教師が公開する。
    async handleAnswer(ws, me, data) {
        const room = this.room;
        const qIndex = room.qIndex;
        const classroom = room.classroom;
        if (me && classroom) {
            if (me.role !== "student") return this.sendError(ws, "回答は生徒だけが提出できます。", "student-only");
            if (classroom.groupCodes?.length && !me.group) return this.sendError(ws, "先にグループコードを入力してください。", "group-required");
            if (!this.matchesQuestion(ws, data)) return;
        }
        if (!me || room.phase !== "active" || room.revealed[qIndex]) {
            await this.sendError(ws, "いまは回答を受け付けられません。");
            return;
        }
        if (classroom && data.visibilityEpoch !== classroom.visibilityEpoch) {
            return this.sendError(ws, "回答の公開先が変わりました。確認してから送信してください。", "visibility-changed");
        }
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (text.length > ANSWER_MAX) {
            await this.sendError(ws, `回答は${ANSWER_MAX}文字以内で入力してください。`);
            return;
        }
        // 空文字も「書かずに済ませた」として記録する
        const answers = (room.answers[qIndex] ??= {});
        if (answers[me.id] === text) {
            // 再送の確認は送信者だけに返す。保存・全体配信・無操作期限の更新は不要。
            ws.send(JSON.stringify({ t: "state", state: this.snapshotFor(ws.deserializeAttachment()) }));
            return;
        }
        // 後から編集しても、最初に提出したときの公開先を引き継ぐ。
        if (classroom && !Object.hasOwn(answers, me.id)) {
            classroom.answerEpochs[me.id] = classroom.visibility === "class" ? classroom.visibilityEpoch : null;
        }
        if (classroom) me.hasAnswered = true;
        answers[me.id] = text;
        if (classroom?.spotlightId === me.id && !text) classroom.spotlightId = null;
        await this.applyAndBroadcast();
    }

    async handleReveal(ws, me, data) {
        if (!this.canManageQuestion(ws, me, data)) return;
        const room = this.room;
        if (room.revealed[room.qIndex]) return;
        if (room.classroom.waitForAll && room.participants.some(p => p.role === "student" &&
            typeof room.answers[room.qIndex]?.[p.id] !== "string")) {
            return this.sendError(ws, "まだ提出していない生徒がいます。", "answers-pending");
        }
        room.revealed[room.qIndex] = true;
        const answers = room.answers[room.qIndex] ?? {};
        room.classroom.publishedTo = Object.fromEntries(
            this.classroomAnswers(answers, true, me)
                .filter(answer => answer.visibility !== "teacher")
                .map(answer => [answer.id, answer.visibility])
        );
        await this.applyAndBroadcast();
    }

    async handleSpotlight(ws, me, data) {
        if (!this.canManageQuestion(ws, me, data)) return;
        const room = this.room;
        const pid = data.participantId;
        const answers = room.answers[room.qIndex];
        if (pid !== null && (typeof pid !== "string" || !answers || !Object.hasOwn(answers, pid) || !answers[pid] ||
            room.classroom.removedAuthors?.[pid])) {
            return this.sendError(ws, "拡大する回答を確認してください。");
        }
        if (room.classroom.spotlightId === pid) return;
        room.classroom.spotlightId = pid;
        await this.applyAndBroadcast();
    }

    // 公開後の「次へ」。通常の対話では全員、授業では教師が次の問いに進める。
    async handleAdvance(ws, me, data) {
        const room = this.room;
        const qIndex = room.qIndex;
        if (room.classroom && !this.canManageQuestion(ws, me, data)) return;
        if (!me || room.phase !== "active" || !room.revealed[qIndex]) {
            await this.sendError(ws, "いまは次へを受け付けられません。");
            return;
        }
        if (room.classroom) {
            if (qIndex + 1 === room.questions.length) return this.handleEnd(ws, me);
            // 完了した問いの回答は、教師の検索用に問いごとに保存する。
            const rosterNumbers = new Map(room.participants.map(p => [p.id, p.rosterNumber]));
            const history = this.classroomAnswers(room.answers[qIndex] ?? {}, true, me).map(answer => {
                const rosterNumber = rosterNumbers.get(answer.id);
                return rosterNumber != null ? { ...answer, rosterNumber } : answer;
            });
            delete room.answers[qIndex];
            delete room.revealed[qIndex];
            room.classroom.answerEpochs = {};
            delete room.classroom.publishedTo;
            room.classroom.spotlightId = null;
            delete room.classroom.groupMessages;
            room.qIndex += 1;
            await this.applyAndBroadcast({ entries: { [answerHistoryKey(qIndex)]: history } });
            return;
        }
        if (room.nextOk[qIndex]?.[me.id]) return;
        (room.nextOk[qIndex] ??= {})[me.id] = true;
        await this.applyAndBroadcast();
    }

    // 通常の対話は全員、授業は教師が終了できる。
    // 終了すると全員の意見は削除される
    async handleEnd(ws, me) {
        const room = this.room;
        if (room.classroom && !this.requireTeacher(ws, me)) return;
        if (!me || room.phase === "ended") {
            await this.sendError(ws, "いまは対話を終えられません。");
            return;
        }
        if (room.classroom) {
            room.answers = {};
            room.revealed = {};
            room.classroom.answerEpochs = {};
            delete room.classroom.publishedTo;
            room.classroom.spotlightId = null;
            delete room.classroom.groupMessages;
        }
        room.phase = "ended";
        await this.applyAndBroadcast();
    }

    // 明示的な退出だけは再接続待ちにしない。部屋全体の終了とは区別する。
    async handleLeave(ws, me) {
        if (this.room.classroom || !me) return;
        ws.serializeAttachment(null);
        me.offline = true;
        delete me.reconnectUntil;
        try {
            ws.send(JSON.stringify({ t: "left" }));
            ws.close(1000, "left");
        } catch (e) { /* すでに切断済みでも退出を確定する */ }
        await this.applyAndBroadcast({ excludedSocket: ws });
    }

    async webSocketClose(ws, code, reason) {
        // 相手から切断を始めた場合は、未認証の接続にも Close を返す。
        if (ws.readyState === WebSocket.CLOSING && code !== 1006) {
            if (!code || code === 1005) ws.close();
            else ws.close(code, reason);
        }
        if (ws.deserializeAttachment()?.kids) {
            if ((await this.ensureRoom())?.kids) this.broadcast();
            return;
        }
        if (!ws.deserializeAttachment()?.pid) return;
        const room = await this.ensureRoom();
        if (!room || room.phase === "ended") return;
        if (room.classroom) this.refreshConnections(ws);
        await this.applyAndBroadcast({ excludedSocket: ws, touch: false });
    }
}
