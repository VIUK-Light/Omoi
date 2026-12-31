// Pages の切替用 HTML にビルド時だけ埋め込む。端末の時計や URL は判定に使わない。
async function startOmoi(releaseAt, show, isHome) {
    async function readTime(url, live) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        try {
            const response = await fetch(url, {
                method: live ? "GET" : "HEAD", cache: "no-store", credentials: "omit",
                referrerPolicy: "no-referrer", signal: controller.signal
            });
            if (!response.ok) throw new Error("HTTP " + response.status);
            if (!live) {
                const date = Date.parse(response.headers.get("Date"));
                if (!Number.isFinite(date)) throw new Error("Pages の配信日時がありません");
                return date;
            }
            const result = await response.json();
            if (result.releaseAt !== releaseAt || !Number.isSafeInteger(result.now)) {
                throw new Error("Live の切り替え設定が一致しません");
            }
            return result.now;
        } finally {
            clearTimeout(timer);
        }
    }

    async function serverTime() {
        try {
            return await readTime("https://omoi-live.omoi-live.workers.dev/api/release", true);
        } catch (error) {
            // 学校のネットワーク等で workers.dev への通信が許可されない場合にも本体は利用できる。
            console.warn("Omoi Live の時刻を取得できないため、配信元の時刻を確認します。", error);
            try {
                return await readTime("/robots.txt?time=" + Math.random(), false);
            } catch (pagesError) {
                console.warn("配信元の時刻を確認できないため、従来の画面を維持します。", pagesError);
                return null;
            }
        }
    }

    const now = await serverTime();
    const ready = now !== null && now >= releaseAt;
    const received = performance.now();
    show(ready);
    // 回答や授業中の入力を失わないよう、自動切替はホームだけ。
    if (ready || !isHome) return;
    let timer, target;
    let switched = false;
    let checking = false;
    function switchHome() {
        if (switched) return;
        const wait = target - performance.now();
        if (wait > 0) {
            timer = setTimeout(switchHome, Math.ceil(wait));
            return;
        }
        switched = true;
        clearTimeout(timer);
        // HTML は配信済み。年越し時の再リクエストやリロードを待たずに表示する。
        show(true);
    }
    function schedule(time, sampledAt) {
        clearTimeout(timer);
        if (time === null) {
            timer = setTimeout(check, 15000);
            return;
        }
        // サーバー応答後の経過時間だけを加える。端末の日時設定を変更しても早く公開しない。
        target = sampledAt + releaseAt - time;
        const remaining = target - performance.now();
        if (remaining <= 30000) switchHome();
        else timer = setTimeout(check, Math.min(3600000, remaining - 10000));
    }
    async function check() {
        if (checking || switched) return;
        checking = true;
        const time = await serverTime();
        checking = false;
        if (!switched) schedule(time, performance.now());
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    window.addEventListener("pageshow", event => { if (event.persisted) check(); });
    schedule(now, received);
}
