// 通常の対話と教師が進行する授業ルームの WebSocket 画面。
import { readingAssetKey, renderReadingText } from "./reading-text.js";
import { createClassroomTools } from "./classroom-tools.js";
import { createGroupDiscussion } from "./group-discussion.js";
import { createTeacherDashboard } from "./teacher-dashboard.js";
import catalogSourceUrls from "./reading-assets/source-links.js";

(function () {
    "use strict";

    const hostMatch = /^\/host\/([A-Za-z0-9]+)$/.exec(window.location.pathname);
    const guestMatch = /^\/r\/([A-Za-z0-9]+)$/.exec(window.location.pathname);
    const code = hostMatch ? hostMatch[1] : guestMatch ? guestMatch[1] : null;

    const $ = (id) => document.getElementById(id);
    const classroomTools = createClassroomTools();
    const groupDiscussion = createGroupDiscussion(send);
    const teacherDashboard = createTeacherDashboard(send);
    const views = {
        invalid: $("invalidView"),
        join: $("joinView"),
        room: $("roomView")
    };
    const bodies = {
        lobby: $("lobbyBody"),
        writing: $("writingBody"),
        revealed: $("revealedBody"),
        teacher: $("classroomTeacherBody"),
        ended: $("endedBody")
    };
    const classroomControls = [
        "classroomStartButton", "teacherOnlyVisibilityButton", "classVisibilityButton",
        "classroomRevealButton", "classroomNextButton", "spotlightCloseButton", "classroomActivity",
        "classroomGroupCount", "lobbyWaitForAll", "classroomWaitForAll", "groupJoinButton"
    ];

    const NAME_MAX = 20;
    const MIN_LIVE_PARTICIPANTS = 2;
    const VALID_CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;
    const LOCAL_HOSTNAME = /^(?:localhost|127\.0\.0\.1|(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})$/;

    async function localWorkerTestMode() {
        if (!LOCAL_HOSTNAME.test(window.location.hostname)) return false;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
            const response = await fetch("/api/health", { cache: "no-store", signal: controller.signal });
            // テストモードではレスポンスが 503 でも、本文で設定を確認できる。
            return (await response.json())?.testMode === true;
        } catch (error) {
            return false;
        } finally {
            clearTimeout(timeout);
        }
    }

    const TURNSTILE_SITEKEY = (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
        ? "1x00000000000000000000AA"
        : "0x4AAAAAAGYNuXaYJxTAytMQ";
    let turnstileScriptPromise = null;
    function loadTurnstileScript() {
        if (turnstileScriptPromise) return turnstileScriptPromise;
        turnstileScriptPromise = new Promise((resolve) => {
            if (window.turnstile && typeof window.turnstile.render === "function") { resolve(true); return; }
            const existing = document.querySelector('script[data-turnstile="1"]');
            if (existing) {
                if (existing.dataset.turnstileState === "error") { resolve(false); return; }
                if (existing.dataset.turnstileState === "loaded" || window.turnstile) { resolve(true); return; }
                existing.addEventListener("load", () => resolve(true));
                existing.addEventListener("error", () => resolve(false));
                return;
            }
            const script = document.createElement("script");
            script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            script.async = true; script.defer = true; script.dataset.turnstile = "1";
            script.dataset.turnstileState = "loading";
            script.onload = () => { script.dataset.turnstileState = "loaded"; resolve(true); };
            script.onerror = () => { script.dataset.turnstileState = "error"; resolve(false); };
            document.head.appendChild(script);
        });
        return turnstileScriptPromise;
    }
    // ウィジェットは1つだけ作り、2回目以降は reset で再利用する。
    // 毎回 remove して作り直すと、連打や再試行で Cloudflare 側の
    // 「Nothing to remove」エラーや二重生成の原因になる。
    let turnstileWidgetId = null;
    let turnstileContainer = null;
    let turnstileResolve = null;
    let turnstileTimer = null;

    function hideTurnstile() {
        if (turnstileTimer) {
            clearTimeout(turnstileTimer);
            turnstileTimer = null;
        }
        try {
            if (turnstileContainer) turnstileContainer.style.display = "none";
        } catch (e) { /* ignore */ }
    }

    function settleTurnstile(value) {
        hideTurnstile();
        const resolve = turnstileResolve;
        turnstileResolve = null;
        if (resolve) resolve(value);
    }

    async function getTurnstileToken() {
        if (!TURNSTILE_SITEKEY) return null;
        if (await localWorkerTestMode()) return null;
        let loadTimeout;
        const loaded = await Promise.race([
            loadTurnstileScript(),
            new Promise(resolve => { loadTimeout = setTimeout(() => resolve(false), 8000); })
        ]).finally(() => clearTimeout(loadTimeout));
        if (!loaded || !window.turnstile || typeof window.turnstile.render !== "function") return null;
        if (!turnstileContainer) {
            turnstileContainer = document.createElement("div");
            turnstileContainer.id = "omoiTurnstileContainer";
            turnstileContainer.style.position = "fixed";
            turnstileContainer.style.right = "16px";
            turnstileContainer.style.bottom = "16px";
            turnstileContainer.style.zIndex = "9999";
            document.body.appendChild(turnstileContainer);
        }
        // 前回の待機が残っていれば解除し、最新の1回だけを解決する。
        // 古いタイマーを残すと、新しい待機を早く打ち切ってしまうので必ず止める。
        if (turnstileResolve) {
            if (turnstileTimer) {
                clearTimeout(turnstileTimer);
                turnstileTimer = null;
            }
            const previous = turnstileResolve;
            turnstileResolve = null;
            previous(null);
        }
        try {
            turnstileContainer.style.display = "block";
        } catch (e) { /* ignore */ }
        return new Promise((resolve) => {
            turnstileResolve = resolve;
            turnstileTimer = setTimeout(() => settleTurnstile(null), 10000);
            try {
                if (turnstileWidgetId == null) {
                    turnstileWidgetId = window.turnstile.render(turnstileContainer, {
                        sitekey: TURNSTILE_SITEKEY,
                        size: "normal",
                        callback: (token) => settleTurnstile(token || null),
                        "error-callback": () => settleTurnstile(null),
                        "expired-callback": () => settleTurnstile(null)
                    });
                } else {
                    window.turnstile.reset(turnstileWidgetId);
                }
            } catch (e) {
                settleTurnstile(null);
            }
        });
    }

    let ws = null;
    let state = null;
    let myId = null;
    let pendingName = null;
    let pendingPassword = "";
    let pendingRosterNumber = null;
    let joinNameField = "ニックネーム";
    let pendingTurnstileToken = null;
    let editing = false;
    let pendingAnswer = null;
    let visibilityChanged = false;
    let privateDraft = false;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let connected = false;
    let roomEnded = false;
    let leaveTimer = null;
    let superseded = false;
    let renderedStage = null;
    let currentQuestion = null;
    let renderedSpotlightId = null;
    let answerHistory = [];
    let nextHistoryIndex = 0;
    let historyRequestPending = false;

    const readingSettings = $("readingSettings");
    const readingPreferenceKey = "omoiLiveReading";
    let readingPreferences = {};
    try {
        readingPreferences = JSON.parse(window.localStorage.getItem(readingPreferenceKey)) || {};
    } catch (error) { /* 既定の表示で続ける */ }
    let furiganaEnabled = readingPreferences.furigana === true;
    let largeText = readingPreferences.largeText === true;

    const roomStorageKey = "omoiLive:" + (code ?? "");
    const classroomHostKeyStorage = roomStorageKey + ":host-key";
    const classroomHostPath = hostMatch && VALID_CODE.test(code);
    const fragmentHostKey = classroomHostPath ? new URLSearchParams(window.location.hash.slice(1)).get("k") : null;
    let classroomHostKey = fragmentHostKey;
    if (classroomHostPath && !fragmentHostKey) {
        try { classroomHostKey = window.sessionStorage.getItem(classroomHostKeyStorage); }
        catch (error) { /* 保存領域が使えない場合はリンクから入室する */ }
    }
    const sessionKey = classroomHostKey ? roomStorageKey + ":teacher" : roomStorageKey;
    // ホストURLから引き継いだ表示設定(t/b/s)。参加者への招待リンクとQRにも載せる
    const carryParams = (() => {
        const incoming = new URLSearchParams(window.location.search);
        const carry = new URLSearchParams();
        for (const key of ["t", "b", "s"]) {
            const value = incoming.get(key);
            if (value !== null) carry.set(key, value);
        }
        const query = carry.toString();
        return query ? `?${query}` : "";
    })();
    const joinUrl = window.location.origin + "/r/" + code + carryParams;
    // 元のページ（モード選択・警告画面など）。ルーム作成時に r= で受け取る。
    // 外部サイトへの誘導に使われないよう、同一ホスト・許可ホスト・ローカル/LAN だけを許す
    const returnUrl = (() => {
        const value = new URLSearchParams(window.location.search).get("r");
        if (!value) return null;
        try {
            const url = new URL(value);
            if (url.protocol !== "https:" && url.protocol !== "http:") return null;
            const host = url.hostname;
            const allowedHosts = new Set(["omoi.viuk-light.org", "viuk-light.org", "www.viuk-light.org"]);
            // 私設IPv4は文字列の前方一致ではなく、4区切りの数値として厳密に判定する
            // （"10.example.com" のような外部ホストを通さない）
            const isPrivateIPv4 = (() => {
                const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
                if (!match) return false;
                const [a, b] = match.slice(1).map(Number);
                if (match.slice(1).some(part => Number(part) > 255)) return false;
                return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
            })();
            const isLocal = host === "localhost" || host === "127.0.0.1" || isPrivateIPv4;
            if (host === window.location.hostname || allowedHosts.has(host) || isLocal) {
                return url.href;
            }
        } catch (error) { /* 不正な URL は戻り先にしない */ }
        return null;
    })();
    const classroomEntryUrl = "/?mode=classroom";
    const teacherSetupUrl = returnUrl ?? "https://omoi.viuk-light.org/画面/選択/teacher-dashboard.html";

    function showView(name) {
        for (const [key, el] of Object.entries(views)) el.hidden = key !== name;
        if (name !== "room") {
            for (const el of Object.values(bodies)) el.hidden = true;
        }
    }

    function showError(message) {
        const box = $("errorBox");
        box.textContent = message;
        box.hidden = false;
    }

    function hideError() {
        $("errorBox").hidden = true;
    }

    function updateStatus(id, message) {
        const element = $(id);
        if (element.textContent !== message) element.textContent = message;
    }

    function showStatus(id, message) {
        $(id).hidden = !message;
        updateStatus(id, message);
    }

    function showJoinPassword() {
        $("joinPasswordField").hidden = false;
        $("joinPassword").disabled = false;
    }

    function showJoinRosterNumber() {
        $("joinRosterNumberField").hidden = false;
        $("joinRosterNumber").disabled = false;
    }

    function renderJoinPrivacy(mode) {
        const notice = $("joinClassroomPrivacy");
        const nameInput = $("nameInput");
        notice.hidden = mode === "standard";
        $("joinStandardPrivacy").hidden = mode === "classroom";
        if (notice.hidden) nameInput.removeAttribute("aria-describedby");
        else nameInput.setAttribute("aria-describedby", notice.id);
    }

    function renderRoomBrand(classroom) {
        const name = classroom ? "Omoi Live school" : "Omoi Live";
        updateStatus("appTitle", name);
        if (document.title !== name) document.title = name;
        joinNameField = classroom ? "名前" : "ニックネーム";
        updateStatus("joinNameLabel", `${joinNameField}（1〜${NAME_MAX}文字）`);
        $("nameInput").placeholder = classroom ? "山田 花子" : "ゆき";
        renderJoinPrivacy(classroom ? "classroom" : "standard");
    }

    async function loadJoinAccess(resuming) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
            const response = await fetch(`/api/rooms/${code}/access`, { cache: "no-store", signal: controller.signal });
            if (!response.ok) {
                if (response.status !== 404) renderJoinPrivacy("unknown");
                return;
            }
            const access = await response.json();
            if (myId || roomEnded) return;
            if (access?.mode === "classroom") renderRoomBrand(true);
            else if (access?.mode !== undefined || typeof access?.passwordRequired !== "boolean") {
                renderJoinPrivacy("unknown");
            }
            if (!resuming && access?.passwordRequired === true) showJoinPassword();
            if (!resuming && access?.rosterNumberRequired === true) showJoinRosterNumber();
        } catch (error) {
            // 入室情報を取得できなくても WebSocket で検証する。
            renderJoinPrivacy("unknown");
        } finally { clearTimeout(timeout); }
    }

    function readSession() {
        try {
            const raw = window.sessionStorage.getItem(sessionKey);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    function writeSession(value) {
        try {
            window.sessionStorage.setItem(sessionKey, JSON.stringify(value));
        } catch (e) { /* ignore */ }
    }

    // 自分と全員のチェック状況
    function me() {
        return state?.participants.find(p => p.id === myId) ?? null;
    }
    function connectedParticipants() {
        return state?.participants.filter(p => p.connected) ?? [];
    }

    function waitingParticipants() {
        return state?.participants.filter(p => p.connected || p.reconnecting) ?? [];
    }

    function isClassroom() {
        return state?.mode === "classroom";
    }

    function isTeacher() {
        return isClassroom() && state.role === "teacher";
    }

    function connect() {
        if (roomEnded || superseded || leaveTimer !== null) return;
        clearTimeout(reconnectTimer);
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const url = proto + "//" + window.location.host + "/api/rooms/" + code + "/ws";
        let socket;
        try {
            socket = new WebSocket(url);
        } catch (e) {
            scheduleReconnect();
            return;
        }
        // 前の接続が残っていれば閉じる。あとから届くその接続のイベントは無視する
        const previous = ws;
        ws = socket;
        if (previous && previous.readyState !== WebSocket.CLOSED) {
            try { previous.close(); } catch (e) { /* ignore */ }
        }
        const isCurrent = () => ws === socket;
        socket.addEventListener("open", () => {
            if (!isCurrent()) return;
            const session = readSession();
            const hello = {
                t: "hello",
                name: pendingName ?? session?.name ?? "",
                prevId: session?.pid ?? null,
                token: session?.token ?? null,
                turnstileToken: pendingTurnstileToken
            };
            if (classroomHostKey) hello.hostKey = classroomHostKey;
            if (pendingPassword) hello.password = pendingPassword;
            if (pendingRosterNumber !== null) hello.rosterNumber = pendingRosterNumber;
            socket.send(JSON.stringify(hello));
        });
        socket.addEventListener("message", (event) => {
            if (!isCurrent()) return;
            let data;
            try { data = JSON.parse(event.data); } catch (e) { return; }
            handleMessage(data);
        });
        socket.addEventListener("close", (event) => {
            if (!isCurrent()) return;
            if (roomEnded || superseded) return;
            if (leaveTimer !== null) {
                leaveRoomPage();
                return;
            }
            if (event.code === 4002) {
                showRemoved();
                return;
            }
            setConnected(false);
            if (event.code === 4001) {
                showSuperseded();
                return;
            }
            scheduleReconnect();
        });
        socket.addEventListener("error", () => { /* close が続く */ });
    }

    function scheduleReconnect() {
        if (roomEnded || superseded) return;
        reconnectAttempts += 1;
        if (reconnectAttempts > 8) {
            showStatus("connectionStatus", "");
            showError("接続できませんでした。ネットワークを確認して、ページを再読み込みしてください。");
            return;
        }
        setConnected(false);
        showStatus("connectionStatus", "ルームに再接続しています…");
        const delay = Math.min(1000 * reconnectAttempts, 5000);
        reconnectTimer = setTimeout(connect, delay);
    }

    function setConnected(value) {
        connected = value;
        if (!connected) {
            pendingAnswer = null;
            historyRequestPending = false;
            $("answerInput").readOnly = false;
        }
        for (const id of ["readyButton", "submitAnswerButton", "skipAnswerButton", "nextCheckButton", "endRoomButton"]) {
            $(id).disabled = !connected;
        }
        for (const id of classroomControls) $(id).disabled = !connected;
        if (!connected && isClassroom() && state.phase === "active") {
            renderSpotlight(isTeacher());
            if (state.revealed && !isTeacher()) renderRevealed();
        }
        if (!connected) groupDiscussion.render(state, false, myId);
        if (!connected && isTeacher()) renderDashboard();
    }

    // 同じ参加者として別の画面から入り直されたとき。
    // ここで再接続すると奪い返して交互に繰り返すので、再読み込みまで待機する
    function showSuperseded() {
        superseded = true;
        setConnected(false);
        showStatus("connectionStatus", "");
        showError("同じ参加者として別の画面から入り直されたため、この画面の接続を終了しました。この画面で続けるときは、ページを再読み込みして入室し直してください。");
    }

    function showRemoved(message) {
        roomEnded = true;
        clearTimeout(reconnectTimer);
        setConnected(false);
        state = null;
        clearQuestionView();
        $("answersList").replaceChildren();
        $("submittedText").textContent = "";
        $("answerInput").value = "";
        try { window.sessionStorage.removeItem(sessionKey); } catch (error) { /* 退室画面は表示する */ }
        hideError();
        showStatus("connectionStatus", "");
        renderRoomBrand(true);
        readingSettings.hidden = true;
        showView("invalid");
        const heading = views.invalid.querySelector("h1");
        heading.textContent = "授業ルームから退室しました";
        heading.tabIndex = -1;
        views.invalid.querySelector("p").textContent = message || "教師がこのルームから退室させました。";
        $("invalidBackLink").href = classroomEntryUrl;
        $("invalidBackLink").textContent = "← 授業の入室画面へ";
        heading.focus();
        ws?.close();
    }

    function requestAnswerHistory() {
        if (!isTeacher() || state.phase !== "active" || historyRequestPending || nextHistoryIndex >= state.qIndex) return;
        historyRequestPending = send({ t: "classroom-answer-history", fromQIndex: nextHistoryIndex });
    }

    function renderDashboard() {
        teacherDashboard.render(state, connected, myId, answerHistory, nextHistoryIndex >= state.qIndex);
    }

    function handleMessage(data) {
        if (!data || typeof data.t !== "string") return;
        const discussion = isTeacher() ? teacherDashboard : groupDiscussion;
        switch (data.t) {
            case "welcome":
                myId = data.you?.id ?? null;
                writeSession({ pid: myId, token: data.you?.token ?? null, name: data.you?.name ?? pendingName });
                pendingTurnstileToken = null;
                pendingName = null;
                pendingPassword = "";
                pendingRosterNumber = null;
                $("joinPassword").value = "";
                $("joinRosterNumber").value = "";
                hideError();
                reconnectAttempts = 0;
                setConnected(true);
                showStatus("connectionStatus", "");
                state = data.state;
                if (isTeacher()) classroomTools.connect(`${roomStorageKey}:notes:${myId}`, code, data.presentationKey);
                if (isTeacher() && fragmentHostKey) {
                    try {
                        // 教師として入室できたキーを同じタブに保存し、アドレス欄から取り除く。
                        window.sessionStorage.setItem(classroomHostKeyStorage, fragmentHostKey);
                        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
                    } catch (error) { /* 保存できない場合はフラグメントを残す */ }
                }
                render();
                break;
            case "state":
                state = data.state;
                render();
                break;
            case "classroom-answer-history":
                if (!isTeacher() || state.phase !== "active" || !historyRequestPending ||
                    data.fromQIndex !== nextHistoryIndex) break;
                historyRequestPending = false;
                if (!Array.isArray(data.questions) || !Number.isInteger(data.nextQIndex) ||
                    data.nextQIndex <= nextHistoryIndex || data.nextQIndex > state.qIndex) break;
                answerHistory = answerHistory.concat(data.questions);
                nextHistoryIndex = data.nextQIndex;
                renderDashboard();
                requestAnswerHistory();
                break;
            case "participant-moderated":
                if (!isTeacher()) break;
                if (data.action === "rename") {
                    const participant = state.participants.find(item => item.id === data.participantId);
                    if (participant) {
                        for (const question of answerHistory) {
                            const answer = question.answers.find(item => item.id === participant.id);
                            if (answer) answer.name = participant.name;
                        }
                    }
                }
                teacherDashboard.acknowledgeModeration(data);
                break;
            case "removed":
                if (!roomEnded) showRemoved(data.message);
                break;
            case "group-message-sent":
                discussion.acknowledge(data.id);
                break;
            case "error":
                if (isTeacher() && data.code?.startsWith("participant-") && teacherDashboard.rejectModeration(data)) break;
                if (typeof data.message === "string" && data.message.includes("見つかりません")) {
                    showStatus("connectionStatus", "");
                    showView("invalid");
                    readingSettings.hidden = true;
                    roomEnded = true;
                    try { ws.close(); } catch (e) { /* ignore */ }
                    return;
                }
                if (!myId) {
                    pendingPassword = "";
                    pendingRosterNumber = null;
                    const rejected = ws;
                    ws = null;
                    rejected?.close();
                    showView("join");
                    $("joinButton").disabled = false;
                    showStatus("connectionStatus", "");
                    if (data.code === "password-required" || data.code === "invalid-password") {
                        renderRoomBrand(true);
                        showJoinPassword();
                        const password = $("joinPassword");
                        password.setAttribute("aria-invalid", "true");
                        password.focus();
                        password.select();
                    } else if (data.code === "invalid-roster-number") {
                        renderRoomBrand(true);
                        showJoinRosterNumber();
                        const rosterNumber = $("joinRosterNumber");
                        rosterNumber.setAttribute("aria-invalid", "true");
                        rosterNumber.focus();
                        rosterNumber.select();
                    }
                }
                if (data.code === "visibility-changed" && renderedStage === "writing") {
                    pendingAnswer = null;
                    visibilityChanged = true;
                    renderWriting();
                    return;
                }
                if (data.code === "invalid-group-code" || data.code === "group-locked") {
                    showStatus("groupJoinError", data.message);
                    $("groupJoinCode").focus();
                    return;
                }
                if (["discussion-not-open", "invalid-group", "invalid-group-message", "group-message-rate", "stale-question"].includes(data.code) &&
                    discussion.reject(data.message)) return;
                if (pendingAnswer !== null) {
                    pendingAnswer = null;
                    renderWriting();
                }
                showError(data.message);
                break;
            case "left":
                if (leaveTimer !== null) leaveRoomPage();
                break;
            case "superseded":
                showSuperseded();
                break;
            default:
                break;
        }
    }

    function send(payload) {
        if (!connected || ws?.readyState !== WebSocket.OPEN) return false;
        ws.send(JSON.stringify(payload));
        return true;
    }

    // ------- 描画 -------

    function render() {
        if (!state) return;
        hideError();
        const active = state.phase === "active";
        const teacher = isTeacher();
        const needsGroup = isClassroom() && !teacher && state.groupCount && !state.group;
        const stage = active ? (teacher ? "teacher" : needsGroup ? "group-join" : state.revealed ? "revealed" : "writing") : state.phase;
        if (teacher) {
            classroomTools.render(state.phase, state.qIndex, state.question);
            renderDashboard();
            requestAnswerHistory();
        }
        renderClassroomGroups(teacher, active);
        groupDiscussion.render(state, connected, myId);
        const stageChanged = renderedStage !== stage;
        renderedStage = stage;
        showView("room");
        for (const [key, body] of Object.entries(bodies)) body.hidden = key !== stage;
        renderRoomBrand(isClassroom());
        $("questionProgress").hidden = !active || teacher || Boolean(needsGroup);
        const finishing = teacher && active && state.revealed && state.qIndex + 1 === state.total;
        $("roomActions").hidden = isClassroom() ? !teacher || stage === "ended" || finishing : !active;
        $("endRoomButton").textContent = isClassroom() ? "授業を終える" : "全員の対話を終える";
        $("leaveRoomLink").hidden = isClassroom();
        const inviteHidden = isClassroom() ? !teacher || stage === "ended" : stage !== "lobby";
        $("inviteCard").hidden = inviteHidden;
        if (inviteHidden && $("inviteQrDialog").open) $("inviteQrDialog").close();
        $("invitePasswordNote").hidden = !state.passwordRequired;
        $("enlargedPasswordNote").hidden = !state.passwordRequired;
        $("inviteRosterNumberNote").hidden = !teacher || !state.rosterNumberRequired;
        $("lobbyQuitLink").hidden = stage !== "lobby" || (isClassroom() && (!returnUrl || teacher));
        readingSettings.hidden = stage === "ended";

        if (stage === "ended") {
            roomEnded = true;
            pendingAnswer = null;
            $("answersList").replaceChildren();
            $("teacherAnswersList").replaceChildren();
            answerHistory = [];
            historyRequestPending = false;
            renderSpotlight(false);
            $("submittedText").textContent = "";
            $("answerInput").value = "";
            clearQuestionView();
            if (isClassroom()) {
                $("endedHeading").textContent = "授業を終えました";
                $("endedBackLink").href = teacher ? teacherSetupUrl : classroomEntryUrl;
                $("endedBackLink").textContent = teacher ? "← 授業の準備へ戻る" : "← 授業の入室画面へ";
                try {
                    window.sessionStorage.removeItem(sessionKey);
                    if (classroomHostKey) window.sessionStorage.removeItem(classroomHostKeyStorage);
                } catch (error) { /* 保存領域が使えない場合も終了を表示する */ }
            }
            if (stageChanged) $("endedHeading").focus();
            state = null;
            return;
        }

        if (stage === "lobby") {
            renderLobby();
            if (stageChanged) $(teacher ? "teacherOverviewHeading" : "lobbyHeading").focus();
            return;
        }

        if (stage === "group-join") {
            clearQuestionView();
            if (stageChanged) $("groupJoinCode").focus();
            return;
        }

        const newQuestion = currentQuestion?.index !== state.qIndex;
        if (newQuestion) {
            currentQuestion = {
                index: state.qIndex,
                question: state.question?.trim() ?? "",
                scenario: state.scenario?.trim() ?? ""
            };
            editing = false;
            pendingAnswer = null;
            visibilityChanged = false;
            privateDraft = false;
            $("answerInput").value = state.myAnswer ?? "";
            if (isClassroom()) {
                $("answersList").replaceChildren();
                $("submittedText").textContent = "";
            }
            setHintsPanelOpen(false);
            setDetailPanelOpen(false);
            $("teacherScenario").open = false;
            $("progressLabel").textContent = `問い ${state.qIndex + 1} / ${state.total}`;
            $("progressBar").max = state.total;
            $("progressBar").value = state.qIndex + 1;
            refreshQuestionReadings();
        }

        if (stage === "writing") renderWriting();
        if (stage === "teacher") renderTeacher();
        if (stage === "revealed") renderRevealed();
        renderSpotlight(teacher);
        if (stageChanged && stage === "revealed") {
            $(renderedSpotlightId ? "spotlightHeading" : "revealHeading").focus();
        } else if (newQuestion) {
            $("qText").focus({ preventScroll: true });
            window.scrollTo(0, 0);
        }
    }

    function clearQuestionView() {
        currentQuestion = null;
        $("qScenario").hidden = true;
        $("teacherScenario").hidden = true;
        $("qText").hidden = true;
        $("scenarioText").replaceChildren();
        $("qText").replaceChildren();
        updateStatus("progressLabel", "");
        showStatus("readingStatus", "");
        setHintsPanelOpen(false);
        setDetailPanelOpen(false);
        renderHelpers({}, {});
    }

    function renderQuestionText() {
        const { question, scenario } = currentQuestion;
        const readings = furiganaEnabled ? currentQuestion.readings : null;
        const scenarioBlock = $("qScenario");
        const scenarioDetails = $("teacherScenario");
        if (isTeacher() && scenarioBlock.parentElement !== scenarioDetails) scenarioDetails.append(scenarioBlock);
        scenarioDetails.hidden = !isTeacher() || !scenario;
        scenarioBlock.hidden = !scenario;
        $("qText").hidden = !question;
        renderReadingText($("scenarioText"), scenario, readings?.scenario, true);
        renderReadingText($("qText"), question, readings?.question, true);
        renderHelpers(readings ?? {});
    }

    async function loadQuestionReadings() {
        const card = currentQuestion;
        showStatus("readingStatus", "ふりがなを読み込んでいます…");
        if (card.loading) return;
        card.loading = true;
        try {
            const key = readingAssetKey(card.question, card.scenario);
            const response = await fetch(`/reading-assets/${key}.json`);
            if (response.status === 404) {
                card.readings = {};
            } else {
                if (!response.ok) throw new Error("読み込みに失敗しました。");
                const matches = await response.json();
                const match = matches.find(entry => entry.question === card.question && entry.scenario === card.scenario);
                card.readings = match?.readings ?? {};
            }
        } catch (error) {
            if (currentQuestion === card && furiganaEnabled) {
                showStatus("readingStatus", "ふりがなを読み込めませんでした。もう一度切り替えると再試行できます。");
            }
            return;
        } finally {
            card.loading = false;
        }
        if (currentQuestion === card && furiganaEnabled) {
            refreshQuestionReadings();
        }
    }

    function refreshQuestionReadings() {
        if (!currentQuestion) return;
        renderQuestionText();
        if (furiganaEnabled && !currentQuestion.readings) {
            loadQuestionReadings();
            return;
        }
        const missing = furiganaEnabled && Object.keys(currentQuestion.readings).length === 0;
        showStatus("readingStatus", missing ? "この問いのふりがなはありません。" : "");
    }

    function renderParticipants() {
        const list = $("lobbyParticipants");
        list.hidden = isTeacher();
        if (list.hidden) return;
        const chips = state.participants.map(p => {
            const mine = p.id === myId;
            const status = p.connected ? (p.lobbyReady ? "・準備済み" : "") : "・オフライン";
            const role = p.role === "teacher" ? "（教師）" : "";
            return `<li${mine ? ' class="me"' : ""}>${escapeHtml(p.name)}${role}${mine ? "（あなた）" : ""}${status}</li>`;
        });
        list.innerHTML = chips.join("");
    }

    function renderLobby() {
        renderParticipants();
        const participants = connectedParticipants();
        const readyButton = $("readyButton");
        const startButton = $("classroomStartButton");
        const heading = $("lobbyHeading");
        heading.classList.toggle("visually-hidden", isTeacher());
        readyButton.hidden = isClassroom();
        startButton.hidden = !isTeacher();
        if (isClassroom()) {
            const students = state.participants.filter(p => p.role === "student");
            const connectedCount = students.filter(p => p.connected).length;
            heading.textContent = isTeacher() ? "授業を始める準備" : "授業の開始待ち";
            updateStatus("lobbyCountLabel", `児童・生徒 ${students.length} / ${state.studentLimit}名・接続中 ${connectedCount}名・全${state.total}問`);
            showStatus("readyStatusLabel", isTeacher() ? "" : "教師が授業を始めるまでお待ちください。");
            startButton.disabled = !connected;
            $("classroomSetup").hidden = !isTeacher();
            if (isTeacher()) {
                $("classroomActivity").value = state.groupCount ? "groups" : "class";
                $("classroomGroupCountField").hidden = !state.groupCount;
                $("classroomGroupCount").value = String(state.groupCount || 2);
                $("lobbyWaitForAll").checked = Boolean(state.waitForAll);
            }
            return;
        }
        const readyCount = participants.filter(p => p.lobbyReady).length;
        const ready = me()?.lobbyReady === true;
        const moveFocus = ready && document.activeElement === readyButton;
        updateStatus("lobbyCountLabel", `接続中 ${participants.length}人・全${state.total}問`);
        const enoughParticipants = participants.length >= MIN_LIVE_PARTICIPANTS;
        readyButton.disabled = ready || !connected || !enoughParticipants;
        readyButton.textContent = ready ? "準備済み" : "準備できた";
        updateStatus("readyStatusLabel", !enoughParticipants
            ? "対話は2人以上で始められます。招待リンクやルームコードを相手に送ってください。"
            : ready
                ? `ほかの人の準備を待っています（${readyCount} / ${participants.length}人）。`
                : `全員が準備できたら始まります（${readyCount} / ${participants.length}人）。`);
        if (moveFocus) $("readyStatusLabel").focus({ preventScroll: true });
    }

    function renderClassroomGroups(teacher, active) {
        const groupMode = Boolean(state.groupCount);
        const inClass = state.phase !== "ended";
        $("studentGroupJoin").hidden = !groupMode || teacher || !inClass || (active && Boolean(state.group));
        $("classroomGroupLabel").hidden = !active || !state.group;
        $("classroomGroupCodes").hidden = !teacher || !groupMode || !inClass;
        if (state.group) updateStatus("classroomGroupLabel", `グループ ${state.group}`);
        if (!teacher && groupMode) {
            updateStatus("studentGroupStatus", state.group
                ? `グループ ${state.group} に参加中です。授業が始まるまでは別のコードで変更できます。`
                : "先生から受け取ったグループコードを入力してください。");
        }
        if (!teacher || !groupMode || !inClass) return;
        const list = $("classroomGroupCodeList");
        const markup = state.groupCodes.map((code, index) => {
            const members = state.participants.filter(p => p.group === index + 1);
            const count = active ? `提出 ${members.filter(p => p.submitted).length} / ${members.length}名` : `参加 ${members.length}名`;
            return `<li><span>グループ ${index + 1}</span><code>${escapeHtml(code)}</code><span class="muted">${count}</span></li>`;
        }).join("");
        if (list.innerHTML !== markup) list.innerHTML = markup;
    }

    function draftAudienceExpanded() {
        return privateDraft && state.myAnswer === null && state.visibility === "class";
    }

    function renderWriting() {
        if (pendingAnswer !== null && state.myAnswer === pendingAnswer) {
            editing = false;
            pendingAnswer = null;
            privateDraft = false;
        }
        const participants = waitingParticipants();
        const submittedCount = participants.filter(p => p.submitted).length;
        const submitted = me()?.submitted === true;
        const waiting = submitted && !editing;
        $("answerEditor").hidden = waiting;
        $("submittedAnswer").hidden = !waiting;
        if (waiting) $("submittedText").textContent = state.myAnswer || "書かずに済ませました。";
        $("submitAnswerButton").hidden = waiting;
        $("skipAnswerButton").hidden = submitted || editing;
        $("editAnswerButton").hidden = !waiting;
        const sending = pendingAnswer !== null;
        $("answerInput").readOnly = sending;
        $("submitAnswerButton").disabled = sending || !connected;
        $("skipAnswerButton").disabled = sending || !connected;
        updateCharCount();

        if (isClassroom()) {
            const visibility = state.myAnswerVisibility ?? state.visibility;
            const audience = visibility === "group" ? "教師が討議を始めると、同じグループに共有されます。"
                : visibility === "class" ? "教師が公開するとクラス全員に表示されます。" : "教師のみに表示されます。";
            showStatus("answerVisibilityNote", `この回答は${audience}`);
            const status = waiting ? "送信済み。教師が回答を締め切るまで編集できます。"
                : draftAudienceExpanded() ? "公開範囲が「教師のみ」から「クラス全員」に変わりました。送信前に内容を確認してください。"
                : "書き終えたら送信してください。";
            updateStatus("writeStatusLabel", sending ? "意見を送信しています…" : visibilityChanged
                ? "公開範囲が変更されました。表示を確認して、もう一度送信してください。"
                : status);
            return;
        }
        const count = `${submittedCount}/${participants.length}人`;
        const reconnecting = participants.some(p => p.reconnecting && !p.submitted);
        const status = reconnecting
            ? `一時的に接続が切れた人がいます。再接続を少し待ちます（${count}）。`
            : waiting ? `送信済み。ほかの人の回答待ち（${count}）。`
                : `回答がそろうと公開します（${count}）。`;
        updateStatus("writeStatusLabel", sending ? "意見を送信しています…" : status);
    }

    function renderRevealed() {
        const classroom = isClassroom();
        const answers = classroom && !connected ? [] : state.answers;
        const list = $("answersList");
        list.innerHTML = answers.map(a => {
            const notWritten = a.text === null;
            const skipped = a.text === "";
            const mineAnswer = a.id === myId;
            const who = `${escapeHtml(a.name)}${mineAnswer ? "（あなた）" : ""}`;
            const text = notWritten ? "（書いていませんでした）" : skipped ? "（書かずに済ませました）" : a.text;
            const emptyClass = notWritten || skipped ? " empty" : "";
            return `<li>
                <p class="who${mineAnswer ? " mine" : ""}">${who}</p>
                <p class="text${emptyClass}">${escapeHtml(text)}</p>
            </li>`;
        }).join("");

        const button = $("nextCheckButton");
        button.hidden = classroom;
        if (classroom) {
            $("revealHeading").textContent = state.group ? `グループ ${state.group} の回答`
                : answers.length > 0 ? "クラスに公開された回答" : "回答の受付を終了しました";
            $("revealPrompt").hidden = answers.length === 0;
            updateStatus("nextStatusLabel", "教師が次の問いに進むまでお待ちください。");
            return;
        }
        const participants = waitingParticipants();
        const nextCount = participants.filter(p => p.nextOk).length;
        const checked = me()?.nextOk === true;
        const last = state.qIndex + 1 >= state.total;
        const moveFocus = checked && document.activeElement === button;
        button.disabled = checked || !connected;
        button.textContent = checked ? "確認済み" : last ? "最後の問いを終える" : "次の問いへ";
        const count = `${nextCount} / ${participants.length}人`;
        const reconnecting = participants.some(p => p.reconnecting && !p.nextOk);
        updateStatus("nextStatusLabel", reconnecting
            ? `一時的に接続が切れた人がいます。再接続を少し待ちます（${count}）。`
            : checked
                ? `ほかの人の確認を待っています（${count}）。`
                : `全員が確認すると${last ? "対話を終えます" : "次の問いへ進みます"}（${count}）。`);
        if (moveFocus) $("nextStatusLabel").focus({ preventScroll: true });
    }

    function renderTeacher() {
        const students = state.participants.filter(p => p.role === "student");
        const pendingCount = students.filter(p => !p.submitted).length;
        const waitingForAnswers = state.waitForAll && pendingCount > 0;
        showStatus("classroomAnswerCount", !state.revealed && waitingForAnswers
            ? `未提出の児童・生徒が${pendingCount}名います。全員の提出後に締め切れます。`
            : "");
        $("classroomWaitForAll").checked = Boolean(state.waitForAll);

        const groupMode = Boolean(state.groupCount);
        const classVisibility = state.visibility === "class";
        $("classroomVisibility").hidden = groupMode;
        $("teacherOnlyVisibilityButton").setAttribute("aria-pressed", String(!classVisibility));
        $("classVisibilityButton").setAttribute("aria-pressed", String(classVisibility));
        updateStatus("classroomVisibilityStatus", classVisibility
            ? "切り替え後に初めて提出された回答が公開対象です。"
            : "回答は教師の画面に表示されます。");

        const reveal = $("classroomRevealButton");
        const next = $("classroomNextButton");
        const closeHadFocus = document.activeElement === reveal;
        reveal.hidden = state.revealed;
        reveal.disabled = !connected || waitingForAnswers;
        reveal.textContent = groupMode ? "締め切ってグループ討議を始める" : classVisibility ? "回答を公開する" : "回答を締め切る";
        next.hidden = !state.revealed;
        updateStatus("classroomNextButton", state.qIndex + 1 === state.total ? "授業を終える" : "次の問いへ");
        if (closeHadFocus && state.revealed) next.focus({ preventScroll: true });
    }

    function focusAnswerDetails(id) {
        if ($("teacherAnswersPanel").hidden) {
            $("teacherAnswersTab").focus({ preventScroll: true });
            return;
        }
        const button = Array.from($("teacherAnswersList").querySelectorAll("button[data-answer-id]"))
            .find(item => item.dataset.answerId === id && Number(item.dataset.qIndex) === state.qIndex);
        (button ?? $("teacherAnswerSearch")).focus({ preventScroll: true });
    }

    function renderSpotlight(teacher) {
        const panel = $("spotlightPanel");
        const answer = connected && isClassroom() && state.phase === "active"
            ? state.answers?.find(item => item.id === state.spotlightId)
            : null;
        const previous = renderedSpotlightId;
        renderedSpotlightId = answer?.id ?? null;
        const moveFocus = panel.contains(document.activeElement);
        panel.hidden = !answer;
        $("spotlightActions").hidden = !teacher;
        const audience = answer?.visibility === "class" ? "クラス全員と投影画面に表示中"
            : answer?.visibility === "group" ? `グループ ${answer.group} に表示中` : "教師の画面に表示中";
        showStatus("spotlightAudience", teacher && answer ? audience : "");
        updateStatus("spotlightName", answer?.name ?? "");
        updateStatus("spotlightText", answer?.text ?? "");
        if (renderedSpotlightId === previous) return;
        if (!teacher) {
            if (answer) $("spotlightHeading").focus();
            else if (moveFocus && state?.phase === "active" && state.revealed) $("revealHeading").focus({ preventScroll: true });
            return;
        }
        if (!answer && moveFocus && previous) focusAnswerDetails(previous);
    }

    // ------- 助け舟（会話のヒント/問いの背景） -------
    // 本流の質問画面と同じ作法: ボタンはデータがあるときだけ出る。
    // どちらかを開いたらもう一方を閉じ、問いが変わったら両方閉じる

    function setHintsPanelOpen(isOpen) {
        if (isOpen) setDetailPanelOpen(false);
        $("hintsPanel").hidden = !isOpen;
        $("hintButton").setAttribute("aria-expanded", String(isOpen));
    }

    function setDetailPanelOpen(isOpen) {
        if (isOpen) setHintsPanelOpen(false);
        $("detailPanel").hidden = !isOpen;
        $("detailButton").setAttribute("aria-expanded", String(isOpen));
    }

    function renderHelpers(readings, question = state) {
        const { hints = [], summary = [], detail = "", sources = [], terms = [] } = question;
        const hasHints = hints.length > 0;
        const detailText = detail.trim();
        const hasDetail = summary.length > 0 || detailText !== "" || terms.length > 0 || sources.length > 0;
        $("helperTools").hidden = !hasHints && !hasDetail;
        $("hintButton").hidden = !hasHints;
        $("detailButton").hidden = !hasDetail;

        const append = (parent, tag, text, path) => {
            const element = document.createElement(tag);
            renderReadingText(element, text, readings[path]);
            parent.append(element);
            return element;
        };
        const hintsList = $("hintsList");
        hintsList.replaceChildren();
        hints.forEach((hint, index) => append(hintsList, "li", hint, `hints.${index}`));

        $("summarySection").hidden = summary.length === 0;
        const summaryList = $("summaryList");
        summaryList.replaceChildren();
        summary.forEach((block, index) => {
            const path = `summary.${index}`;
            if (block.type === "text") {
                append(summaryList, "p", block.text, `${path}.text`);
            } else {
                const list = document.createElement("ul");
                for (const [itemIndex, item] of block.items.entries()) {
                    const li = document.createElement("li");
                    const itemPath = `${path}.items.${itemIndex}`;
                    if (item.label) {
                        append(li, "strong", item.label, `${itemPath}.label`);
                        li.append(" ");
                    }
                    append(li, "span", item.text, `${itemPath}.text`);
                    list.append(li);
                }
                summaryList.append(list);
            }
        });
        renderReadingText($("detailText"), detailText, readings["detail.text"]);
        $("detailText").hidden = detailText === "";
        $("termsSection").hidden = terms.length === 0;
        const termsList = $("termsList");
        termsList.replaceChildren();
        terms.forEach((term, index) => {
            append(termsList, "dt", term.term, `terms.${index}.term`);
            append(termsList, "dd", term.definition, `terms.${index}.definition`);
        });

        $("sourcesSection").hidden = sources.length === 0;
        const sourcesList = $("sourcesList");
        sourcesList.replaceChildren();
        sources.forEach((source, index) => {
            const item = document.createElement("li");
            // ルームから届いたURLは、配信時に収録した出典に一致するものだけリンクにする。
            const href = catalogSourceUrls.get(source.url);
            const element = append(item, href ? "a" : "span", source.title, `detail.sources.${index}.title`);
            if (href) {
                element.href = href;
                element.target = "_blank";
                element.rel = "noopener noreferrer";
            } else if (source.url) {
                item.append(" ", source.url);
            }
            sourcesList.append(item);
        });
    }

    function updateCharCount() {
        $("charCount").textContent = String($("answerInput").value.length);
    }

    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // ------- イベント -------

    $("joinForm").addEventListener("submit", async event => {
        event.preventDefault();
        const button = $("joinButton");
        if (button.disabled) return;
        const name = $("nameInput").value.trim();
        if (!name || name.length > NAME_MAX) {
            showError(`${joinNameField}は1〜${NAME_MAX}文字で入力してください。`);
            $("nameInput").focus();
            return;
        }
        const rosterNumberInput = $("joinRosterNumber");
        const numberText = rosterNumberInput.value.trim().replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xFF10));
        const rosterNumber = rosterNumberInput.disabled ? null : Number(numberText);
        if (rosterNumber !== null && (!/^[0-9]{1,3}$/.test(numberText) || rosterNumber === 0)) {
            showError("名簿番号は1〜999の数字で入力してください。");
            rosterNumberInput.setAttribute("aria-invalid", "true");
            rosterNumberInput.focus();
            return;
        }
        hideError();
        button.disabled = true;
        showStatus("connectionStatus", "ルームに接続しています…");
        pendingName = name;
        pendingPassword = $("joinPassword").disabled ? "" : $("joinPassword").value;
        pendingRosterNumber = rosterNumber;
        pendingTurnstileToken = classroomHostKey ? null : await getTurnstileToken();
        showView("room");
        connect();
    });

    $("joinPassword").addEventListener("input", event => event.target.removeAttribute("aria-invalid"));
    $("joinRosterNumber").addEventListener("input", event => event.target.removeAttribute("aria-invalid"));

    function submitAnswer(text) {
        const payload = { t: "answer", text };
        if (isClassroom()) {
            payload.qIndex = state.qIndex;
            payload.visibilityEpoch = state.visibilityEpoch;
        }
        if (pendingAnswer !== null || !send(payload)) return;
        pendingAnswer = text.trim();
        visibilityChanged = false;
        renderWriting();
        $("writeStatusLabel").focus({ preventScroll: true });
    }

    $("answerInput").addEventListener("input", () => {
        updateCharCount();
        if (!isClassroom() || state.myAnswer !== null) return;
        if (!$("answerInput").value.trim()) {
            const wasExpanded = draftAudienceExpanded();
            privateDraft = false;
            if (wasExpanded) renderWriting();
        } else if (state.visibility === "teacher") {
            privateDraft = true;
        }
    });

    $("submitAnswerButton").addEventListener("click", () => {
        const text = $("answerInput").value;
        if (!text.trim()) {
            if (!window.confirm("空欄のまま送信します。よろしいですか？")) return;
        } else if (draftAudienceExpanded() && !window.confirm(
            "公開範囲が変わりました。先生が公開すると、名前と回答がクラス全員と投影画面に表示されます。このまま送信しますか？"
        )) {
            $("answerInput").focus();
            return;
        }
        submitAnswer(text);
    });

    // 書かずに済ませる: 空欄のまま「書き終えた」扱いになる
    $("skipAnswerButton").addEventListener("click", () => {
        if (!window.confirm("空欄のまま送信します。よろしいですか？")) return;
        submitAnswer("");
    });

    $("editAnswerButton").addEventListener("click", () => {
        editing = true;
        $("answerInput").value = state.myAnswer ?? "";
        renderWriting();
        $("answerInput").focus();
    });

    $("readyButton").addEventListener("click", () => send({ t: "ready" }));
    $("nextCheckButton").addEventListener("click", () => send({ t: "advance" }));
    $("classroomStartButton").addEventListener("click", () => send({ t: "start" }));

    $("classroomActivity").addEventListener("change", event => {
        const groupCount = event.target.value === "groups" ? Number($("classroomGroupCount").value) : 0;
        send({ t: "classroom-settings", groupCount });
    });
    $("classroomGroupCount").addEventListener("change", event => {
        send({ t: "classroom-settings", groupCount: Number(event.target.value) });
    });
    for (const id of ["lobbyWaitForAll", "classroomWaitForAll"]) {
        $(id).addEventListener("change", event => send({ t: "classroom-settings", waitForAll: event.target.checked }));
    }
    $("groupJoinForm").addEventListener("submit", event => {
        event.preventDefault();
        showStatus("groupJoinError", "");
        send({ t: "group-join", code: $("groupJoinCode").value });
    });

    function sendTeacherAction(t, fields = {}) {
        if (isTeacher() && state.phase === "active") send({ t, qIndex: state.qIndex, ...fields });
    }

    for (const [id, visibility] of [["teacherOnlyVisibilityButton", "teacher"], ["classVisibilityButton", "class"]]) {
        $(id).addEventListener("click", () => {
            sendTeacherAction("visibility", { visibility });
        });
    }
    $("classroomRevealButton").addEventListener("click", () => sendTeacherAction("reveal"));
    $("classroomNextButton").addEventListener("click", () => {
        if (isTeacher() && state.qIndex + 1 === state.total) $("endRoomButton").click();
        else sendTeacherAction("advance");
    });
    $("teacherAnswerShare").addEventListener("click", event => {
        const id = event.currentTarget.dataset.spotlightId;
        if (!id || !isTeacher() || !state.revealed) return;
        const answer = state.answers?.find(item => item.id === id);
        if (answer?.visibility === "class" || answer?.visibility === "group") {
            sendTeacherAction("spotlight", { participantId: state.spotlightId === id ? null : id });
        }
    });
    $("spotlightCloseButton").addEventListener("click", () => sendTeacherAction("spotlight", { participantId: null }));

    $("shareInviteButton").addEventListener("click", async () => {
        const input = $("inviteLink");
        input.hidden = true;
        showStatus("inviteStatus", "");
        if (typeof navigator.share === "function") {
            try {
                // 教師用のURLを渡さず、QRコードと同じ参加者用リンクを共有する。
                await navigator.share({ title: document.title, url: joinUrl });
                return;
            } catch (error) {
                if (error?.name === "AbortError") return;
            }
        }
        try {
            await navigator.clipboard.writeText(joinUrl);
            showStatus("inviteStatus", "招待リンクをコピーしました。");
        } catch {
            // LAN内のHTTP接続など、共有も自動コピーも使えない場合。
            showStatus("inviteStatus", "下の招待リンクをコピーして相手に送ってください。");
            input.value = joinUrl;
            input.hidden = false;
            input.focus();
            input.select();
        }
    });

    $("enlargeInviteQr").addEventListener("click", () => $("inviteQrDialog").showModal());

    $("hintButton").addEventListener("click", () => setHintsPanelOpen($("hintsPanel").hidden));
    $("detailButton").addEventListener("click", () => setDetailPanelOpen($("detailPanel").hidden));

    function leaveRoomPage() {
        clearTimeout(leaveTimer);
        leaveTimer = null;
        roomEnded = true;
        try { window.sessionStorage.removeItem(sessionKey); } catch (error) { /* 保存不可でも戻る */ }
        window.location.assign($("leaveRoomLink").href);
    }

    for (const id of ["lobbyQuitLink", "leaveRoomLink"]) {
        $(id).addEventListener("click", event => {
            if (isClassroom() || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (leaveTimer !== null) return;
            if (!send({ t: "leave" })) return leaveRoomPage();
            // 退出がサーバーに届いてから移動する。接続が切れた場合にも操作を止めない。
            leaveTimer = setTimeout(leaveRoomPage, 1500);
        });
    }

    // 「対話を終える」。全員の意見が削除されるので、確認のうえ
    $("endRoomButton").addEventListener("click", () => {
        const subject = isClassroom() ? "授業" : "対話";
        if (window.confirm(`${subject}を終えると、書かれた意見はすべて削除されます。よろしいですか？`)) {
            send({ t: "end" });
        }
    });

    function renderReadingSettings() {
        document.querySelector("main.app").classList.toggle("large-text", largeText);
        $("standardTextButton").setAttribute("aria-pressed", String(!largeText));
        $("largeTextButton").setAttribute("aria-pressed", String(largeText));
        $("furiganaToggle").setAttribute("aria-pressed", String(furiganaEnabled));
        $("furiganaState").textContent = furiganaEnabled ? "オン" : "オフ";
    }

    function saveReadingSettings() {
        try {
            window.localStorage.setItem(readingPreferenceKey, JSON.stringify({ furigana: furiganaEnabled, largeText }));
        } catch (error) { /* この画面の表示には反映する */ }
        renderReadingSettings();
    }

    $("furiganaToggle").addEventListener("click", () => {
        furiganaEnabled = !furiganaEnabled;
        saveReadingSettings();
        refreshQuestionReadings();
    });

    for (const [id, isLarge] of [["standardTextButton", false], ["largeTextButton", true]]) {
        $(id).addEventListener("click", () => {
            largeText = isLarge;
            saveReadingSettings();
        });
    }

    document.addEventListener("click", event => {
        if (!readingSettings.contains(event.target)) readingSettings.open = false;
    });

    readingSettings.addEventListener("keydown", event => {
        if (event.key === "Escape" && readingSettings.open) {
            readingSettings.open = false;
            readingSettings.querySelector("summary").focus();
        }
    });

    // ------- 起動 -------

    // 入室前と開始前は、戻り先が分かっていれば直前の画面へ戻せる。
    if (returnUrl) {
        for (const id of ["invalidBackLink", "joinBackLink"]) {
            const link = $(id);
            if (link) { link.href = returnUrl; link.textContent = "← 戻る"; }
        }
        $("lobbyQuitLink").href = returnUrl;
        $("leaveRoomLink").href = returnUrl;
    }

    if (!code || !VALID_CODE.test(code)) {
        showView("invalid");
        return;
    }
    $("joinCodeLabel").textContent = code;
    $("codeLabel").textContent = code;
    $("enlargedCodeLabel").textContent = code;
    try {
        const qr = window.qrcode(0, "M");
        qr.addData(joinUrl);
        qr.make();
        $("qrBox").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
        $("enlargedQrBox").replaceChildren($("qrBox").firstElementChild.cloneNode(true));
        $("enlargeInviteQr").hidden = false;
    } catch (error) {
        $("qrBox").hidden = true;
    }
    renderReadingSettings();
    if (classroomHostKey) {
        renderRoomBrand(true);
        $("joinHeading").textContent = "教師としてルームに入る";
    }
    const session = readSession();
    if (session?.name) {
        const nameInput = $("nameInput");
        nameInput.value = session.name;
        nameInput.readOnly = Boolean(session.pid && session.token);
        if (nameInput.readOnly) $("joinButton").textContent = "再入室する";
    }
    showView("join");
    if (!classroomHostKey) {
        const button = $("joinButton");
        button.disabled = true;
        void loadJoinAccess(Boolean(session?.pid && session?.token)).finally(() => { button.disabled = false; });
    }
})();
