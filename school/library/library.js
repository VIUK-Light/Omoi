(() => {
    const templates = [
        ["友達にどう伝える？", 10, "一人で考えたあと、相手にかける最初の一言をペアで試します。", ["support-004", "support-005", "support-003"]],
        ["SNSの写真と同意", 15, "撮る人と写る人の立場を入れ替え、投稿前に確認したいことを整理します。", ["bridge-019", "bridge-187", "bridge-005"]],
        ["うわさを広げないために", 20, "事実と推測を分け、受け取った人ができることを班で考えます。", ["bridge-015", "bridge-196", "bridge-197", "bridge-198"]],
        ["地域の声を聞く", 20, "地域で暮らす人の立場を分担し、意見が分かれる理由を探ります。", ["bridge-246", "bridge-247", "bridge-250", "bridge-251"]],
        ["冗談といじめの境目", 15, "実名や体験談を求めず、見ていた人がとれる行動を話し合います。", ["bullying-004", "bullying-002", "bullying-005"]],
        ["自分で決めること", 10, "自分の希望と家族の意見を整理し、相談したいことを一つ書きます。", ["bridge-128", "bridge-130", "bridge-132"]]
    ];

    function card(href, name, info, description) {
        const link = document.createElement("a");
        link.href = href;
        const meta = document.createElement("small");
        meta.textContent = info;
        const title = document.createElement("strong");
        title.textContent = name;
        link.append(meta, title);
        if (description) {
            const note = document.createElement("p");
            note.textContent = description;
            link.append(note);
        }
        return link;
    }
    for (const [name, minutes, note, ids] of templates) {
        const url = new URL("../../画面/選択/student-preview.html?role=teacher&classroom=1&heavy=1", location.href);
        window.OmoiShare.setOrderedDeckIds(url, ids);
        document.getElementById("templates").append(card(url.href, name, minutes + "分目安 ・ " + ids.length + "問", note));
    }

    const lessons = document.getElementById("lessons");
    const more = document.querySelector("#public button");
    const status = document.querySelector("#public [role=status]");
    const search = document.querySelector("#public input");
    let cursor;
    let failed = false;
    function filter() {
        const query = search.value.trim().normalize("NFKC").toLowerCase();
        let count = 0;
        for (const link of lessons.children) {
            link.hidden = !link.querySelector("strong").textContent.normalize("NFKC").toLowerCase().includes(query);
            if (!link.hidden) count++;
        }
        if (failed || more.disabled) return;
        status.textContent = count ? count + "件を表示中" : lessons.children.length
            ? "読み込んだセットに一致するものがありません。"
            : "まだ公開されたセットはありません。";
    }

    async function load() {
        more.disabled = true;
        status.textContent = "公開セットを読み込んでいます…";
        try {
            const url = new URL(window.OmoiLive.origin() + "/api/lessons/public");
            if (cursor) url.searchParams.set("cursor", cursor);
            const response = await fetch(url, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(15000) });
            if (!response.ok) throw new Error();
            const page = await response.json();
            for (const item of page.items) {
                if (!/^p-\d{13}-[A-Za-z0-9_-]{22}$/.test(item.id)) continue;
                lessons.append(card("../?s=" + item.id, item.name, item.count + "問" + (item.edited ? " ・ 作成・編集した問いあり" : "")));
            }
            cursor = page.cursor;
            more.hidden = !cursor;
            more.textContent = "さらに読み込む";
            failed = false;
        } catch {
            failed = true;
            status.textContent = "公開セットを読み込めませんでした。授業テンプレートはそのまま使えます。";
            more.textContent = "再試行";
            more.hidden = false;
        } finally {
            more.disabled = false;
            filter();
        }
    }
    search.addEventListener("input", filter);
    more.addEventListener("click", load);
    load();
})();
