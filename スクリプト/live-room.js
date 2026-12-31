// 対話モード(Omoi Live)のルーム作成ヘルパー。
// 選択画面・警告画面・確認画面から使い、選ばれた問いをルームに投入して
// ホストURLへ遷移する。入力内容はルーム終了時にサーバー側で削除される。
(function () {
    "use strict";

    // デプロイ済みの Omoi Live のURL。デプロイ時に差し替える。
    const DEFAULT_ORIGIN = "https://omoi-live.omoi-live.workers.dev";
    const OVERRIDE_KEY = "omoiLiveOrigin";
    const LOCAL_HOSTNAME = /^(?:localhost|127\.0\.0\.1|(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})$/;
    const localPage = LOCAL_HOSTNAME.test(window.location.hostname);
    // Cloudflare Turnstile のサイトキー（公開してよい値）。localhost/127.0.0.1 でも有効。
    const TURNSTILE_SITEKEY = (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
        ? "1x00000000000000000000AA"
        : "0x4AAAAAAGYNuXaYJxTAytMQ";

    function origin() {
        try {
            const override = window.localStorage.getItem(OVERRIDE_KEY);
            if (typeof override === "string" && /^https?:\/\//.test(override)) {
                return override.replace(/\/+$/, "");
            }
        } catch (error) {
            /* localStorage が使えない環境では既定値を使う */
        }
        // ローカル開発時は Live Server(5501等)と wrangler dev(8787) を
        // 併用することが多いので、localhost/127.0.0.1 から開いた場合は
        // 既定でローカルのルームサーバーを向くようにする。
        try {
            const host = window.location.hostname;
            if (host === "localhost" || host === "127.0.0.1") {
                return "http://127.0.0.1:8787";
            }
            // LAN内の別端末（スマホ等）から開いた場合も、同じホストの
            // ローカル Worker を使う（開発・実験用）
            if (LOCAL_HOSTNAME.test(host)) {
                return "http://" + host + ":8787";
            }
        } catch (error) {
            /* window が使えない環境では既定値を使う */
        }
        return DEFAULT_ORIGIN;
    }

    async function localWorkerTestMode(roomOrigin) {
        if (!localPage || !LOCAL_HOSTNAME.test(new URL(roomOrigin).hostname)) return false;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        let health;
        try {
            const response = await fetch(roomOrigin + "/api/health", { cache: "no-store", signal: controller.signal });
            if (response.status === 404) return false;
            // テストモードではヘルスチェックが HTTP 503 を返す。判定には本文の設定値を使う。
            health = await response.json();
        } catch (error) {
            throw new Error("ローカルのOmoi Liveに接続できません。Omoiのフォルダで npm run dev:live を起動してください。");
        } finally {
            clearTimeout(timeout);
        }
        if (health?.testMode === true) return true;
        if (health?.turnstileConfigured === false) {
            throw new Error("ローカルの入室確認が未設定です。omoi-live/.dev.vars の開発用設定を確認してください。");
        }
        return false;
    }

    // 通常モードと同じ並び方。ルームごとに問いの順番をシャッフルする
    function shuffleCards(cards) {
        for (let i = cards.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [cards[i], cards[j]] = [cards[j], cards[i]];
        }
        return cards;
    }

    // ホストが選んでいる表示設定(v3のテーマ/背景/濃さ)を部屋のURLに載せて伝える。
    // 部屋は別オリジンなので localStorage は直接読めず、URL経由で渡す。
    // theme.js と同じ保存キー(omoi-display)を読み、既定値も theme.js に合わせる。
    function liveDisplayParams() {
        let display = null;
        try {
            display = JSON.parse(window.localStorage.getItem("omoi-display") || "null");
        } catch (error) {
            display = null;
        }
        const theme = display && typeof display.theme === "string" ? display.theme : "auto";
        const background = display && typeof display.background === "string" ? display.background : "none";
        const scrim = display && Number.isFinite(Number(display.scrim))
            ? Math.round(Number(display.scrim))
            : 55;
        return { t: theme, b: background, s: String(scrim) };
    }


    let turnstileScriptPromise = null;
    function loadTurnstileScript() {
        const failed = document.querySelector('script[data-turnstile="1"][data-turnstile-state="error"]');
        if (failed) {
            failed.remove();
            turnstileScriptPromise = null;
        }
        if (turnstileScriptPromise) return turnstileScriptPromise;
        turnstileScriptPromise = new Promise((resolve) => {
            if (window.turnstile && typeof window.turnstile.render === "function") {
                resolve(true);
                return;
            }
            const existing = document.querySelector('script[data-turnstile="1"]');
            if (existing) {
                // すでに読み込みが終わっている（失敗した）場合はイベントが来ないので、
                // 状態を見てすぐ解決する。報告ダイアログなど後から待つ側が固まらないようにする。
                if (existing.dataset.turnstileState === "error") { resolve(false); return; }
                if (existing.dataset.turnstileState === "loaded" || window.turnstile) { resolve(true); return; }
                existing.addEventListener("load", () => resolve(true));
                existing.addEventListener("error", () => resolve(false));
                return;
            }
            const script = document.createElement("script");
            script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            script.async = true;
            script.defer = true;
            script.dataset.turnstile = "1";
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
        } catch (error) { /* ignore */ }
    }

    function settleTurnstile(value) {
        hideTurnstile();
        const resolve = turnstileResolve;
        turnstileResolve = null;
        if (resolve) resolve(value);
    }

    let verifying = false;
    async function getTurnstileToken() {
        if (verifying) throw new Error("入室確認中です。しばらくお待ちください。");
        verifying = true;
        try {
            // 再試行するのは認証だけ。ルーム作成の POST は重複させない。
            for (let attempt = 0; attempt < 2; attempt++) {
                const token = await requestTurnstileToken();
                if (typeof token === "string" && token.trim()) return token;
            }
            throw new Error("入室確認が完了しませんでした。通信環境を確認して、もう一度お試しください。");
        } finally {
            verifying = false;
        }
    }

    async function requestTurnstileToken() {
        if (!TURNSTILE_SITEKEY) return null;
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
        try {
            turnstileContainer.style.display = "block";
        } catch (error) { /* ignore */ }
        return new Promise((resolve) => {
            turnstileResolve = resolve;
            turnstileTimer = setTimeout(() => settleTurnstile(null), 30000);
            try {
                if (turnstileWidgetId == null) {
                    turnstileWidgetId = window.turnstile.render(turnstileContainer, {
                        sitekey: TURNSTILE_SITEKEY,
                        size: "normal",
                        retry: "never",
                        "timeout-callback": () => settleTurnstile(null),
                        callback: (token) => settleTurnstile(token || null),
                        "error-callback": (code) => {
                            console.warn("Omoi: Turnstile 認証エラー", code);
                            settleTurnstile(null);
                            return true;
                        },
                        "expired-callback": () => settleTurnstile(null)
                    });
                } else {
                    window.turnstile.reset(turnstileWidgetId);
                }
            } catch (error) {
                console.warn("Omoi: Turnstile の起動に失敗しました。", error);
                settleTurnstile(null);
            }
        });
    }

    // ルーム作成のレート制限は端末ごとに掛ける。共有IP（学校など）でも誤制限しないためのID。
    function clientId() {
        const key = "omoiLiveClientId";
        try {
            const existing = window.localStorage.getItem(key);
            if (typeof existing === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
            const value = crypto.randomUUID().replace(/-/g, "");
            window.localStorage.setItem(key, value);
            return value;
        } catch (error) {
            return null;
        }
    }

    async function joinToken() {
        return await localWorkerTestMode(origin()) ? null : getTurnstileToken();
    }

    // Kids は選択順にカード番号だけを送り、同じ画面で授業を続ける。
    // 問いは切り詰めず、選ばれた全問をルームに渡す
    async function createRoom(cards, options) {
        if (!Array.isArray(cards) || cards.length === 0) {
            throw new Error("問いが選ばれていません。");
        }
        const roomOrigin = origin();
        const turnstileToken = await joinToken();
        const classroom = options?.mode === "classroom";
        const kids = options?.mode === "kids";
        const body = { turnstileToken, clientId: clientId() };
        if (kids) Object.assign(body, { mode: "kids", cards, groupCount: options.groupCount, edits: options.edits });
        else body.questions = options?.shuffle === false ? cards.slice() : shuffleCards(cards.slice());
        if (classroom) {
            body.mode = "classroom";
            if (options.password) body.password = options.password;
            if (options.rosterNumberRequired === true) body.rosterNumberRequired = true;
        }
        const response = await fetch(roomOrigin + "/api/rooms", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        if (!response.ok) {
            let detail = "";
            try { detail = await response.text(); } catch (error) { detail = ""; }
            throw new Error("ルームを作成できませんでした (" + response.status + ")" + (detail ? ": " + detail.slice(0, 200) : ""));
        }
        const data = await response.json();
        if (kids) {
            if (data?.mode !== "kids" || !/^[A-Z0-9]{6}$/.test(data.code) || !data.hostKey) {
                throw new Error("Omoi Live が Kids に対応していません。");
            }
            return { code: data.code, hostKey: data.hostKey };
        }
        if (body.password && data?.passwordRequired !== true) {
            throw new Error("接続先はパスワード付きのOmoi Live schoolに対応していません。");
        }
        if (body.rosterNumberRequired && data?.rosterNumberRequired !== true) {
            throw new Error("接続先は名簿番号を使うOmoi Live schoolに対応していません。");
        }
        const path = classroom ? data?.hostUrl : data?.joinUrl;
        if (typeof data?.code !== "string" || typeof path !== "string") {
            throw new Error("ルーム情報が不正です。");
        }
        // 通常ルームでは作成者も参加者URLへ、授業ルームでは教師用URLへ入る。
        const roomUrl = new URL(path, roomOrigin);
        if (roomUrl.origin !== new URL(roomOrigin).origin ||
            (classroom && (data.mode !== "classroom" || roomUrl.pathname !== `/host/${data.code}` || roomUrl.searchParams.has("k") ||
                !new URLSearchParams(roomUrl.hash.slice(1)).get("k")))) {
            throw new Error("ルーム情報が不正です。");
        }
        for (const [key, value] of Object.entries(liveDisplayParams())) {
            roomUrl.searchParams.set(key, value);
        }
        return { code: data.code, hostUrl: roomUrl.href };
    }

    // 要点は text / bullets の配列。Live でも通常画面と同じ情報を渡す
    function normalizeSummary(summary) {
        if (!Array.isArray(summary)) return [];
        return summary.map(block => {
            if (!block || typeof block !== "object") return null;
            if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
                return { type: "text", text: block.text.trim() };
            }
            if (block.type === "bullets" && Array.isArray(block.items)) {
                const items = block.items
                    .filter(item => item && typeof item.text === "string" && item.text.trim())
                    .map(item => ({
                        label: typeof item.label === "string" ? item.label.trim() : "",
                        text: item.text.trim()
                    }));
                return items.length > 0 ? { type: "bullets", items } : null;
            }
            return null;
        }).filter(Boolean);
    }

    function normalizeSources(detail) {
        if (!detail || typeof detail !== "object" || !Array.isArray(detail.sources)) return [];
        return detail.sources
            .filter(source => source && typeof source.title === "string" && source.title.trim() &&
                typeof source.url === "string" && source.url.trim())
            .map(source => ({ title: source.title.trim(), url: source.url.trim() }));
    }

    // 問い1件をルーム用のカードにする。助け舟(要点/会話のヒント/問いの背景/用語/出典)も一緒に載せる。
    // 背景は本流のデータでは {text, sources} の形で入っているので文字列に剥がす
    function toCard(question) {
        const detail = question.detail;
        const detailText = typeof detail === "string"
            ? detail
            : detail && typeof detail === "object" && typeof detail.text === "string"
                ? detail.text
                : "";
        return {
            question: String(question.question ?? ""),
            scenario: String(question.scenario ?? ""),
            hints: Array.isArray(question.hints)
                ? question.hints.filter(hint => typeof hint === "string" && hint.trim())
                : [],
            summary: normalizeSummary(question.summary),
            detail: detailText,
            sources: normalizeSources(detail),
            terms: Array.isArray(question.terms)
                ? question.terms
                    .filter(term => term && typeof term.term === "string" && term.term.trim())
                    .map(term => ({ term: String(term.term).trim(), definition: String(term.definition ?? "").trim() }))
                : []
        };
    }

    // level の問いデータからカードを作る
    async function loadPublishedLevel(response, level) {
        const rows = await response.json();
        return window.OmoiPublished ? (await window.OmoiPublished.level(rows, level)).questions : rows;
    }

    async function cardsForLevel(level) {
        const response = await fetch("../../データ/質問/level" + level + ".json", { cache: "no-store" });
        if (!response.ok) throw new Error("問いデータを読み込めませんでした。");
        const data = await loadPublishedLevel(response, level);
        if (!Array.isArray(data)) throw new Error("問いデータが不正です。");
        return data.map(toCard);
    }

    // 3レベルの問いデータを読み、id で引けるようにする。
    // 選択画面の索引には背景(detail)が無いので、実データを読み直してから使う
    async function loadQuestionIndex() {
        const byId = new Map();
        for (const level of ["2", "3", "4"]) {
            const response = await fetch("../../データ/質問/level" + level + ".json", { cache: "no-store" });
            if (!response.ok) throw new Error("問いデータを読み込めませんでした。");
            const data = await loadPublishedLevel(response, level);
            for (const question of data) byId.set(question.id, question);
        }
        return byId;
    }

    // 選ばれた問いid(順番どおり)からカードを作る。実データを読むので助け舟ご渡る
    async function cardsForIds(questionIds, { avoidHeavy = false, edits = [] } = {}) {
        if (avoidHeavy) {
            if (!window.OmoiPublished?.refresh) throw new Error("質問の最新の分類を確認できませんでした。");
            await window.OmoiPublished.refresh();
        }
        let byId = await loadQuestionIndex();
        if (edits.length) {
            const cards = window.OmoiLessonCards.apply([...byId.values()], edits);
            byId = new Map(cards.map(q => [q.id, q]));
        }
        const selected = questionIds.map(id => byId.get(id)).filter(Boolean);
        // 実データを読み直すため、確認画面を開いた後の分類変更もここで止める。
        if (avoidHeavy && selected.some(question => question.sensitivity === 4)) {
            throw new Error("重い内容に分類された問いが含まれています。セットを再読み込みして確認してください。");
        }
        return selected.map(toCard);
    }

    // ピックアップ30問からカードを作る。低→中→高の並びを保つ
    async function cardsForPickup() {
        const pickupResponse = await fetch("../../データ/ピックアップ/questions.json", { cache: "no-store" });
        if (!pickupResponse.ok) throw new Error("ピックアップ質問を読み込めませんでした。");
        const pickup = await pickupResponse.json();
        const byId = new Map();
        for (const level of ["2", "3", "4"]) {
            const response = await fetch("../../データ/質問/level" + level + ".json", { cache: "no-store" });
            if (!response.ok) throw new Error("問いデータを読み込めませんでした。");
            const data = await loadPublishedLevel(response, level);
            for (const question of data) byId.set(question.id, question);
        }
        const cards = [];
        for (const level of ["2", "3", "4"]) {
            for (const id of pickup.levels?.[level] ?? []) {
                const question = byId.get(id);
                if (question) cards.push(toCard(question));
            }
        }
        if (cards.length === 0) throw new Error("ピックアップ質問が見つかりませんでした。");
        return cards;
    }

    // 対話モードを開始する共通フロー。cards は配列でも Promise<{question,scenario}[]> でもよい。
    // ボタン（またはリンク）の二重押下防止とエラー表示を担う。
    async function startLiveMode(button, cards, busyLabel, options) {
        if (!button) throw new Error("start button is missing");
        if (button.dataset && button.dataset.liveBusy === "1") return;
        const originalLabel = button.textContent;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        button.setAttribute("aria-disabled", "true");
        if (button.dataset) button.dataset.liveBusy = "1";
        button.textContent = busyLabel ?? "ルームを作っています…";
        try {
            const created = await createRoom(await cards, options);
            // 元のページ（モード選択・警告画面など）への戻り先を部屋に渡す。
            // 部屋は別オリジンなので、ここから明示的に渡す
            const roomUrl = new URL(created.hostUrl);
            roomUrl.searchParams.set("r", options?.returnUrl ?? window.location.href);
            window.location.href = roomUrl.href;
        } catch (error) {
            console.warn("Omoi: 対話モードのルーム作成に失敗しました。", error);
            button.disabled = false;
            button.removeAttribute("aria-busy");
            button.removeAttribute("aria-disabled");
            if (button.dataset) button.dataset.liveBusy = "0";
            button.textContent = originalLabel;
            const modeLabel = options?.mode === "classroom" ? "Omoi Live school" : "対話モード";
            alert(`${modeLabel}を開始できませんでした。\n` + (error && error.message ? error.message : "ネットワークを確認して、もう一度お試しください。"));
        }
    }

    // ページ読み込み時に Turnstile スクリプトを先読みしておく（クリック時の待ち時間を減らす）
    if (TURNSTILE_SITEKEY && !localPage && !document.currentScript?.hasAttribute("data-lazy")) loadTurnstileScript();

    window.OmoiLive = { origin, clientId, joinToken, createRoom, cardsForLevel, cardsForPickup, cardsForIds, startLiveMode };
})();
