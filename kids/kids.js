// 通常版の問い・進捗は使わず、名前も答えも入力しない。
(() => {
    const intro = document.querySelector("#intro");
    const play = document.querySelector("#play");
    const finish = document.querySelector("#finish");
    const players = document.querySelector("#players");
    const stop = document.querySelector("#stop");
    const speaker = document.querySelector("#speaker");
    const next = document.querySelector("#next");
    const more = document.querySelector("#more");
    const hint = document.querySelector("#trial-hint");
    const read = document.querySelector("#read");
    const readLabel = read.querySelector("span");
    const readError = document.querySelector("#read-error");
    const remaining = kidsDecks.map(() => []);
    let playerCount;
    let player;
    let position;
    let card;
    let utterance;

    function setReading(voice) {
        utterance = voice;
        readLabel.textContent = voice ? "とめる" : "よんで";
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
        const voice = new SpeechSynthesisUtterance(lines.join("").replaceAll(" ", ""));
        voice.lang = "ja-JP";
        voice.rate = 0.9;
        voice.onend = voice.onerror = (event) => {
            if (utterance !== voice) return;
            setReading(null);
            if (event.type === "error") readError.textContent = "よみあげが できなかったよ。";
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
        speaker.textContent = player + "ばんの ひと";
        const lastCard = position === kidsDecks.length - 1;
        next.querySelector("span").textContent = player < playerCount ? "こうたい" : lastCard ? "おわる" : "つぎへ";
        speaker.focus();
    }

    function showCard(index) {
        // 各テーマで使い切るまでは、前の回と同じカードを引かない。
        const pool = remaining[index];
        if (!pool.length) pool.push(...kidsDecks[index]);
        [card] = pool.splice(Math.floor(Math.random() * pool.length), 1);
        position = index;
        player = 1;
        document.querySelector("#topic").textContent = card.topic;
        document.querySelector("#count").textContent = (position + 1) + " / " + kidsDecks.length;
        document.querySelector("#scene").textContent = card.scene;
        document.querySelector("#question").textContent = card.question;
        hint.querySelector("p").textContent = card.more;
        showTurn();
    }

    function startRound() {
        playerCount = Number(players.querySelector(":checked").value);
        intro.hidden = finish.hidden = true;
        play.hidden = stop.hidden = false;
        showCard(0);
    }

    function endRound() {
        stopReading();
        play.hidden = stop.hidden = true;
        finish.hidden = false;
        finish.querySelector("h1").focus();
    }

    function advance() {
        stopReading();
        if (player < playerCount) {
            player++;
            showTurn();
        } else if (position + 1 < kidsDecks.length) {
            showCard(position + 1);
        } else {
            endRound();
        }
    }

    document.querySelector("#start").addEventListener("click", startRound);
    document.querySelector("#again").addEventListener("click", startRound);
    document.querySelector("#home").addEventListener("click", () => {
        finish.hidden = true;
        intro.hidden = false;
        players.querySelector(":checked").focus();
    });
    stop.addEventListener("click", endRound);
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
    players.hidden = document.querySelector("#begin").hidden = false;
})();
