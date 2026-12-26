// 通常版の問い・進捗は使わず、名前も答えも入力しない。
(() => {
    const intro = document.querySelector("#intro");
    const setup = document.querySelector("#setup");
    const play = document.querySelector("#play");
    const finish = document.querySelector("#finish");
    const start = document.querySelector("#start");
    const backHome = document.querySelector("#back-home");
    const stop = document.querySelector("#stop");
    const confirmStop = document.querySelector("#confirm-stop");
    const speaker = document.querySelector("#speaker");
    const next = document.querySelector("#next");
    const more = document.querySelector("#more");
    const hint = document.querySelector("#trial-hint");
    const read = document.querySelector("#read");
    const readLabel = read.querySelector("span");
    const readError = document.querySelector("#read-error");
    const remaining = kidsDecks.map(() => []);
    const round = new Set();
    const roundSize = 3;
    let playerCount;
    let player;
    let theme;
    let card;
    let utterance;

    function showScreen(screen) {
        for (const section of [intro, setup, play, finish]) {
            section.hidden = section !== screen;
        }
        document.querySelector("#back").hidden = screen !== intro;
        backHome.hidden = screen !== setup && screen !== finish;
        stop.hidden = screen !== play;
        if (screen === intro) start.focus();
        else if (screen !== play) screen.querySelector("h1").focus();
    }

    function setReading(voice) {
        utterance = voice;
        setKidsText(readLabel, voice ? "止める" : "読み上げ");
        read.setAttribute("aria-pressed", String(Boolean(voice)));
    }

    function stopReading() {
        if (!utterance) return;
        setReading(null);
        window.speechSynthesis.cancel();
    }

    function readCard() {
        if (utterance) {
            stopReading();
            return;
        }
        readError.textContent = "";
        const lines = [card.scene, card.question];
        if (!hint.hidden) lines.push(card.more);
        const voice = new SpeechSynthesisUtterance(lines.join(""));
        voice.lang = "ja-JP";
        voice.rate = 0.9;
        voice.onend = voice.onerror = (event) => {
            if (utterance !== voice) return;
            setReading(null);
            if (event.type === "error") setKidsText(readError, "読み上げができません。");
        };
        setReading(voice);
        window.speechSynthesis.speak(voice);
    }

    function showHint(open) {
        hint.hidden = !open;
        more.setAttribute("aria-expanded", String(open));
    }

    function showTurn() {
        showHint(false);
        readError.textContent = "";
        setKidsText(speaker, player + "番の人");
        const nextCard = round.size === roundSize ? "おわる" : "つぎへ";
        setKidsText(next.querySelector("span"), player < playerCount ? "つぎの人へ" : nextCard);
        speaker.focus();
    }

    function showCard() {
        const index = theme === "mix" ? round.size : Number(theme);
        const pool = remaining[index];
        if (!pool.length) pool.push(...kidsDecks[index]);
        // 残りを使い切って補充したときも、同じ回で出したカードは選ばない。
        const choices = pool.filter(item => !round.has(item));
        card = choices[Math.floor(Math.random() * choices.length)];
        pool.splice(pool.indexOf(card), 1);
        round.add(card);
        player = 1;
        setKidsText(document.querySelector("#topic"), card.topic);
        document.querySelector("#count").textContent = round.size + " / " + roundSize;
        setKidsText(document.querySelector("#scene"), card.scene);
        setKidsText(document.querySelector("#question"), card.question);
        setKidsText(hint.querySelector("p"), card.more);
        showTurn();
    }

    function startRound() {
        playerCount = Number(document.querySelector("#players :checked").value);
        theme = document.querySelector("#topics :checked").value;
        round.clear();
        showScreen(play);
        showCard();
    }

    function advance() {
        stopReading();
        if (player < playerCount) {
            player++;
            showTurn();
        } else if (round.size < roundSize) {
            showCard();
        } else {
            showScreen(finish);
        }
    }

    start.addEventListener("click", () => showScreen(setup));
    backHome.addEventListener("click", () => showScreen(intro));
    document.querySelector("#begin").addEventListener("click", startRound);
    document.querySelector("#again").addEventListener("click", startRound);
    document.querySelector("#change").addEventListener("click", () => showScreen(setup));
    stop.addEventListener("click", () => {
        stopReading();
        confirmStop.showModal();
    });
    document.querySelector("#keep").addEventListener("click", () => confirmStop.close());
    document.querySelector("#leave").addEventListener("click", () => {
        confirmStop.close();
        showScreen(finish);
    });
    next.addEventListener("click", advance);
    document.querySelector("#pass").addEventListener("click", advance);
    more.addEventListener("click", () => {
        stopReading();
        showHint(hint.hidden);
    });
    if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
        read.hidden = false;
        read.addEventListener("click", readCard);
        window.addEventListener("pagehide", stopReading);
    }
    document.querySelectorAll("[data-reading]").forEach(element => {
        setKidsText(element, element.textContent);
    });
    document.querySelector("#reading-setting").hidden = false;
    start.hidden = false;
})();
