(() => {
    const key = "omoi-teacher-decks-v1";

    function readDecks() {
        const raw = localStorage.getItem(key);
        if (raw === null) return [];
        const decks = JSON.parse(raw);
        // 壊れたデータを空の一覧で上書きしたり、安全設定を暗黙に解除したりしない。
        if (!Array.isArray(decks) || !decks.every(deck =>
            typeof deck?.name === "string" && deck.name.trim() && deck.name.length <= 60 &&
            typeof deck.heavy === "boolean" && Array.isArray(deck.ids) && deck.ids.length &&
            deck.ids.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id))
        )) throw new Error("Invalid saved lesson");
        return decks;
    }

    function save({ name, ids, heavy, edits }) {
        const decks = readDecks();
        if (decks.some(deck => deck.name === name) && !confirm(`「${name}」を上書きしますか？`)) return false;
        const others = decks.filter(deck => deck.name !== name);
        const saved = { name, ids, heavy };
        if (edits?.length) Object.assign(saved, { edits, localId: window.OmoiLessonCards.token() });
        localStorage.setItem(key, JSON.stringify([saved, ...others]));
        return true;
    }

    function localEdits(id) {
        const lesson = readDecks().find(deck => deck.localId === id);
        return window.OmoiLessonCards.normalize(lesson?.edits);
    }
    window.OmoiTeacherDecks = { save, localEdits };

    const section = document.getElementById("savedLessons");
    if (!section) return;
    const list = section.querySelector("ul");
    const status = section.querySelector('[role="status"]');

    function render() {
        list.replaceChildren();
        let decks;
        try {
            decks = readDecks();
        } catch {
            section.hidden = false;
            status.textContent = "このブラウザに保存した授業セットを読み込めませんでした。";
            return;
        }
        section.hidden = !decks.length;
        status.textContent = "セットを開くと、通常と Omoi Live のどちらで始めるか選べます。";
        for (const { name, ids, heavy, localId } of decks) {
            const item = document.createElement("li");
            const link = document.createElement("a");
            // 保存した名前は端末の外に送らず、確認画面で最新の公開状況と安全設定を適用する。
            const url = new URL("student-preview.html?role=teacher&classroom=1", location.href);
            if (heavy) url.searchParams.set("heavy", "1");
            if (localId) url.searchParams.set("localLesson", localId);
            window.OmoiShare.setOrderedDeckIds(url, ids);
            link.href = url.href;
            const title = document.createElement("strong");
            title.textContent = name;
            const meta = document.createElement("small");
            meta.textContent = `${ids.length}問・${heavy ? "重い内容を除外" : "重い内容も対象"}`;
            link.append(title, meta);

            const remove = document.createElement("button");
            remove.type = "button";
            remove.textContent = "削除";
            remove.setAttribute("aria-label", `「${name}」を削除`);
            remove.addEventListener("click", () => {
                if (!confirm(`保存した授業セット「${name}」を削除しますか？`)) return;
                try {
                    localStorage.setItem(key, JSON.stringify(readDecks().filter(deck => deck.name !== name)));
                } catch {
                    status.textContent = "削除できませんでした。ブラウザの保存設定を確認してください。";
                    return;
                }
                render();
                (list.querySelector("a") || document.querySelector(".teacher-dashboard-action-primary")).focus();
            });
            item.append(link, remove);
            list.append(item);
        }
    }

    render();
    window.addEventListener("pageshow", event => { if (event.persisted) render(); });
    window.addEventListener("storage", event => { if (event.key === key || event.key === null) render(); });
})();
