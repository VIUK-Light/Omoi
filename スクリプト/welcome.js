(() => {
    const dialog = document.getElementById("welcome");
    if (!dialog?.showModal) return;

    const key = dialog.dataset.seenKey;
    const stores = key ? ["localStorage", "sessionStorage"] : [];
    for (const name of stores) {
        try {
            if (window[name].getItem(key)) return;
        } catch {
            // ストレージが制限されていても案内は表示できる。
        }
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

    function openGuide() {
        showPage(0);
        dialog.showModal();
    }

    back?.addEventListener("click", () => showPage(index - 1));
    next.addEventListener("click", () => {
        if (index < pages.length - 1) {
            showPage(index + 1);
            return;
        }

        for (const name of stores) {
            try {
                window[name].setItem(key, "1");
                break;
            } catch {
                // 端末に保存できない場合は、このタブだけでも完了を覚えておく。
            }
        }
        dialog.close();
        document.querySelector(dialog.dataset.focus)?.focus({ preventScroll: true });
    });

    // 任意で開く案内は何度でも読み返せる。Esc でも閉じられる。
    if (!key) {
        const trigger = document.querySelector(dialog.dataset.trigger);
        trigger.hidden = false;
        trigger.addEventListener("click", openGuide);
        return;
    }
    // closedby に対応していないブラウザーでも、最後のボタンで案内を閉じる。
    dialog.addEventListener("cancel", event => event.preventDefault());
    if (dialog.dataset.trigger) {
        document.querySelector(dialog.dataset.trigger)?.addEventListener("click", openGuide, { once: true });
    } else {
        openGuide();
    }
})();
