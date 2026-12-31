// 授業セットの本文は R2、管理キーとダッシュボード用の見出しは作成元のブラウザだけに置く。
(() => {
    const prefix = "omoi-managed-lesson:";
    const validId = id => typeof id === "string" && /^(?:p-\d{13}-|k-)?[A-Za-z0-9_-]{22}$/.test(id);
    const childId = /^c-[A-Za-z0-9_-]{22}$/;
    const el = id => document.getElementById(id);

    const kids = !!el("kidsLessons");

    function link(id) {
        const url = new URL(kids ? "../../school/kids/" : "../../school/", location.href);
        url.searchParams.set("s", id);
        return url.href;
    }

    function management(id) {
        try {
            const saved = JSON.parse(localStorage.getItem(prefix + id));
            if (typeof saved?.name === "string" && /^[A-Za-z0-9_-]{43}$/.test(saved.ownerKey)) return saved;
        } catch { /* 閲覧にはストレージ不要 */ }
        return null;
    }

    function renderDashboard() {
        const dashboard = el(kids ? "kidsLessons" : "managedLessons");
        const list = dashboard.querySelector("ul");
        list.replaceChildren();
        try {
            const versions = [];
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(prefix)) continue;
                const id = key.slice(prefix.length);
                if (!validId(id)) continue;
                const saved = management(id);
                if (saved && (saved.edition === "kids") === kids && saved.expiresAt > Date.now()) versions.push({ id, saved });
            }
            versions.sort((a, b) => b.saved.expiresAt - a.saved.expiresAt);
            for (const { id, saved } of versions) {
                const item = document.createElement("li");
                const anchor = document.createElement("a");
                anchor.href = link(id);
                const title = document.createElement("strong");
                title.textContent = saved.name;
                const meta = document.createElement("small");
                const created = saved.createdAt ? new Date(saved.createdAt).toLocaleString("ja-JP") + "作成・" : "";
                meta.textContent = "リンク限定・" + saved.count + (kids ? "枚・" : "問・") +
                    created + new Date(saved.expiresAt).toLocaleDateString("ja-JP") + "まで";
                anchor.append(title, meta);
                item.append(anchor);
                list.append(item);
            }
        } catch { /* 保存が無効でも既存の授業を利用できる */ }
        dashboard.hidden = list.childElementCount === 0;
    }

    if (el("managedLessons")) {
        renderDashboard();
        window.addEventListener("storage", renderDashboard);
        window.addEventListener("pageshow", renderDashboard);
        return;
    }

    const panel = el("cloudLesson");
    const form = el("cloudForm");
    const input = el("cloudName");
    const status = el("cloudStatus");
    const create = el("cloudCreate");
    const jump = el("jumpToLesson");
    const remove = el("cloudDelete");
    let current = null;
    let busy = false;

    async function request(method, id, data) {
        const headers = {};
        let body;
        if (method !== "GET") {
            if (id) {
                const saved = management(id);
                if (!saved) throw new Error("管理キーが見つかりません。作成したブラウザで開いてください。");
                headers.Authorization = "Bearer " + saved.ownerKey;
            }
            headers["Content-Type"] = "application/json";
            body = JSON.stringify({ ...data, turnstileToken: await window.OmoiLive.joinToken(), clientId: window.OmoiLive.clientId() });
        }
        const path = "/api/lessons" + (id ? "/" + id : "");
        let response;
        try {
            response = await fetch(window.OmoiLive.origin() + path, {
                method, headers, body, cache: "no-store", redirect: "error",
                credentials: "omit", signal: AbortSignal.timeout(20000)
            });
        } catch {
            throw new Error("共有サービスに接続できません。通信環境を確認してください。");
        }
        if (!response.ok) {
            const messages = {
                400: "セット名と問いを確認してください。",
                403: "管理キーまたは認証を確認できませんでした。",
                404: "この共有セットは削除されたか、有効期限が切れています。",
                409: "保存状態を確認できません。リンクを開き直してください。",
                413: "共有できる容量を超えました。セットを分けてください。",
                429: "操作が集中しています。しばらく待ってからお試しください。"
            };
            const error = new Error(messages[response.status] || "現在、授業セットを共有できません。時間をおいてお試しください。");
            error.status = response.status;
            throw error;
        }
        const result = await response.json();
        if (method === "DELETE" && result.deleted === true) return result;
        if (method === "GET" && childId.test(id)) return result;
        if (!validId(result.id) || (kids && !childId.test(result.playId)) || (id && result.id !== id) || !/^[A-Za-z0-9_-]{22}$/.test(result.revision) ||
            typeof result.name !== "string" || typeof result.heavy !== "boolean" || !Number.isFinite(result.expiresAt) ||
            !Array.isArray(result.ids) || !result.ids.length || !result.ids.every(q => typeof q === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(q))) {
            throw new Error("共有セットの内容を確認できませんでした。");
        }
        if ((result.edition === "kids") !== kids) throw new Error("この授業は別の教材用です。元の共有URLを開いてください。");
        result.edits = window.OmoiLessonCards.normalize(result.edits ?? []);
        return result;
    }

    function showContact(id) {
        const help = el("lessonHelp");
        help.hidden = !id;
        if (!id) return;
        // 閲覧用の短いリンクだけをメールの下書きに入れる。管理キーや編集中の内容は渡さない。
        const subject = "Omoi School 授業セットの削除依頼・お問い合わせ";
        const body = "対象の共有リンク\r\n" + link(id) + "\r\n\r\nご希望の対応と理由（管理キーや生徒の個人情報は記載しないでください）\r\n";
        const mail = help.querySelector("a");
        mail.href = mail.href.split("?")[0] + "?subject=" + encodeURIComponent(subject) +
            "&body=" + encodeURIComponent(body);
    }

    async function loadCards(id) {
        if (!childId.test(id)) throw new Error("カードのURLが正しくありません。");
        return request("GET", id);
    }

    async function load(id) {
        if (!validId(id)) throw new Error("共有リンクが正しくありません。先生にリンクを確認してください。");
        showContact(id);
        try {
            current = await request("GET", id);
            return current;
        } catch (error) {
            if (error.status === 404) {
                try { localStorage.removeItem(prefix + id); } catch {}
            }
            throw error;
        }
    }

    function showLesson(visible, originalView) {
        const result = el("cloudResult");
        result.hidden = !visible;
        showContact(visible ? current.id : null);
        remove.hidden = !visible || !management(current.id);
        if (!visible) {
            el("cloudLink").value = "";
            el("cloudQR").replaceChildren();
            el("cloudInfo").textContent = "";
            return;
        }
        const href = link(current.id);
        el("cloudLink").value = href;
        el("cloudInfo").textContent = (originalView ? "除外前の授業の共有URL・" : "先生用の共有URL・") +
            new Date(current.expiresAt).toLocaleDateString("ja-JP") + "まで有効";
        if (window.qrcode) {
            const qr = window.qrcode(0, "M");
            qr.addData(href);
            qr.make();
            el("cloudQR").innerHTML = qr.createSvgTag({ scalable: true, title: "先生用の共有リンク" });
        }
    }

    function matches({ ids, heavy, edits = [] }) {
        return current && current.heavy === heavy && JSON.stringify(current.edits) === JSON.stringify(edits) && current.ids.length === ids.length &&
            ids.every((id, i) => current.ids[i] === id);
    }

    function addParams(url, previewDeck) {
        // 編集中の下書きと共有済みの版を URL でも区別する。
        if (!matches(previewDeck)) return;
        url.searchParams.set("lesson", current.id);
        url.searchParams.delete("ids");
        url.searchParams.delete("draft");
        url.hash = "";
    }

    function init(getDeck, { lock, onReady, onChange }) {
        if (kids) {
            renderDashboard();
            window.addEventListener("storage", renderDashboard);
        }
        panel.hidden = false;
        if (current) input.value = current.name;
        // 安全設定で問いが除かれた場合も、元の版の削除と、残った問いの保存を可能にする。
        const initial = getDeck();
        const filtered = current && !matches(initial) ? { source: current, deck: JSON.stringify(initial) } : null;
        function refresh() {
            const deck = getDeck();
            const sameName = current && input.value.trim() === current.name;
            const complete = sameName && matches(deck);
            const originalView = sameName && filtered && current === filtered.source && JSON.stringify(deck) === filtered.deck;
            form.hidden = !!complete;
            create.disabled = busy || !!complete || !deck.ids.length;
            remove.disabled = input.disabled = busy;
            el("cloudHeading").textContent = complete ? "授業の準備ができました" : "準備の仕上げ";
            jump.textContent = complete ? "共有URLを確認" : "準備の仕上げへ";
            el("linkScope").textContent = (current
                ? "完了すると新しい共有URLを発行します。元のURLには元の授業が残ります。"
                : "完了すると、先生用の共有URLを発行します。") + "URLを知る人は365日間、何度でも授業を開けます。";
            showLesson(complete || originalView, originalView);
            status.textContent = "";
            onReady?.(complete ? current : null);
        }
        async function submit(method) {
            const writing = method === "POST";
            if (busy || (writing ? create.disabled : remove.hidden)) return;
            const deck = getDeck();
            const name = input.value.trim() || "授業（" + deck.ids.length + (kids ? "枚）" : "問）");
            if (method === "DELETE" && !confirm("「" + current.name + "」を削除しますか？ 共有リンクと QR コードが使えなくなります。")) return;
            busy = true;
            refresh();
            lock(true);
            status.textContent = "通信中…";
            let message;
            try {
                if (writing) {
                    try {
                        localStorage.setItem(prefix + "check", "1");
                        localStorage.removeItem(prefix + "check");
                    } catch { throw new Error("管理キーを保存できません。ブラウザの保存設定を確認してください。"); }
                }
                const result = writing
                    ? await request("POST", null, { name, ...deck })
                    : await request("DELETE", current.id, { revision: current.revision });
                if (!writing) {
                    const oldId = current.id;
                    current = null;
                    message = "共有セットを削除しました。";
                    try { localStorage.removeItem(prefix + oldId); } catch { /* 共有はすでに解除済み */ }
                } else {
                    const ownerKey = result.ownerKey;
                    delete result.ownerKey;
                    current = result;
                    input.value = result.name;
                    message = "先生用の共有URLを発行しました。";
                    try {
                        localStorage.setItem(prefix + result.id, JSON.stringify({ ownerKey, name, edition: result.edition, count: deck.ids.length, createdAt: result.updatedAt, expiresAt: result.expiresAt }));
                    } catch {
                        message = "共有しましたが、管理情報を保存できませんでした。このブラウザで削除できない場合があります。";
                    }
                }
                if (kids) renderDashboard();
                onChange?.();
            } catch (error) {
                message = error.message;
            } finally {
                busy = false;
                lock(false);
                refresh();
                status.textContent = message;
                if (writing && form.hidden) {
                    el("copyLesson").focus({ preventScroll: true });
                    panel.scrollIntoView({ block: "start" });
                }
            }
        }
        jump.addEventListener("click", () => {
            panel.focus({ preventScroll: true });
            panel.scrollIntoView({ block: "start" });
        });
        create.addEventListener("click", () => submit("POST"));
        remove.addEventListener("click", () => submit("DELETE"));
        input.addEventListener("input", refresh);
        el("copyLesson").addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(el("cloudLink").value);
                status.textContent = matches(getDeck()) && input.value.trim() === current?.name
                    ? "先生用のリンクをコピーしました。"
                    : "元の共有リンクをコピーしました。未保存の変更は含まれません。";
            } catch {
                el("cloudLink").select();
                status.textContent = "選択したリンクをコピーしてください。";
            }
        });
        refresh();
        return refresh;
    }

    window.OmoiSharedLessons = { load, loadCards, init, addParams };
})();
