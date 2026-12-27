// 通常版の問い・進捗は使わず、名前も答えも入力しない。
(() => {
    const intro = document.querySelector("#intro");
    const setup = document.querySelector("#setup");
    const play = document.querySelector("#play");
    const finish = document.querySelector("#finish");
    const start = document.querySelector("#start");
    const backHome = document.querySelector("#back-home");
    const players = document.querySelector("#players");
    const pass = document.querySelector("#pass");
    const view = createKidsCardView(finishRound);
    const remaining = kidsDecks.map(() => []);
    const round = new Set();
    const roundSize = 3;
    const cards = new Map(kidsDecks.flat().map(item => [item.number, item]));
    const confirmStop = document.querySelector("#confirm-stop");
    let playerCount;
    let player;
    let theme;
    let card;
    let hasAnswer;
    let reflecting;

    function showScreen(screen) {
        for (const section of [intro, setup, play, finish]) {
            section.hidden = section !== screen;
        }
        document.querySelector("#back").hidden = screen !== intro;
        backHome.hidden = screen !== setup && screen !== finish;
        document.querySelector("#stop").hidden = screen !== play;
        if (screen === intro) start.focus();
        else if (screen !== play) screen.querySelector("h1").focus();
    }

    // 再読み込みや「戻る」で続きに戻れるよう、進行だけをこのタブの履歴に置く。
    // はじめの画面の次に履歴を1件だけ足し、以後はその1件を書き換える。
    function saveProgress(push = false) {
        const screen = [setup, play, finish].find(section => !section.hidden);
        const numbers = list => [...list].map(item => item.number);
        const kids = {
            screen: screen.id,
            players: players.querySelector(":checked").value,
            topic: document.querySelector("#topics :checked").value,
            remaining: remaining.map(numbers),
            round: numbers(round),
            player, hasAnswer, reflecting
        };
        try {
            if (push) history.pushState({ kids }, "");
            else history.replaceState({ kids }, "");
        } catch {
            // 履歴を使えない環境でも、カードはそのまま遊べる。
        }
    }

    function restoreProgress(saved) {
        const screen = [setup, play, finish].find(section => section.id === saved.screen);
        const playersInput = players.querySelector(`[value="${saved.players}"]`);
        const topicInput = document.querySelector(`#topics [value="${saved.topic}"]`);
        const numbers = [...saved.remaining.flat(), ...saved.round];
        if (!screen || !playersInput || !topicInput || numbers.some(number => !cards.has(number))
            || (screen === play && !saved.round.length)) return false;
        playersInput.checked = topicInput.checked = true;
        playerCount = Number(saved.players);
        theme = saved.topic;
        remaining.forEach((pool, i) => pool.splice(0, pool.length, ...saved.remaining[i].map(n => cards.get(n))));
        round.clear();
        for (const number of saved.round) round.add(cards.get(number));
        card = [...round].at(-1);
        ({ player, hasAnswer, reflecting } = saved);
        updateSetup();
        showScreen(screen);
        if (screen === play) showTurn();
        return true;
    }

    function updateSetup() {
        const solo = players.querySelector(":checked").value === "1";
        setKidsText(document.querySelector(".kids-note"), solo
            ? "考えたあとで、れいを読もう。パスもできるよ。"
            : "一人ずつ話して、ふりかえろう。パスもできるよ。");
    }

    function showTurn() {
        const solo = playerCount === 1;
        const last = round.size === roundSize;
        let title = solo ? "自分の考え" : player + "番の人";
        let action = solo ? "れいを見る" : "ふりかえる";
        if (reflecting) {
            title = "ふりかえり";
            action = last ? "おわる" : "つぎのカードへ";
        } else if (player < playerCount) {
            action = "つぎの人へ";
        }
        pass.hidden = reflecting;
        view.show({
            title, action,
            card: reflecting ? kidsReflection(card, solo) : card,
            count: round.size + " / " + roundSize,
            moreLabel: solo ? "もっと考える" : "もっと話す"
        });
        saveProgress();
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
        hasAnswer = false;
        reflecting = false;
        showTurn();
    }

    function startRound() {
        playerCount = Number(players.querySelector(":checked").value);
        theme = document.querySelector("#topics :checked").value;
        round.clear();
        showScreen(play);
        showCard();
    }

    function finishRound() {
        showScreen(finish);
        saveProgress();
    }

    function advance(passed) {
        view.stopReading();
        if (!reflecting) {
            if (!passed) hasAnswer = true;
            if (player < playerCount) {
                player++;
                showTurn();
                return;
            }
            // 全員がパスしたカードには、聞いた話をふりかえる場面を出さない。
            if (hasAnswer) {
                reflecting = true;
                showTurn();
                return;
            }
        }
        if (round.size < roundSize) showCard();
        else finishRound();
    }

    start.addEventListener("click", () => {
        showScreen(setup);
        saveProgress(true);
    });
    backHome.addEventListener("click", event => {
        ignoreSecondPress(event);
        // 続けて押しても二つ戻らないよう、先に画面を切り替える。
        showScreen(intro);
        if (history.state?.kids) history.back();
    });
    setup.addEventListener("change", () => {
        updateSetup();
        saveProgress();
    });
    window.addEventListener("popstate", event => {
        const saved = event.state?.kids;
        if (saved) {
            // 確認を開いたまま元の履歴に戻っただけなら、画面を作り直さない。
            if (!confirmStop.open) restoreProgress(saved);
            return;
        }
        // 途中で「戻る」を押したら、「ここまで」と同じ確認を先に出す。
        if (!play.hidden && !confirmStop.open) {
            view.askStop();
            history.forward();
            return;
        }
        confirmStop.close();
        view.stopReading();
        showScreen(intro);
    });
    document.querySelector("#begin").addEventListener("click", startRound);
    document.querySelector("#again").addEventListener("click", startRound);
    document.querySelector("#change").addEventListener("click", () => {
        showScreen(setup);
        saveProgress();
    });
    document.querySelector("#next").addEventListener("click", () => advance(false));
    pass.addEventListener("click", () => advance(true));
    updateSetup();
    start.hidden = false;
    if (history.state?.kids) restoreProgress(history.state.kids);
})();
