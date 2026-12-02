import { verifyTurnstile } from "./turnstile.js";

// RoomDO: 対話モードのルーム1つぶんの状態とWebSocket同期を担う。
// ホスト/参加者の役割はなく、全員が同じ画面でチェックマークを付けて進める。
// チェックの成立条件は常に「接続中の参加者全員」。離脱した人は判定から外れ、
// 再接続すれば復帰する（タブを閉じた人についていちいち待たない）。
// 揮発性の設計:
// - 入力内容はこのDOのstorageにだけ存在する（他の保存先はない）
// - 誰も接続しなくなって3時間で storage 全削除（アラーム）
const NAME_MAX = 20;
const ANSWER_MAX = 1000;
const INACTIVITY_MS = 3 * 60 * 60 * 1000;


export class RoomDO {
    constructor(state, env) {
        this.state = state;
        this.env = env;
        this.room = undefined; // 遅延ロード
    }

    async ensureRoom() {
        if (this.room !== undefined) return this.room;
        this.room = (await this.state.storage.get("room")) ?? null;
        return this.room;
    }

    async save() {
        this.room.lastActivity = Date.now();
        await this.state.storage.put("room", this.room);
        await this.state.storage.setAlarm(this.room.lastActivity + INACTIVITY_MS);
    }

    async alarm() {
        const room = await this.ensureRoom();
        if (!room) return;
        if (Date.now() - room.lastActivity < INACTIVITY_MS - 1000) {
            // 活動があったので再設定
            await this.state.storage.setAlarm(room.lastActivity + INACTIVITY_MS);
            return;
        }
        await this.destroy();
    }

    async destroy() {
        await this.state.storage.deleteAll();
        if (this.room?.phase === "ended") this.broadcast();
        this.room = null;
        for (const ws of this.state.getWebSockets()) {
            try { ws.close(1000, "room ended"); } catch (e) { /* ignore */ }
        }
    }

    // 進行の判定対象は「接続中の参加者」。離脱した人はチェック待ちから外れる。
    // 接続状態は各参加者の offline フラグで管理する（切断時・入室時に一括で
    // 再計算するため、ソケットイベントの取りこぼしで古い状態が残らない）
    connectedParticipants() {
        return this.room.participants.filter(p => p.offline !== true);
    }

    // チェック状況から、自動で進められるものを進める。
    evaluate() {
        const room = this.room;
        const connected = this.connectedParticipants();
        if (connected.length === 0) return;
        if (room.phase === "lobby") {
            if (connected.every(p => p.lobbyReady)) {
                room.phase = "active";
            }
            return;
        }
        if (room.phase !== "active") return;
        const qIndex = room.qIndex;
        if (!room.revealed[qIndex]) {
            // 全員が書き終えたら（空欄のままでも）一斉公開
            const answers = room.answers[qIndex] ?? {};
            if (connected.every(p => typeof answers[p.id] === "string")) {
                room.revealed[qIndex] = true;
            }
            return;
        }
        // 全員が「次へ」にチェックしたら次の問いへ。最後の問いなら対話を終える
        const nextOk = room.nextOk[qIndex] ?? {};
        if (connected.every(p => nextOk[p.id] === true)) {
            if (qIndex + 1 < room.questions.length) {
                room.qIndex = qIndex + 1;
            } else {
                room.phase = "ended";
            }
        }
    }

    // 終了時は保存済みの回答を削除してから、参加者へ終了を通知する。
    async applyAndBroadcast() {
        this.evaluate();
        if (this.room.phase === "ended") {
            await this.destroy();
            return;
        }
        await this.save();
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
        const me = this.participantFor(attachment);
        if (!me) return null;
        const room = this.room;
        const qIndex = room.qIndex;
        const answers = room.answers[qIndex] ?? {};
        const nextOk = room.nextOk[qIndex] ?? {};
        return {
            phase: room.phase,
            total: room.questions.length,
            qIndex,
            question: room.questions[qIndex]?.question ?? null,
            scenario: room.questions[qIndex]?.scenario ?? "",
            hints: room.questions[qIndex]?.hints ?? [],
            summary: room.questions[qIndex]?.summary ?? [],
            detail: room.questions[qIndex]?.detail ?? "",
            sources: room.questions[qIndex]?.sources ?? [],
            terms: room.questions[qIndex]?.terms ?? [],
            participants: room.participants.map(p => ({
                id: p.id,
                name: p.name,
                connected: p.offline !== true,
                lobbyReady: p.lobbyReady,
                submitted: typeof answers[p.id] === "string",
                nextOk: nextOk[p.id] === true
            })),
            revealed: Boolean(room.revealed[qIndex]),
            myAnswer: typeof answers[me.id] === "string" ? answers[me.id] : null,
            // 公開済みのときだけ全員の回答を見せる。未記入は null
            answers: room.revealed[qIndex]
                ? room.participants.map(p => ({
                    id: p.id,
                    name: p.name,
                    text: typeof answers[p.id] === "string" ? answers[p.id] : null
                }))
                : null
        };
    }

