import { verifyTurnstile } from "./turnstile.js";

// RoomDO: 対話モードのルーム1つぶんの状態とWebSocket同期を担う。
// 通常の対話は接続中の全員のチェックで進み、授業では教師が進行を担当する。
// 揮発性の設計:
// - 入力内容はこのDOのstorageにだけ存在する（他の保存先はない）
// - 誰も接続しなくなって3時間で storage 全削除（アラーム）
const NAME_MAX = 20;
const ANSWER_MAX = 1000;
const CLASSROOM_STUDENT_LIMIT = 40;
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
        if (room.classroom) return;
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
        const snapshot = {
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
                ...(room.classroom ? { role: p.role } : {}),
                connected: p.offline !== true,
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
        const room = this.room;
        const classroom = room.classroom;
        const teacher = me.role === "teacher";
        const answerVisibility = pid => classroom.visibility === "class" &&
            classroom.answerEpochs[pid] === classroom.visibilityEpoch ? "class" : "teacher";
        const visibleAnswers = room.phase === "active" && (teacher || snapshot.revealed)
            ? room.participants
                .filter(p => typeof answers[p.id] === "string" && (teacher || answerVisibility(p.id) === "class"))
                .map(p => ({ id: p.id, name: p.name, text: answers[p.id], visibility: answerVisibility(p.id) }))
            : null;
        return {
            ...snapshot,
            mode: "classroom",
            role: me.role,
            studentLimit: CLASSROOM_STUDENT_LIMIT,
            visibility: classroom.visibility,
            visibilityEpoch: classroom.visibilityEpoch,
            myAnswerVisibility: snapshot.myAnswer === null ? null : answerVisibility(me.id),
            spotlightId: visibleAnswers?.some(answer => answer.id === classroom.spotlightId)
                ? classroom.spotlightId : null,
            answers: visibleAnswers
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
                    visibility: "teacher",
                    visibilityEpoch: 0,
                    answerEpochs: {},
                    spotlightId: null
                };
            }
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
            case "start": return await this.handleStart(ws, me);
            case "visibility": return await this.handleVisibility(ws, me, data);
            case "answer": return await this.handleAnswer(ws, me, data);
            case "reveal": return await this.handleReveal(ws, me, data);
            case "spotlight": return await this.handleSpotlight(ws, me, data);
            case "advance": return await this.handleAdvance(ws, me, data);
            case "end": return await this.handleEnd(ws, me);
            case "ping": try { ws.send(JSON.stringify({ t: "pong" })); } catch (e) { /* ignore */ } return;
            default: return;
        }
    }

    async handleHello(ws, data, attachment) {
        const room = this.room;
        const classroom = room.classroom;
        const hasHostKey = Boolean(classroom && data.hostKey != null);
        if (hasHostKey && data.hostKey !== classroom.hostKey) {
            return this.sendError(ws, "教師用リンクを確認してください。", "invalid-host-key");
        }
        if (classroom && attachment?.pid) return;
        const prevId = typeof data.prevId === "string" ? data.prevId : null;
        const prevToken = typeof data.token === "string" ? data.token : null;
        const resumed = hasHostKey
            ? room.participants.find(p => p.role === "teacher")
            : prevId && prevToken && room.participants.find(p => p.id === prevId && p.token === prevToken);
        const name = resumed
            ? resumed.name
            : (typeof data.name === "string" ? data.name.trim() : "");

        if (!resumed && (!name || name.length > NAME_MAX)) {
            return this.sendError(ws, "ニックネームは1〜20文字で入力してください。");
        }
        // 新規参加者には Turnstile 検証を要求する（再接続と教師用リンクからの入室はスキップ）。
        // シークレット未設定は fail-closed（テストモードのみ明示的にスキップ）
        if (!resumed && !hasHostKey) {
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
        if (classroom) {
            // 検証から戻るまでに同じ接続や他の参加者の入室が完了している場合がある。
            if (ws.readyState !== WebSocket.OPEN || ws.deserializeAttachment()?.pid) return;
            if (!resumed && !hasHostKey &&
                room.participants.filter(p => p.role === "student").length >= CLASSROOM_STUDENT_LIMIT) {
                return this.sendError(ws, "この授業は生徒40名に達しました。", "room-full");
            }
        }
        const id = resumed ? resumed.id : crypto.randomUUID();
        const pid = resumed || classroom ? id : id.slice(0, 8);
        const token = resumed ? resumed.token : crypto.randomUUID();
        const role = resumed?.role ?? (hasHostKey ? "teacher" : "student");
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
                ...(classroom ? { role } : {}),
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
                    you: { id: pid, token, name, ...(classroom ? { role } : {}) },
                    state: snapshot
                }));
            }
        } catch (e) { /* ignore */ }
        this.broadcast();
    }

    // ロビーの「準備できた」。全員（接続中）が付けたら自動で始まる
    async handleReady(ws, me) {
        const room = this.room;
        if (room.classroom || !me || room.phase !== "lobby") {
            await this.sendError(ws, "いまは準備を受け付けられません。");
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

    async handleVisibility(ws, me, data) {
        if (!this.canManageQuestion(ws, me, data)) return;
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
    // 通常の対話は接続中の全員が提出すると公開し、授業では教師が公開する。
    async handleAnswer(ws, me, data) {
        const room = this.room;
        const qIndex = room.qIndex;
        const classroom = room.classroom;
        if (me && classroom) {
            if (me.role !== "student") return this.sendError(ws, "回答は生徒だけが提出できます。", "student-only");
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
        // 後から編集しても、最初に提出したときの公開先を引き継ぐ。
        if (classroom && !Object.hasOwn(answers, me.id)) {
            classroom.answerEpochs[me.id] = classroom.visibility === "class" ? classroom.visibilityEpoch : null;
        }
        answers[me.id] = text;
        if (classroom?.spotlightId === me.id && !text) classroom.spotlightId = null;
        await this.applyAndBroadcast();
    }

    async handleReveal(ws, me, data) {
        if (!this.canManageQuestion(ws, me, data)) return;
        const room = this.room;
        if (room.revealed[room.qIndex]) return;
        room.revealed[room.qIndex] = true;
        await this.applyAndBroadcast();
    }

    async handleSpotlight(ws, me, data) {
        if (!this.canManageQuestion(ws, me, data)) return;
        const room = this.room;
        const pid = data.participantId;
        const answers = room.answers[room.qIndex];
        if (pid !== null && (typeof pid !== "string" || !answers || !Object.hasOwn(answers, pid) || !answers[pid])) {
            return this.sendError(ws, "拡大する回答を確認してください。");
        }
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
            // 完了した問いを再表示する機能はないので、回答を残さない。
            delete room.answers[qIndex];
            delete room.revealed[qIndex];
            room.classroom.answerEpochs = {};
            room.classroom.spotlightId = null;
            room.qIndex += 1;
            await this.applyAndBroadcast();
            return;
        }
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
            room.classroom.spotlightId = null;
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
        if (!room || room.phase === "ended") return;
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
