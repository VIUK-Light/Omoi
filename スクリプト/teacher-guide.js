(() => {
    const dialog = document.querySelector(".teacher-welcome");
    const preview = document.getElementById("teacher-preview");
    const frame = document.getElementById("teacher-frame");
    const caption = document.getElementById("teacher-caption");
    const replay = document.getElementById("teacher-replay");
    const zoom = document.getElementById("worksheet-zoom");
    const sheet = document.getElementById("worksheet-size");
    const paper = sheet.querySelector("div");
    const wide = matchMedia(document.getElementById("teacher-guide-layout").media);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let active;

    // 大画面では項目名そのものをボタンにし、狭くなったら元の説明に戻す。
    function setUpExamples() {
        for (const title of dialog.querySelectorAll("[data-example]")) {
            const old = title.querySelector("button");
            if (old) old.replaceWith(...old.childNodes);
            if (!wide.matches) continue;

            const button = document.createElement("button");
            button.type = "button";
            button.className = "teacher-example";
            button.setAttribute("aria-label", "「" + title.textContent.trim() + "」の画面例");
            button.setAttribute("aria-controls", preview.id);
            button.setAttribute("aria-pressed", "false");
            button.append(...title.childNodes);
            title.append(button);
            button.addEventListener("click", () => {
                if (active === title && frame.classList.contains("is-ready")) playAgain();
                else showExample(title);
            });
        }
    }

    function playAgain() {
        for (const animation of frame.getAnimations({ subtree: true })) {
            animation.currentTime = 0;
            animation.play();
        }
    }

    async function showExample(title) {
        active = title;
        const button = title.querySelector("button");
        if (!wide.matches || !button) return;

        dialog.querySelector('.teacher-example[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        const { example, caption: label, alt } = title.dataset;
        const dark = getComputedStyle(document.documentElement).colorScheme === "dark";
        const images = [example];
        if (example === "select" && !reduced.matches) images.push("start");
        const shots = images.map(name => {
            const img = new Image();
            // 投影画面と印刷用紙は配色設定によらず明るい背景で表示する。
            const suffix = dark && name !== "present" && name !== "worksheet" ? "-dark" : "";
            img.src = `../../画像/授業ガイド/${name}${suffix}.webp`;
            img.alt = name === example ? alt : "";
            return img;
        });

        frame.classList.remove("is-ready");
        frame.dataset.scene = example;
        frame.replaceChildren(...shots);
        caption.textContent = label;
        replay.hidden = true;
        zoom.hidden = true;
        await Promise.allSettled(shots.map(img => img.decode()));
        // 読み込み中に別の項目が選ばれたら、その表示を上書きしない。
        if (!frame.contains(shots[0])) return;
        if (!shots[0].naturalWidth) {
            caption.textContent = "画面例を読み込めませんでした";
            return;
        }
        if (shots[1] && !shots[1].naturalWidth) shots[1].remove();
        frame.classList.add("is-ready");
        replay.hidden = reduced.matches;
        zoom.hidden = example !== "worksheet";
        playAgain();
    }

    function refreshExample() {
        if (dialog.open && active) showExample(active);
    }

    setUpExamples();
    dialog.addEventListener("welcome-page", event => showExample(event.target.querySelector("[data-example]")));
    wide.addEventListener("change", () => {
        if (!wide.matches && sheet.open) sheet.close();
        setUpExamples();
        refreshExample();
    });
    reduced.addEventListener("change", refreshExample);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", refreshExample);
    zoom.addEventListener("click", () => {
        paper.replaceChildren(frame.querySelector("img").cloneNode());
        sheet.showModal();
        paper.scrollTop = 0;
    });
    replay.addEventListener("click", playAgain);
})();
