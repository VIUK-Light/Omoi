// Omoi Live ルーム画面。全員が同じURL・同じ画面で、チェックマークを付けて進める。
// ホスト/参加者の区別はない。
// 進行は全員のチェックで自動: ロビー「準備できた」→ 書く「書き終えた」（空欄可）→
// 一斉公開 → 「次へ」→ …最後の問いのチェックで対話が終わる。
// 離脱した人は判定から外れ、再接続すれば復帰する。
(function () {
    "use strict";

    const hostMatch = /^\/host\/([A-Za-z0-9]+)$/.exec(window.location.pathname);
    const guestMatch = /^\/r\/([A-Za-z0-9]+)$/.exec(window.location.pathname);
    const code = hostMatch ? hostMatch[1] : guestMatch ? guestMatch[1] : null;

    const $ = (id) => document.getElementById(id);
    const views = {
        invalid: $("invalidView"),
        join: $("joinView"),
        room: $("roomView")
    };
    const bodies = {
        lobby: $("lobbyBody"),
        writing: $("writingBody"),
        revealed: $("revealedBody"),
        ended: $("endedBody")
    };

    const NAME_MAX = 20;
    const VALID_CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;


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
                existing.addEventListener("load", () => resolve(true));
                existing.addEventListener("error", () => resolve(false));
                return;
            }
            const script = document.createElement("script");
            script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            script.async = true; script.defer = true; script.dataset.turnstile = "1";
            script.onload = () => resolve(true);
            script.onerror = () => resolve(false);
            document.head.appendChild(script);
        });
        return turnstileScriptPromise;
    }
    async function getTurnstileToken() {
        if (!TURNSTILE_SITEKEY) return null;
        // ローカル開発では Turnstile をスキップする（本番のみ検証）
        const loaded = await loadTurnstileScript();
        if (!loaded || !window.turnstile || typeof window.turnstile.render !== "function") return null;
        let container = document.getElementById("omoiTurnstileContainer");
        if (!container) {
            container = document.createElement("div");
            container.id = "omoiTurnstileContainer";
            container.style.position = "fixed";
            container.style.right = "16px";
            container.style.bottom = "16px";
            container.style.zIndex = "9999";
            document.body.appendChild(container);
        }
        return new Promise((resolve) => {
            const timeout = setTimeout(() => resolve(null), 10000);
            try {
                const widgetId = window.turnstile.render(container, {
                    sitekey: TURNSTILE_SITEKEY,
                    size: "normal",
                    callback: (token) => { clearTimeout(timeout); resolve(token || null); },
                    "error-callback": () => { clearTimeout(timeout); resolve(null); },
                    "expired-callback": () => { clearTimeout(timeout); resolve(null); }
                });

            } catch (e) {
                clearTimeout(timeout);
                resolve(null);
            }
        });
    }

    let ws = null;
    let state = null;
    let myId = null;
    let pendingName = null;
    let pendingTurnstileToken = null;
    let editing = false;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let roomEnded = false;
    let superseded = false;
    let helperQIndex = null;

    const sessionKey = "omoiLive:" + (code ?? "");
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
    // 元のページ（モード選択・警告画面など）。ルーム作成時に r= で受け取る
    const returnUrl = (() => {
        const value = new URLSearchParams(window.location.search).get("r");
        return value && /^https?:\/\//.test(value) ? value : null;
    })();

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

    function connect() {
        if (roomEnded || superseded) return;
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
            reconnectAttempts = 0;
            const session = readSession();
            socket.send(JSON.stringify({
                t: "hello",
                name: pendingName ?? session?.name ?? "",
                prevId: session?.pid ?? null,
                token: session?.token ?? null
            }));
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
            showError("接続できませんでした。ネットワークを確認して、ページを再読み込みしてください。");
            return;
        }
        $("roomView").querySelectorAll("button").forEach(b => { b.disabled = true; });
        const delay = Math.min(1000 * reconnectAttempts, 5000);
        reconnectTimer = setTimeout(connect, delay);
    }

    // 同じ参加者として別の画面から入り直されたとき。
    // ここで再接続すると奪い返して交互に繰り返すので、再読み込みまで待機する
    function showSuperseded() {
        superseded = true;
        $("roomView").querySelectorAll("button").forEach(b => { b.disabled = true; });
        showError("同じ参加者として別の画面から入り直されたため、この画面の接続を終了しました。この画面で続けるときは、ページを再読み込みして入室し直してください。");
    }

    function handleMessage(data) {
        if (!data || typeof data.t !== "string") return;
        switch (data.t) {
            case "welcome":
                myId = data.you?.id ?? null;
                writeSession({ pid: myId, token: data.you?.token ?? null, name: data.you?.name ?? pendingName });
                hideError();
                break;
            case "state":
                state = data.state;
                render();
                break;
            case "error":
                if (typeof data.message === "string" && data.message.includes("見つかりません")) {
                    showView("invalid");
                    roomEnded = true;
                    try { ws.close(); } catch (e) { /* ignore */ }
                    return;
                }
                showError(data.message);
                break;
            case "superseded":
                showSuperseded();
                break;
            default:
                break;
        }
    }

    function send(payload) {
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify(payload));
    }

    // ------- 描画 -------

    function render() {
        if (!state) return;
        hideError();
        // 再接続などで一時的に無効化されたボタンを戻す（個別の無効化は各描画で上書き）
        $("roomView").querySelectorAll("button").forEach(b => { b.disabled = false; });
        if (state.phase === "ended") {
            roomEnded = true;
            showView("room");
            for (const el of Object.values(bodies)) el.hidden = true;
            bodies.ended.hidden = false;
            $("progressLabel").textContent = "";
            $("qScenario").hidden = true;
            $("qText").hidden = true;
            $("helperTools").hidden = true;
            setHintsPanelOpen(false);
            setDetailPanelOpen(false);
            return;
        }
        showView("room");
        for (const el of Object.values(bodies)) el.hidden = true;

        renderQuestion();
        renderParticipants();
        if (state.phase === "lobby") renderLobby();
        else if (state.phase === "active") {
            state.revealed ? renderRevealed() : renderWriting();
        }
        renderHelpers();
    }

    // 場面と問い。回答中も公開後も表示し続ける
    function renderQuestion() {
        const showQuestion = state.phase === "active";
        $("qScenario").hidden = !showQuestion || !state.scenario;
        $("scenarioText").textContent = state.scenario ?? "";
        $("qText").hidden = !showQuestion || !state.question;
        $("qText").textContent = state.question ?? "";
    }

    function renderParticipants() {
        const chips = state.participants.map(p => {
            const mine = p.id === myId;
            const offline = p.connected ? "" : "（オフライン）";
            return `<li${mine ? ' class="me"' : ""}>${escapeHtml(p.name)}${offline}${mine ? "（あなた）" : ""}</li>`;
        });
        $("lobbyParticipants").innerHTML = chips.join("");
    }

    function renderLobby() {
        bodies.lobby.hidden = false;
        $("progressLabel").textContent = "";
        $("lobbyCountLabel").textContent = `${state.participants.length}人が入室しています・全${state.total}問`;

        const connected = connectedParticipants();
        const readyCount = connected.filter(p => p.lobbyReady).length;
        const mine = me();
        const ready = mine?.lobbyReady === true;
        $("readyButton").disabled = ready;
        $("readyButton").textContent = ready ? "準備OK！" : "準備できた";
        $("readyStatusLabel").textContent = ready
            ? "他のみんなのチェックを待っています。"
            : `${readyCount}/${connected.length}人が準備できました。`;

        // 招待用のQRは全員が見られる（_equal: 誰が追加で招いてもよい）
        $("qrCard").hidden = false;
        const joinUrl = window.location.origin + "/r/" + code + carryParams;
        $("joinLink").href = joinUrl;
        $("joinLink").textContent = joinUrl;
        $("codeLabel").textContent = code;
        const box = $("qrBox");
        box.innerHTML = "";
        try {
            const qr = window.qrcode(0, "M");
            qr.addData(joinUrl);
            qr.make();
            box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 6, scalable: true });
        } catch (e) {
            box.textContent = "QRコードを作成できませんでした。リンクを直接共有してください。";
        }

        $("lobbyQuitLink").hidden = !returnUrl;
    }

    let lastQIndex = null;

    function renderWriting() {
        bodies.writing.hidden = false;
        $("progressLabel").textContent = `問い ${state.qIndex + 1}/${state.total}`;

        const connected = connectedParticipants();
        const submittedCount = connected.filter(p => p.submitted).length;
        const mine = me();
        const submitted = mine?.submitted === true;

        const input = $("answerInput");
        const isNewQuestion = state.qIndex !== lastQIndex;
        if (isNewQuestion) {
            editing = false;
            lastQIndex = state.qIndex;
            $("submitAnswerButton").textContent = "書き終えた";
        }
        $("answerArea").hidden = false;
        if (isNewQuestion) {
            input.value = state.myAnswer ?? "";
        } else if (!editing && submitted) {
            input.value = state.myAnswer ?? "";
        }
        input.disabled = submitted && !editing;
        $("submitAnswerButton").hidden = submitted && !editing;
        $("skipAnswerButton").hidden = submitted || editing;
        $("editAnswerButton").hidden = !(submitted && !editing);
        updateCharCount();

        $("writeStatusLabel").textContent = submitted
            ? `${submittedCount}/${connected.length}人が書き終えました。`
            : `${submittedCount}/${connected.length}人が書き終えました。書かない人は「書かずに済ませる」を押してください。`;
    }

    function renderRevealed() {
        bodies.revealed.hidden = false;
        $("progressLabel").textContent = `問い ${state.qIndex + 1}/${state.total}`;

        const connected = connectedParticipants();
        const nextCount = connected.filter(p => p.nextOk).length;
        const mine = me();
        const checked = mine?.nextOk === true;
        const last = state.qIndex + 1 >= state.total;

        const list = $("answersList");
        list.innerHTML = state.answers.map(a => {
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

        $("nextCheckButton").disabled = checked;
        $("nextCheckButton").textContent = checked ? "チェック済み" : "次へ";
        $("nextStatusLabel").textContent = checked
            ? "他のみんなのチェックを待っています。"
            : `${nextCount}/${connected.length}人が次へにチェックしました。` +
              (last ? "全員がチェックすると対話が終わります。" : "全員がチェックすると次の問いに進みます。");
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
        $("detailButtonLabel").textContent = isOpen ? "背景を閉じる" : "問いの背景";
    }

    function renderHelpers() {
        // ロビーと終了後は出さない。回答中も公開後も使える（本流の質問画面と同じ）
        if (state.phase !== "active") {
            $("helperTools").hidden = true;
            setHintsPanelOpen(false);
            setDetailPanelOpen(false);
            return;
        }
        $("helperTools").hidden = false;
        if (state.qIndex !== helperQIndex) {
            helperQIndex = state.qIndex;
            setHintsPanelOpen(false);
            setDetailPanelOpen(false);
            // スマホの「その他」メニューも閉じる（デスクトップは常に開いている）
            if (!toolGroupDesktopQuery.matches) {
                const group = document.querySelector(".question-tool-group");
                if (group) group.open = false;
            }
        }
        const hints = Array.isArray(state.hints)
            ? state.hints.filter(hint => typeof hint === "string" && hint)
            : [];
        const detail = typeof state.detail === "string" ? state.detail : "";
        const terms = Array.isArray(state.terms)
            ? state.terms.filter(term => term && typeof term.term === "string")
            : [];
        const hasHints = hints.length > 0;
        const hasDetail = detail !== "" || terms.length > 0;
        $("hintButton").hidden = !hasHints;
        $("detailButton").hidden = !hasDetail;
        // 「対話を終える」は常にあるので、回答中は「…」自体を出す
        $("helperTools").hidden = false;
        $("endRoomButton").hidden = false;
        $("hintsList").innerHTML = hints.map(hint => `<li>${escapeHtml(hint)}</li>`).join("");
        $("detailText").textContent = detail;
        $("detailText").hidden = detail === "";
        $("termsSection").hidden = terms.length === 0;
        $("termsList").innerHTML = terms.map(term =>
            `<dt>${escapeHtml(term.term)}</dt><dd>${escapeHtml(typeof term.definition === "string" ? term.definition : "")}</dd>`
        ).join("");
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

    $("joinButton").addEventListener("click", async () => {
        const name = $("nameInput").value.trim();
        if (!name || name.length > NAME_MAX) {
            showError("ニックネームは1〜20文字で入力してください。");
            return;
        }
        hideError();
        pendingName = name;
        pendingTurnstileToken = await getTurnstileToken();
        showView("room");
        connect();
    });

    $("nameInput").addEventListener("keydown", (event) => {
        if (event.key === "Enter") $("joinButton").click();
    });

    $("answerInput").addEventListener("input", updateCharCount);

    $("submitAnswerButton").addEventListener("click", () => {
        send({ t: "answer", text: $("answerInput").value });
    });

    // 書かずに済ませる: 空欄のまま「書き終えた」扱いになる
    $("skipAnswerButton").addEventListener("click", () => {
        if (!window.confirm("空欄のまま送信します。よろしいですか？")) return;
        send({ t: "answer", text: "" });
    });

    $("editAnswerButton").addEventListener("click", () => {
        editing = true;
        $("answerInput").disabled = false;
        $("editAnswerButton").hidden = true;
        $("submitAnswerButton").hidden = false;
        $("answerInput").focus();
    });

    $("readyButton").addEventListener("click", () => send({ t: "ready" }));
    $("nextCheckButton").addEventListener("click", () => send({ t: "advance" }));

    // ロビーの「やめて戻る」。個人の離脱で、部屋は3時間後に自動で消える
    $("lobbyQuitLink").addEventListener("click", (event) => {
        event.preventDefault();
        if (returnUrl) window.location.href = returnUrl;
    });

    $("hintButton").addEventListener("click", () => setHintsPanelOpen($("hintsPanel").hidden));
    $("detailButton").addEventListener("click", () => setDetailPanelOpen($("detailPanel").hidden));

    // 「対話を終える」。全員の意見が削除されるので、確認のうえ
    $("endRoomButton").addEventListener("click", () => {
        if (window.confirm("対話を終えると、書かれた意見はすべて削除されます。よろしいですか？")) {
            send({ t: "end" });
        }
    });

    // 「その他」メニュー(details)。デスクトップでは常に開いてボタンを直接並べ、
    // スマホでは … ボタンで開閉する。スマホでメニューを閉じたら、そこから開いた
    // パネル（ヒント/背景）も一緒に閉じる。外側クリックと Escape でも閉じる。
    // いずれも本流の質問画面と同じ
    const toolGroup = document.querySelector(".question-tool-group");
    const toolGroupDesktopQuery = window.matchMedia("(min-width: 600px)");
    const syncToolGroup = () => {
        if (toolGroup) toolGroup.open = toolGroupDesktopQuery.matches;
    };
    syncToolGroup();
    toolGroupDesktopQuery.addEventListener("change", syncToolGroup);
    if (toolGroup) {
        toolGroup.addEventListener("toggle", () => {
            if (toolGroupDesktopQuery.matches || toolGroup.open) return;
            setHintsPanelOpen(false);
            setDetailPanelOpen(false);
        });
        document.addEventListener("click", (event) => {
            if (toolGroupDesktopQuery.matches) return;
            if (toolGroup.open && !toolGroup.contains(event.target)) toolGroup.open = false;
        });
        toolGroup.addEventListener("keydown", (event) => {
            if (toolGroupDesktopQuery.matches) return;
            if (event.key === "Escape" && toolGroup.open) {
                toolGroup.open = false;
                toolGroup.querySelector("summary")?.focus();
            }
        });
    }

    // ------- 起動 -------

    // 戻り先が分かっているときは、ルームのトップではなく直前の画面へ戻せる
    if (returnUrl) {
        for (const id of ["invalidBackLink", "joinBackLink", "endedBackLink"]) {
            const link = $(id);
            if (link) { link.href = returnUrl; link.textContent = "← 戻る"; }
        }
    }

    if (!code || !VALID_CODE.test(code)) {
        showView("invalid");
        return;
    }
    $("joinCodeLabel").textContent = code;
    const session = readSession();
    if (session?.name) $("nameInput").value = session.name;
    showView("join");
})();
