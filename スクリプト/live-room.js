// 対話モード(Omoi Live)のルーム作成ヘルパー。
// 選択画面・警告画面・確認画面から使い、選ばれた問いをルームに投入して
// ホストURLへ遷移する。入力内容はルーム終了時にサーバー側で削除される。
(function () {
    "use strict";

    // デプロイ済みの Omoi Live のURL。デプロイ時に差し替える。
    const DEFAULT_ORIGIN = "https://omoi-live.omoi-live.workers.dev";
    const OVERRIDE_KEY = "omoiLiveOrigin";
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
        } catch (error) {
            /* window が使えない環境では既定値を使う */
        }
        return DEFAULT_ORIGIN;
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
        const background = display && typeof display.background === "string" ? display.background : "star";
        const scrim = display && Number.isFinite(Number(display.scrim))
            ? Math.round(Number(display.scrim))
            : 55;
        return "&t=" + encodeURIComponent(theme) +
            "&b=" + encodeURIComponent(background) +
            "&s=" + String(scrim);
    }


    // Turnstile トークンを取得する（取得できなければ null を返し、呼び出し側で続行判断する）。
    // スクリプトの読み込みやウィジェット生成に失敗した場合は例外を投げず null を返す。
    let turnstileScriptPromise = null;
    function loadTurnstileScript() {
        if (turnstileScriptPromise) return turnstileScriptPromise;
        turnstileScriptPromise = new Promise((resolve) => {
            if (window.turnstile && typeof window.turnstile.render === "function") {
                resolve(true);
                return;
            }
            const existing = document.querySelector('script[data-turnstile="1"]');
            if (existing) {
                existing.addEventListener("load", () => resolve(true));
                existing.addEventListener("error", () => resolve(false));
                return;
            }
            const script = document.createElement("script");
            script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            script.async = true;
            script.defer = true;
            script.dataset.turnstile = "1";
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
            let widgetId = null;
            const timeout = setTimeout(() => resolve(null), 10000);
            try {
                widgetId = window.turnstile.render(container, {
                    sitekey: TURNSTILE_SITEKEY,
                    size: "normal",
                    callback: (token) => {
                        clearTimeout(timeout);
                        resolve(token || null);
                    },
                    "error-callback": () => {
                        clearTimeout(timeout);
                        resolve(null);
                    },
                    "expired-callback": () => {
                        clearTimeout(timeout);
                        resolve(null);
                    }
                });

            } catch (error) {
                clearTimeout(timeout);
                resolve(null);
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

    // カード配列([{question, scenario}])をシャッフルしてルームに投入し、ホストURLを返す。
    // 問いは切り詰めず、選ばれた全問をルームに渡す
    async function createRoom(cards) {
        if (!Array.isArray(cards) || cards.length === 0) {
            throw new Error("問いが選ばれていません。");
        }
        const turnstileToken = await getTurnstileToken();
        const response = await fetch(origin() + "/api/rooms", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ questions: shuffleCards(cards.slice()), turnstileToken, clientId: clientId() })
        });
        if (!response.ok) {
            throw new Error("ルームを作成できませんでした (" + response.status + ")");
        }
        const data = await response.json();
        if (typeof data.code !== "string" || typeof data.joinUrl !== "string") {
            throw new Error("ルーム情報が不正です。");
        }
        // 作成者も参加者と同じURL（/r/<code>）に入る。全員が平等で、QRはそのURLを指す。
        // joinUrl にはクエリがないので、表示設定は ? で始めて付ける
        const query = liveDisplayParams().replace(/^&/, "?");
        return { code: data.code, hostUrl: origin() + data.joinUrl + query };
    }

    // 問い1件をルーム用のカードにする。助け舟(会話のヒント/問いの背景/用語)も一緒に載せる。
    // 背景は本流のデータでは {text} の形で入っているので文字列に剥がす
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
            detail: detailText,
            terms: Array.isArray(question.terms)
                ? question.terms
                    .filter(term => term && typeof term.term === "string" && term.term.trim())
                    .map(term => ({ term: String(term.term).trim(), definition: String(term.definition ?? "").trim() }))
                : []
        };
    }

    // level の問いデータからカードを作る
    async function cardsForLevel(level) {
        const response = await fetch("../../データ/質問/level" + level + ".json", { cache: "no-store" });
        if (!response.ok) throw new Error("問いデータを読み込めませんでした。");
        const data = await response.json();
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
            const data = await response.json();
            for (const question of data) byId.set(question.id, question);
        }
        return byId;
    }

    // 選ばれた問いid(順番どおり)からカードを作る。実データを読むので助け舟ご渡る
    async function cardsForIds(questionIds) {
        const byId = await loadQuestionIndex();
        return questionIds
            .map(id => byId.get(id))
            .filter(Boolean)
            .map(toCard);
    }

    // ピックアップ30問からカードを作る
    async function cardsForPickup() {
        const pickupResponse = await fetch("../../データ/ピックアップ/questions.json", { cache: "no-store" });
        if (!pickupResponse.ok) throw new Error("ピックアップ質問を読み込めませんでした。");
        const pickup = await pickupResponse.json();
        const ids = new Set();
        for (const levelIds of Object.values(pickup.levels ?? {})) {
            for (const id of levelIds ?? []) ids.add(id);
        }
        const cards = [];
        for (const level of ["2", "3", "4"]) {
            const response = await fetch("../../データ/質問/level" + level + ".json", { cache: "no-store" });
            if (!response.ok) throw new Error("問いデータを読み込めませんでした。");
            const data = await response.json();
            for (const question of data) {
                if (ids.has(question.id)) {
                    cards.push(toCard(question));
                }
            }
        }
        if (cards.length === 0) throw new Error("ピックアップ質問が見つかりませんでした。");
        return cards;
    }

    // 対話モードを開始する共通フロー。cards は配列でも Promise<{question,scenario}[]> でもよい。
    // ボタン（またはリンク）の二重押下防止とエラー表示を担う。
    async function startLiveMode(button, cards, busyLabel) {
        if (!button) throw new Error("start button is missing");
        if (button.dataset && button.dataset.liveBusy === "1") return;
        const originalLabel = button.textContent;
        button.disabled = true;
        if (button.dataset) button.dataset.liveBusy = "1";
        button.textContent = busyLabel ?? "ルームを作っています…";
        try {
            const created = await createRoom(await cards);
            // 元のページ（モード選択・警告画面など）への戻り先を部屋に渡す。
            // 部屋は別オリジンなので、ここから明示的に渡す
            window.location.href = created.hostUrl + "&r=" + encodeURIComponent(window.location.href);
        } catch (error) {
            console.warn("Omoi: 対話モードのルーム作成に失敗しました。", error);
            button.disabled = false;
            if (button.dataset) button.dataset.liveBusy = "0";
            button.textContent = originalLabel;
            alert("対話モードを開始できませんでした。ネットワークを確認して、もう一度お試しください。");
        }
    }

    // ページ読み込み時に Turnstile スクリプトを先読みしておく（クリック時の待ち時間を減らす）
    if (TURNSTILE_SITEKEY) loadTurnstileScript();

    window.OmoiLive = { origin, createRoom, cardsForLevel, cardsForPickup, cardsForIds, startLiveMode };
})();
