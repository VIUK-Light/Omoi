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
    const view = createKidsCardView(() => showScreen(finish));
    const remaining = kidsDecks.map(() => []);
    const round = new Set();
    const roundSize = 3;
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
        else showScreen(finish);
    }

    start.addEventListener("click", () => showScreen(setup));
    backHome.addEventListener("click", () => showScreen(intro));
    players.addEventListener("change", updateSetup);
    document.querySelector("#begin").addEventListener("click", startRound);
    document.querySelector("#again").addEventListener("click", startRound);
    document.querySelector("#change").addEventListener("click", () => showScreen(setup));
    document.querySelector("#next").addEventListener("click", () => advance(false));
    pass.addEventListener("click", () => advance(true));
    updateSetup();
    start.hidden = false;
})();
