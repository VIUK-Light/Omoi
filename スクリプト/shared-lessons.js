// 授業セットの本文は R2、管理キーとダッシュボード用の見出しは作成元のブラウザだけに置く。
(() => {
    const prefix = "omoi-managed-lesson:";
    const validId = id => typeof id === "string" && /^(?:p-\d{13}-)?[A-Za-z0-9_-]{22}$/.test(id);
    const el = id => document.getElementById(id);

    function link(id) {
        const url = new URL("../../school/", location.href);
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
        const list = el("managedLessons").querySelector("ul");
        list.replaceChildren();
        try {
            const versions = [];
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(prefix)) continue;
                const id = key.slice(prefix.length);
                if (!validId(id)) continue;
                const saved = management(id);
                if (saved && saved.expiresAt > Date.now()) versions.push({ id, saved });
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
                meta.textContent = (saved.published ? "公開・" : "リンク限定・") + saved.count + "問・" +
                    created + new Date(saved.expiresAt).toLocaleDateString("ja-JP") + "まで";
                anchor.append(title, meta);
                item.append(anchor);
                list.append(item);
            }
        } catch { /* 保存が無効でも既存の授業を利用できる */ }
        el("managedLessons").hidden = list.childElementCount === 0;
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
    const publish = el("cloudPublish");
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
        if (!validId(result.id) || (id && result.id !== id) || !/^[A-Za-z0-9_-]{22}$/.test(result.revision) ||
            typeof result.name !== "string" || typeof result.heavy !== "boolean" || !Number.isFinite(result.expiresAt) ||
            !Array.isArray(result.ids) || !result.ids.length || !result.ids.every(q => typeof q === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(q))) {
            throw new Error("共有セットの内容を確認できませんでした。");
        }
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

    function showLesson() {
        showContact(current?.id);
        const owner = current && management(current.id);
        const scope = current?.published ? "公開中" : "リンク限定";
        panel.querySelector("summary").textContent = current ? scope + "「" + current.name + "」の共有・管理" : "先生と共有する";
        el("cloudNotice").textContent = current
            ? "新しい版を作成します。元のリンクと公開範囲は変わりません。個人情報は入れないでください。"
            : "名前と問いに個人情報を入れないでください。";
        el("cloudResult").hidden = !current;
        remove.hidden = !owner;
        create.textContent = current ? "新しい共有リンクを作成" : "共有リンクを作成";
        if (!current) return;
        input.value = current.name;
        const href = link(current.id);
        el("cloudLink").value = href;
        el("cloudInfo").textContent = (current.published ? "公開ライブラリ掲載中" : "リンク限定") + "・" +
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

    function init(getDeck, onChange) {
        panel.hidden = false;
        showLesson();
        // 公開停止や安全設定で一部が除かれても、開いた版の管理操作は残す。
        const initial = getDeck();
        const filtered = current && !matches(initial) ? { source: current, deck: JSON.stringify(initial) } : null;
        function refresh() {
            const deck = getDeck();
            const dirty = current && (input.value.trim() !== current.name || !matches(deck));
            create.disabled = publish.disabled = busy || !deck.ids.length;
            remove.disabled = busy;
            input.disabled = busy;
            el("addQuestion").disabled = busy;
            const originalView = filtered && current === filtered.source && input.value.trim() === current.name &&
                JSON.stringify(deck) === filtered.deck;
            el("cloudResult").hidden = !current || (dirty && !originalView);
            status.textContent = dirty ? "元のリンクは変更されません。編集した内容には新しいリンクを作成してください。" : "";
        }
        async function submit(method, publicly = false) {
            if (busy) return;
            const name = input.value.trim();
            const writing = method === "POST";
            const deck = getDeck();
            if (writing && (!name || !deck.ids.length)) {
                status.textContent = "セット名と問いを確認してください。";
                return;
            }
            if (publicly && !confirm("「" + name + "」を公開ライブラリに掲載しますか？\nセット名、場面、問いの本文を誰でもすぐに閲覧・複製できます。個人情報や掲載できない内容がないか確認してください。")) return;
            if (method === "DELETE" && !confirm("「" + current.name + "」を削除しますか？ 共有リンクと QR コードが使えなくなります。")) return;
            busy = true;
            refresh();
            el("previewList").inert = true;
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
                    ? await request("POST", null, { name, ...deck, ...(publicly ? { publish: true } : {}) })
                    : await request("DELETE", current.id, { revision: current.revision });
                if (!writing) {
                    const oldId = current.id;
                    current = null;
                    el("cloudLink").value = "";
                    el("cloudQR").replaceChildren();
                    message = "共有セットを削除しました。";
                    try { localStorage.removeItem(prefix + oldId); } catch { /* 共有はすでに解除済み */ }
                } else {
                    const ownerKey = result.ownerKey;
                    delete result.ownerKey;
                    current = result;
                    message = publicly ? "公開ライブラリに掲載しました。" : "先生用の共有リンクを作成しました。";
                    try {
                        localStorage.setItem(prefix + result.id, JSON.stringify({ ownerKey, name, count: deck.ids.length, published: result.published, createdAt: result.updatedAt, expiresAt: result.expiresAt }));
                    } catch {
                        message = "共有しましたが、管理情報を保存できませんでした。このブラウザで削除できない場合があります。";
                    }
                }
                showLesson();
                onChange();
                if (writing) el("copyLesson").focus();
            } catch (error) {
                message = error.message;
            } finally {
                busy = false;
                el("previewList").inert = false;
                refresh();
                status.textContent = message;
            }
        }
        form.addEventListener("submit", event => {
            event.preventDefault();
            submit("POST", event.submitter === publish);
        });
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

    window.OmoiSharedLessons = { load, init, addParams };
})();