    broadcast() {
        for (const ws of this.state.getWebSockets()) {
            try {
                if (ws.readyState !== WebSocket.OPEN) continue;
                const snapshot = this.snapshotFor(ws.deserializeAttachment());
                if (snapshot) ws.send(JSON.stringify({ t: "state", state: snapshot }));
            } catch (e) { /* 切断済みは次のイベントで処理される */ }
        }
    }

    async sendError(ws, message) {
        try { ws.send(JSON.stringify({ t: "error", message })); } catch (e) { /* ignore */ }
    }

    async fetch(request) {
        const url = new URL(request.url);

        // ホストからの初期投入
        if (url.pathname === "/setup" && request.method === "POST") {
            const body = await request.json();
            const room = await this.ensureRoom();
            if (room) return new Response(JSON.stringify({ occupied: true }), { status: 409 });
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
            await this.save();
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }

        // WebSocket（Workerからは元のパス /api/rooms/:code/ws のまま転送される）
        if (url.pathname.endsWith("/ws")) {
            const pair = new WebSocketPair();
            const client = pair[0];
            const server = pair[1];

            const room = await this.ensureRoom();
            this.state.acceptWebSocket(server);
            if (!room || room.phase === "ended") {
                await this.sendError(server, "ルームが見つかりません。コードを確認してください。");
                try { server.close(1008, "not found"); } catch (e) { /* ignore */ }
            }
            return new Response(null, { status: 101, webSocket: client });
        }

        return new Response("not found", { status: 404 });
    }

    async webSocketMessage(ws, message) {
        const room = await this.ensureRoom();
        if (!room || room.phase === "ended") {
            await this.sendError(ws, "ルームは終了しました。");
            ws.close(1008, "gone");
            return;
        }
        let data;
        try {
            data = JSON.parse(typeof message === "string" ? message : "");
        } catch (e) {
            await this.sendError(ws, "不正なメッセージです。");
            return;
        }
        if (!data || typeof data !== "object") return;
        const attachment = ws.deserializeAttachment();
        const me = this.participantFor(attachment);
        switch (data.t) {
            case "hello": return await this.handleHello(ws, data, attachment);
            case "ready": return await this.handleReady(ws, me);
            case "answer": return await this.handleAnswer(ws, me, data);
            case "advance": return await this.handleAdvance(ws, me);
            case "end": return await this.handleEnd(ws, me);
            case "ping": try { ws.send(JSON.stringify({ t: "pong" })); } catch (e) { /* ignore */ } return;
            default: return;
        }
    }

