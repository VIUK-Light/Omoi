(() => {
    const dialog = document.getElementById("welcome");
    if (!dialog?.showModal) return;

    const key = dialog.dataset.seenKey;
    const stores = ["localStorage", "sessionStorage"];
    const reopen = dialog.dataset.reopen && document.querySelector(dialog.dataset.reopen);
    const dayMilliseconds = 24 * 60 * 60 * 1000;
    let automaticGuide = false;

    function localDay() {
        const now = new Date();
        // 現地の日付を比較する。夏時間のある地域でも日数がずれないよう UTC に換算する。
        return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / dayMilliseconds;
    }

    function readSeen() {
        for (const name of stores) {
            try {
                const value = window[name].getItem(key);
                if (value) return value;
            } catch {
                // 使えない保存先があれば、次の保存先を試す。
            }
        }
        return null;
    }

    function rememberDay(day) {
        for (const name of stores) {
            try {
                window[name].setItem(key, `day:${day}`);
                return;
            } catch {
                // 端末に保存できない場合は、このタブだけでも完了を覚えておく。
            }
        }
    }

    function shouldShowGuide() {
        const value = readSeen();
        const today = localDay();
        if (value === "1") {
            // 以前の完了フラグには日付がないため、移行した日を基準にする。
            rememberDay(today);
            return false;
        }
        const match = value?.match(/^day:(\d+)$/);
        if (!match) return true;
        const elapsed = today - Number(match[1]);
        return elapsed < 0 || elapsed >= 2;
    }

    const body = dialog.querySelector(".welcome-body");
    const pages = body.querySelectorAll("section");
    const progress = document.getElementById("welcome-progress");
    const showSteps = progress && !progress.hidden;
    const back = document.getElementById("welcome-back");
    const next = document.getElementById("welcome-continue");
    let index = 0;

    if (showSteps) pages.forEach(() => progress.append(document.createElement("span")));

    function showPage(position) {
        index = position;
        pages.forEach((page, i) => {
            page.hidden = i !== index;
            if (showSteps) progress.children[i].classList.toggle("is-current", i === index);
        });
        const page = pages[index];
        const title = page.querySelector("h2");
        dialog.setAttribute("aria-labelledby", title.id);
        progress?.setAttribute("aria-label", `全${pages.length}ページの${index + 1}ページ目`);
        if (back) back.hidden = index === 0;
        next.textContent = page.dataset.next;
        body.scrollTop = 0;
        page.dispatchEvent(new Event("welcome-page", { bubbles: true }));
        if (dialog.open) title.focus({ preventScroll: true });
    }

    function openGuide(automatic = false) {
        automaticGuide = automatic;
        showPage(0);
        dialog.showModal();
    }

    back?.addEventListener("click", () => showPage(index - 1));
    next.addEventListener("click", () => {
        if (index < pages.length - 1) {
            showPage(index + 1);
            return;
        }

        if (automaticGuide) rememberDay(localDay());
        dialog.close();
        document.querySelector(dialog.dataset.focus)?.focus({ preventScroll: true });
    });

    // 初回案内は最後まで進める。見直すときは途中でも閉じられる。
    dialog.addEventListener("cancel", event => {
        if (dialog.getAttribute("closedby") === "none") event.preventDefault();
    });
    if (reopen) {
        const dismiss = dialog.querySelector("#welcome-dismiss");
        dismiss.addEventListener("click", () => dialog.close());
        reopen.hidden = false;
        reopen.addEventListener("click", () => {
            dismiss.hidden = false;
            dialog.setAttribute("closedby", "closerequest");
            openGuide();
        });
    }
    // 案内を開くボタンが出ていない画面（授業中や子どもの画面）では、自動で開かない。
    if (reopen && !reopen.getClientRects().length) return;
    if (dialog.dataset.trigger) {
        document.querySelector(dialog.dataset.trigger)?.addEventListener("click", () => {
            if (shouldShowGuide()) openGuide(true);
        }, { once: true });
    } else if (shouldShowGuide()) {
        openGuide(true);
    }
})();
