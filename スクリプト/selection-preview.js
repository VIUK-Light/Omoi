// 選択画面と確認画面で、同じ欄に質問例か Live の回答例のどちらかを表示する。
(() => {
    const live = document.getElementById("liveMode");
    const answers = [
        ["live-1", { question: "友達が遅刻。何分まで待つ？", replies: ["連絡があれば30分かな。", "10分待って、先に入る。"] }],
        ["live-2", { question: "落ち込んだとき、どうしてほしい？", replies: ["話をじっくり聞いてほしい。", "そっとしておいてほしい。"] }],
        ["live-3", { question: "旅行の予定は、先に決める？", replies: ["行く場所は全部決めたい。", "宿だけ決めて、あとは当日！"] }]
    ];
    let questions = [];
    let questionHeading;
    const heading = document.getElementById("previewHeading");
    const panel = document.getElementById("levelPreview");
    const wheel = panel.querySelector(".preview-wheel");
    const position = document.getElementById("previewPosition");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cards = [];
    let index = 0;
    let timer;
    const entrance = { duration: 360, easing: "cubic-bezier(.22,1,.36,1)" };

    function schedule() {
        clearTimeout(timer);
        const auto = !panel.hidden && !motion.matches && document.activeElement !== panel && !document.hidden;
        wheel.setAttribute("aria-live", auto ? "off" : "polite");
        if (auto && cards.length > 1) timer = setTimeout(() => step(1), 10_000);
    }

    function show(indexToShow, direction) {
        const previous = wheel.children[index];
        const current = wheel.children[indexToShow];
        index = indexToShow;
        current.scrollTop = 0;
        position.hidden = cards.length < 2;
        position.textContent = (index + 1) + " / " + cards.length;
        previous.setAttribute("aria-hidden", "true");
        current.removeAttribute("aria-hidden");
        if (direction && !motion.matches) {
            const slide = { duration: 500, easing: "cubic-bezier(.22,.76,.28,1)" };
            previous.animate([
                { transform: "none", visibility: "visible", opacity: 1 },
                { transform: `translateY(${-100 * direction}%)`, visibility: "visible", opacity: 0 }
            ], slide);
            current.animate([
                { transform: `translateY(${100 * direction}%)`, opacity: 0 },
                { transform: "none", opacity: 1 }
            ], slide);
        }
        schedule();
    }

    function step(direction) {
        if (cards.length < 2) return;
        for (const animation of wheel.getAnimations({ subtree: true })) animation.cancel();
        show((index + direction + cards.length) % cards.length, direction);
    }

    // 読んでいる間はフォーカスを置くだけで止まる。離れると自動送りに戻る。
    panel.addEventListener("focus", schedule);
    panel.addEventListener("blur", schedule);
    panel.addEventListener("click", () => {
        if (window.getSelection()?.toString()) return;
        panel.focus({ preventScroll: true });
        step(1);
    });
    panel.addEventListener("keydown", event => {
        const back = ["ArrowUp", "ArrowLeft"].includes(event.key);
        if (!back && !["ArrowDown", "ArrowRight", "Enter", " "].includes(event.key)) return;
        event.preventDefault();
        step(back ? -1 : 1);
    });
    motion.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);

    function createCard([id, example]) {
        const card = document.createElement("div");
        card.dataset.id = id;
        card.setAttribute("aria-hidden", "true");
        const question = document.createElement("strong");
        question.textContent = example.question;
        if (example.replies) {
            card.append(question);
            example.replies.forEach((reply, i) => {
                const row = document.createElement("p");
                const name = document.createElement("b");
                name.textContent = i ? "レン" : "アオ";
                row.append(name, reply);
                card.append(row);
            });
        } else {
            const scene = document.createElement("p");
            scene.textContent = example.scene;
            card.append(scene, question);
        }
        return card;
    }

    function render() {
        cards = live.checked ? answers : questions;
        panel.dataset.preview = live.checked ? "live" : "questions";
        heading.textContent = live.checked ? "みんなの回答例" : questionHeading;
        // 初回に欄が開くときだけ、周りの項目を元の位置から滑らかに移動する。
        const items = panel.hidden && !motion.matches
            ? [...panel.parentElement.querySelectorAll("header, .depth-option, .depth-live, #nextButton")]
            : [];
        const positions = items.map(item => item.getBoundingClientRect());
        for (const animation of panel.getAnimations({ subtree: true })) animation.cancel();
        panel.hidden = !cards.length;
        if (panel.hidden) {
            clearTimeout(timer);
            wheel.replaceChildren();
            return;
        }
        index = 0;
        // 全例を同じグリッドに重ね、文章量が変わっても「次へ」の位置を保つ。
        wheel.replaceChildren(...cards.map(createCard));
        show(0, 0);
        if (!motion.matches) {
            items.forEach((item, i) => {
                const end = item.getBoundingClientRect();
                const x = positions[i].left - end.left;
                const y = positions[i].top - end.top;
                item.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], entrance);
            });
            panel.animate([{ transform: "translateY(36px)", opacity: 0 }, { transform: "none", opacity: 1 }],
                { ...entrance, delay: items.length ? 120 : 0, fill: "backwards" });
            wheel.animate([{ transform: "translateY(50%)" }, { transform: "translateY(0)" }],
                { duration: 620, easing: "cubic-bezier(.22,1,.36,1)" });
        }
    }

    live.addEventListener("change", render);
    window.OmoiPreview = {
        setQuestions(entries, title = "こんな問いが出ます") {
            questions = entries;
            questionHeading = title;
            if (!live.checked || panel.dataset.preview !== "live") render();
        },
        restoreLive(enabled) {
            live.checked = enabled;
            render();
        }
    };
    if (live.checked) render();
})();