    async handleHello(ws, data, attachment) {
        const room = this.room;
        const prevId = typeof data.prevId === "string" ? data.prevId : null;
        const prevToken = typeof data.token === "string" ? data.token : null;
        const resumed = prevId && prevToken
            ? room.participants.find(p => p.id === prevId && p.token === prevToken) ?? null
            : null;
        const name = resumed
            ? resumed.name
            : (typeof data.name === "string" ? data.name.trim() : "");

        // 新規参加者には Turnstile 検証を要求する（再接続時はスキップ）。
        // シークレット未設定は fail-closed（テストモードのみ明示的にスキップ）
        if (!resumed) {
            if (!name || name.length > NAME_MAX) {
                await this.sendError(ws, "ニックネームは1〜20文字で入力してください。");
                return;
            }
            const check = await verifyTurnstile(this.env, data.turnstileToken, null);
            // 入室確認中にルームが終了したり、接続が閉じたりすることがある。
            if (this.room !== room || room.phase === "ended" || ws.readyState !== WebSocket.OPEN) return;
            if (!check.ok) {
                const message = check.reason === "turnstile-not-configured"
                    ? "入室の確認をする設定が完了していません。管理者にお問い合わせください。"
                    : "入室の確認に失敗しました。ページを再読み込みして、もう一度お試しください。";
                await this.sendError(ws, message);
                try { ws.close(1008, "turnstile"); } catch (e) { /* ignore */ }
                return;
            }
        }
        const pid = resumed ? resumed.id : crypto.randomUUID().slice(0, 8);
        const token = resumed ? resumed.token : crypto.randomUUID();
        // このソケットが以前つながっていた別の参加者（ID引き継ぎに失敗したときなど）
        // はオフラインにする。ソケットが新参加者に付いたことで、古い記録が
        // 「接続中」のまま残って進行を止めるのを防ぐ
        const previousPid = attachment?.pid;
        if (previousPid && previousPid !== pid) {
            const previous = room.participants.find(p => p.id === previousPid);
            if (previous) previous.offline = true;
        }
        if (resumed) {
            resumed.offline = false;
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
                offline: false,
                lobbyReady: false,
                joinedAt: Date.now()
            });
        }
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
                    you: { id: pid, token, name },
                    state: snapshot
                }));
            }
        } catch (e) { /* ignore */ }
        this.broadcast();
    }

    // ロビーの「準備できた」。全員（接続中）が付けたら自動で始まる
    async handleReady(ws, me) {
        const room = this.room;
        if (!me || room.phase !== "lobby") {
            await this.sendError(ws, "いまは準備を受け付けられません。");
            return;
        }
        me.lobbyReady = true;
        await this.applyAndBroadcast();
    }

    // 「書き終えた」。空欄のままでも受け付ける（書かずに済ませる）。
    // 全員（接続中）が付けたら一斉公開
    async handleAnswer(ws, me, data) {
        const room = this.room;
        const qIndex = room.qIndex;
        if (!me || room.phase !== "active" || room.revealed[qIndex]) {
            await this.sendError(ws, "いまは回答を受け付けられません。");
            return;
        }
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (text.length > ANSWER_MAX) {
            await this.sendError(ws, `回答は${ANSWER_MAX}文字以内で入力してください。`);
            return;
        }
        // 空文字も「書かずに済ませた」として記録する
        (room.answers[qIndex] ??= {})[me.id] = text;
        await this.applyAndBroadcast();
    }

    // 公開後の「次へ」。全員（接続中）が付けたら次の問いへ。最後なら対話を終える
    async handleAdvance(ws, me) {
        const room = this.room;
        const qIndex = room.qIndex;
        if (!me || room.phase !== "active" || !room.revealed[qIndex]) {
            await this.sendError(ws, "いまは次へを受け付けられません。");
            return;
        }
        (room.nextOk[qIndex] ??= {})[me.id] = true;
        await this.applyAndBroadcast();
    }

    // 「対話を終える」。どの参加者も、確認のうえ対話を終えられる。
    // 終了すると全員の意見は削除される
    async handleEnd(ws, me) {
        const room = this.room;
        if (!me || room.phase === "ended") {
            await this.sendError(ws, "いまは対話を終えられません。");
            return;
        }
        room.phase = "ended";
        await this.applyAndBroadcast();
    }

    // 接続が切れたら、全参加者のオフライン状態を生きているソケットから
    // 一括で再計算してから判定をやり直す（離脱した人はチェック待ちから外れる）。
    // webSocketClose の間は閉じつつあるソケットも getWebSockets に残るため、
    // そのソケットを除いた集合が「いま接続中」の正になる
    async webSocketClose(ws) {
        const room = await this.ensureRoom();
        if (!room) return;
        const pids = new Set();
        for (const other of this.state.getWebSockets()) {
            if (other === ws || other.readyState !== WebSocket.OPEN) continue;
            try {
                const attachment = other.deserializeAttachment();
                if (attachment?.pid) pids.add(attachment.pid);
            } catch (e) { /* ignore */ }
        }
        for (const p of room.participants) {
            p.offline = !pids.has(p.id);
        }
        await this.applyAndBroadcast();
    }
}
