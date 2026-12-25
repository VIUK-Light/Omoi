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

    const title = document.getElementById("welcome-title");
    const features = document.getElementById("welcome-v3");
    const next = document.getElementById("welcome-continue");

    next.addEventListener("click", () => {
        if (features.hidden) {
            document.getElementById("welcome-preview").hidden = true;
            document.getElementById("welcome-usage").hidden = true;
            features.hidden = false;
            title.textContent = "Omoi v3でできること";
            title.setAttribute("aria-describedby", features.id);
            next.textContent = "つかってみる";
            dialog.querySelector(".welcome-body").scrollTop = 0;
            title.focus({ preventScroll: true });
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
    dialog.showModal();
})();
