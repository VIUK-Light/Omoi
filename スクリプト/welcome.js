(() => {
    const dialog = document.getElementById("welcome");
    if (!dialog?.showModal) return;

    const key = dialog.dataset.seenKey;
    const stores = ["localStorage", "sessionStorage"];
    const reopen = dialog.dataset.reopen && document.querySelector(dialog.dataset.reopen);
    let seen = false;
    for (const name of stores) {
        try {
            if (window[name].getItem(key)) {
                seen = true;
                break;
            }
        } catch {
            // ストレージが制限されていても案内は表示できる。
        }
    }

    if (seen && !reopen) return;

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
    if (seen || (reopen && !reopen.getClientRects().length)) return;
    if (dialog.dataset.trigger) {
        document.querySelector(dialog.dataset.trigger)?.addEventListener("click", openGuide, { once: true });
    } else {
        openGuide();
    }
})();
