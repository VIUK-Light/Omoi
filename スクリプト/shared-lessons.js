// 授業セットの本文は R2、管理キーとダッシュボード用の見出しは作成元のブラウザだけに置く。
(() => {
    const prefix = "omoi-managed-lesson:";
    const validId = id => typeof id === "string" && /^[A-Za-z0-9_-]{22}$/.test(id);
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
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(prefix)) continue;
                const id = key.slice(prefix.length);
                if (!validId(id)) continue;
                const saved = management(id);
                if (!saved) continue;
                const item = document.createElement("li");
                const anchor = document.createElement("a");
                anchor.href = link(id);
                const title = document.createElement("strong");
                title.textContent = saved.name;
                const meta = document.createElement("small");
                meta.textContent = saved.count + "問・" + new Date(saved.expiresAt).toLocaleDateString("ja-JP") + "まで";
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
    const update = el("cloudUpdate");
    const remove = el("cloudDelete");
    let current = null;
    let busy = false;
    let draftRevision = null;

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
                409: "別の画面で更新されています。最新の共有リンクを開き直すか、複製してください。",
                429: "操作が集中しています。しばらく待ってからお試しください。"
            };
            const error = new Error(messages[response.status] || "現在、授業セットを共有できません。時間をおいてお試しください。");
            error.status = response.status;
            throw error;
        }
        const result = await response.json();
        if (method === "DELETE" && result.deleted === true) return result;
        if (!validId(result.id) || (id && result.id !== id) || !validId(result.revision) ||
            typeof result.name !== "string" || typeof result.heavy !== "boolean" || !Number.isFinite(result.expiresAt) ||
            !Array.isArray(result.ids) || !result.ids.length || !result.ids.every(q => typeof q === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(q))) {
            throw new Error("共有セットの内容を確認できませんでした。");
        }
        return result;
    }

    async function load(id) {
        if (!validId(id)) throw new Error("共有リンクが正しくありません。先生にリンクを確認してください。");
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
        const owner = current && management(current.id);
        panel.querySelector("summary").textContent = current ? "共有セット「" + current.name + "」" : "先生と共有する";
        el("cloudResult").hidden = !current;
        update.hidden = remove.hidden = !owner;
        create.textContent = current ? "複製して新しいリンクを作成" : "共有リンクを作成";
        if (!current) return;
        input.value = current.name;
        const href = link(current.id);
        el("cloudLink").value = href;
        el("cloudInfo").textContent = new Date(current.expiresAt).toLocaleDateString("ja-JP") + "まで有効。" +
            (owner ? "更新すると同じリンクに反映されます。" : "複製すると元のセットを残して編集できます。");
        if (window.qrcode) {
            const qr = window.qrcode(0, "M");
            qr.addData(href);
            qr.make();
            el("cloudQR").innerHTML = qr.createSvgTag({ scalable: true, title: "先生用の共有リンク" });
        }
    }

    function matches({ ids, heavy }) {
        return current && current.heavy === heavy && current.ids.length === ids.length &&
            ids.every((id, i) => current.ids[i] === id);
    }

    function addParams(url, previewDeck) {
        if (!current) return;
        url.searchParams.set("lesson", current.id);
        if (previewDeck && matches(previewDeck)) {
            // 変更していないセットは再読み込み時に最新の内容を取得する。
            url.searchParams.delete("ids");
            url.hash = "";
            return;
        }
        url.searchParams.set("revision", draftRevision || current.revision);
    }

    function init(getDeck, onChange, revision) {
        draftRevision = revision;
        panel.hidden = false;
        showLesson();
        let conflict = Boolean(current && draftRevision && draftRevision !== current.revision);
        function refresh() {
            const deck = getDeck();
            const { ids } = deck;
            const dirty = current && (input.value.trim() !== current.name || !matches(deck));
            create.disabled = busy || !ids.length;
            update.disabled = busy || conflict || !ids.length;
            remove.disabled = busy || conflict;
            input.disabled = busy;
            if (conflict) status.textContent = "共有元が更新されています。変更した内容は複製して保存できます。";
            else if (dirty) status.textContent = "変更はまだ共有リンクに反映されていません。";
            else status.textContent = "";
        }
        async function submit(method) {
            if (busy) return;
            const name = input.value.trim();
            const writing = method !== "DELETE";
            const { ids, heavy } = getDeck();
            if (writing && (!name || !ids.length)) {
                status.textContent = "セット名と問いを確認してください。";
                return;
            }
            if (method === "PUT" && !confirm("共有中の「" + current.name + "」を更新しますか？ 同じリンクを使う先生にも反映されます。")) return;
            if (method === "DELETE" && !confirm("「" + current.name + "」を削除しますか？ 共有リンクと QR コードが使えなくなります。")) return;
            busy = true;
            refresh();
            el("previewList").inert = true;
            status.textContent = "通信中…";
            let message;
            try {
                const creating = method === "POST";
                if (creating) {
                    try {
                        localStorage.setItem(prefix + "check", "1");
                        localStorage.removeItem(prefix + "check");
                    } catch { throw new Error("管理キーを保存できません。ブラウザの保存設定を確認してください。"); }
                }
                const result = await request(method, creating ? null : current.id, {
                    ...(writing ? { name, ids, heavy } : {}),
                    ...(!creating ? { revision: current.revision } : {})
                });
                if (!writing) {
                    const oldId = current.id;
                    current = null;
                    el("cloudLink").value = "";
                    el("cloudQR").replaceChildren();
                    message = "共有セットを削除しました。";
                    try { localStorage.removeItem(prefix + oldId); } catch { /* 共有はすでに解除済み */ }
                } else {
                    const ownerKey = creating ? result.ownerKey : management(result.id)?.ownerKey;
                    delete result.ownerKey;
                    current = result;
                    message = creating ? "先生用の共有リンクを作成しました。" : "共有セットを更新しました。";
                    try {
                        localStorage.setItem(prefix + result.id, JSON.stringify({ ownerKey, name, count: ids.length, expiresAt: result.expiresAt }));
                    } catch {
                        message = "共有しましたが、管理情報を保存できませんでした。このブラウザで更新・削除できない場合があります。";
                    }
                }
                conflict = false;
                draftRevision = null;
                showLesson();
                onChange();
            } catch (error) {
                if (error.status === 409) conflict = true;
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
            submit(event.submitter === update ? "PUT" : "POST");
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
