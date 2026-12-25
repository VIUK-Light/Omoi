(() => {
    const dialog = document.getElementById("welcome");
    if (!dialog?.showModal) return;

    const key = "omoi-welcome-seen";
    const stores = ["localStorage", "sessionStorage"];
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
    const back = document.getElementById("welcome-back");
    const next = document.getElementById("welcome-continue");
    let index = 0;

    pages.forEach(() => progress.append(document.createElement("span")));

    function showPage(position) {
        index = position;
        pages.forEach((page, i) => {
            page.hidden = i !== index;
            progress.children[i].classList.toggle("is-current", i === index);
        });
        const page = pages[index];
        const title = page.querySelector("h2");
        dialog.setAttribute("aria-labelledby", title.id);
        progress.setAttribute("aria-label", `全${pages.length}ページの${index + 1}ページ目`);
        back.hidden = index === 0;
        next.textContent = page.dataset.next;
        body.scrollTop = 0;
        if (dialog.open) title.focus({ preventScroll: true });
    }

    back.addEventListener("click", () => showPage(index - 1));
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
        document.querySelector(".start-button").focus({ preventScroll: true });
    });

    // closedby に対応していないブラウザーでも、最後のボタンで案内を閉じる。
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    showPage(0);
    dialog.showModal();
})();
