// 配布するのはカードの番号だけ。先生と子どもが同じ順に、各端末で進める。
(() => {
    const $ = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const teacher = params.has("teacher") && !params.has("cards");
    const cards = new Map(kidsDecks.flat().map(card => [card.number, card]));
    const maxCards = 3;
    const view = createKidsCardView(finishLesson);
    const screens = ["class-home", "prepare", "join", "play", "finish"];
    let lesson = [];
    let position = 0;

    function showScreen(id) {
        for (const screen of screens) $(screen).hidden = screen !== id;
        $("stop").hidden = id !== "play";
        $("back").hidden = id === "play";
        $("reading-setting").hidden = id === "prepare";
        if (id !== "class-home") {
            $("back").href = "./";
            $("back").querySelector("span").textContent = id === "prepare" ? "使う人を選び直す" : "もどる";
        }
        if (id === "join") $("code").focus();
        else if (id !== "play") $(id).querySelector("h1").focus();
    }

    function decodeLesson(value) {
        const code = value.normalize("NFKC").replace(/[\s-]/g, "");
        if (!/^\d+$/.test(code) || code.length % 2 || code.length > maxCards * 2) return null;
        const numbers = code.match(/../g);
        if (new Set(numbers).size !== numbers.length || numbers.some(n => !cards.has(n))) return null;
        return numbers.map(n => cards.get(n));
    }

    function joinLesson(value) {
        const selected = decodeLesson(value);
        if (!selected) {
            showScreen("join");
            $("code").setAttribute("aria-invalid", "true");
            setKidsText($("code-error"), "カードが見つからないよ。数字をたしかめてね。");
            return;
        }
        lesson = selected;
        startLesson();
    }

    $("join-form").addEventListener("submit", event => {
        event.preventDefault();
        joinLesson($("code").value);
    });
    $("code").addEventListener("input", () => {
        $("code").removeAttribute("aria-invalid");
        $("code-error").textContent = "";
    });

    function textElement(tag, text) {
        const element = document.createElement(tag);
        element.textContent = text;
        return element;
    }

    function listTheme() {
        const theme = $("themes").querySelector(":checked").value;
        $("library-cards").replaceChildren();
        for (const card of kidsDecks[theme]) {
            const label = document.createElement("label");
            label.className = "label-card";
            const box = document.createElement("input");
            box.type = "checkbox";
            box.value = card.number;
            const words = document.createElement("span");
            words.className = "label-card-body";
            words.append(textElement("strong", card.topic), textElement("small", card.question));
            label.append(box, textElement("span", card.number), words);
            $("library-cards").append(label);
        }
        updateLesson();
    }

    function updateLesson() {
        for (const box of $("library-cards").querySelectorAll("input")) {
            box.checked = lesson.includes(cards.get(box.value));
            box.disabled = !box.checked && lesson.length === maxCards;
        }
        $("selection").replaceChildren();
        for (const card of lesson) {
            const row = document.createElement("li");
            const details = document.createElement("details");
            details.append(textElement("summary", card.number + "　" + card.topic),
                textElement("p", card.scene), textElement("strong", card.question));
            const remove = textElement("button", "×");
            remove.type = "button";
            remove.setAttribute("aria-label", card.topic + "を外す");
            remove.addEventListener("click", () => {
                const index = lesson.indexOf(card);
                lesson.splice(index, 1);
                updateLesson();
                const buttons = $("selection").querySelectorAll("button");
                (buttons[index] || buttons[index - 1] || $("library-cards").querySelector("input")).focus();
            });
            row.append(details, remove);
            $("selection").append(row);
        }
        $("total").textContent = lesson.length + " / " + maxCards;
        $("empty").hidden = lesson.length > 0;
        $("limit").hidden = lesson.length < maxCards;
        $("project").disabled = $("distribute").disabled = !lesson.length;
    }

    $("themes").addEventListener("change", listTheme);
    $("library-cards").addEventListener("change", event => {
        const card = cards.get(event.target.value);
        if (event.target.checked) lesson.push(card);
        else lesson.splice(lesson.indexOf(card), 1);
        updateLesson();
    });

    function shareLesson() {
        view.stopReading();
        const numbers = lesson.map(card => card.number);
        const link = new URL("./", location.href);
        link.searchParams.set("cards", numbers.join(""));
        const local = link.protocol === "file:" || ["localhost", "0.0.0.0", "[::1]"].includes(link.hostname)
            || /^127\./.test(link.hostname);
        $("local-link-note").hidden = !local;
        $("share-code").textContent = numbers.join(" ");
        $("share-link").value = link.href;
        $("copy-state").textContent = "";
        $("qr").replaceChildren();
        if (window.qrcode) {
            const qr = window.qrcode(0, "M");
            qr.addData(link.href);
            qr.make();
            $("qr").innerHTML = qr.createSvgTag({ scalable: true, title: "子ども用のQRコード" });
        }
        $("share").showModal();
    }

    $("copy").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText($("share-link").value);
            $("copy-state").textContent = "リンクをコピーしました。";
        } catch {
            $("share-link").select();
            $("copy-state").textContent = "選択したリンクをコピーしてください。";
        }
    });
    $("distribute").addEventListener("click", shareLesson);
    $("share-again").addEventListener("click", shareLesson);

    function startLesson() {
        position = 0;
        showScreen("play");
        showStep();
    }

    function showStep() {
        const index = Math.floor(position / 3);
        const step = position % 3;
        const card = lesson[index];
        const count = (index + 1) + " / " + lesson.length;
        // 投影する場面と、話し合いで再掲する問いは句読点の位置で折り返す。
        $("scene").toggleAttribute("data-phrases", teacher || step !== 0);
        $("previous").disabled = position === 0;
        if (step === 0) {
            view.show({ title: "一人で考えよう", card, count, action: "話し合う", moreLabel: "もっと考える" });
        } else if (step === 1) {
            view.show({
                title: "みんなで話そう", count, action: "ふりかえる",
                card: { ...card, scene: card.question, question: "どう考えた？ そのわけも話してみよう。" }
            });
        } else {
            view.show({
                title: "ふりかえり", card: kidsReflection(card), count,
                action: index === lesson.length - 1 ? "おわる" : "つぎのカードへ"
            });
        }
    }

    function finishLesson() {
        view.stopReading();
        if (document.fullscreenElement) document.exitFullscreen();
        showScreen("finish");
    }

    $("next").addEventListener("click", () => {
        position++;
        if (position === lesson.length * 3) finishLesson();
        else showStep();
    });
    $("previous").addEventListener("click", () => {
        position--;
        showStep();
    });
    $("project").addEventListener("click", startLesson);
    $("again").addEventListener("click", startLesson);
    $("change").addEventListener("click", () => {
        if (teacher) showScreen("prepare");
        else location.href = "?join";
    });
    $("fullscreen").addEventListener("click", async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch {
            $("fullscreen").hidden = true;
        }
    });
    document.addEventListener("fullscreenchange", () => {
        $("fullscreen").textContent = document.fullscreenElement ? "全画面を終了" : "全画面";
    });

    setKidsText($("change").querySelector("span"), teacher ? "カードをえらびなおす" : "数字を入れなおす");
    if (params.has("cards")) {
        joinLesson(params.get("cards"));
    } else if (teacher) {
        document.body.classList.add("presenter");
        $("teacher-tools").hidden = false;
        $("pace").hidden = true;
        $("fullscreen").hidden = !document.fullscreenEnabled;
        listTheme();
        showScreen("prepare");
    } else if (params.has("join")) {
        showScreen("join");
    }
})();
