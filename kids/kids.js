// 検討用の3問。通常版の質問や進捗は読み込まない。
(() => {
    const questions = [
        "すきな あそびは なに？\nどんなところが たのしい？",
        "そらを とべたら、\nどこに いってみたい？",
        "だれかに してもらって\nうれしかったことは なに？"
    ];
    const intro = document.querySelector("#intro");
    const play = document.querySelector("#play");
    const question = document.querySelector("#question");
    const start = document.querySelector("#start");
    const next = document.querySelector("#next");
    const pass = document.querySelector("#pass");
    let index = 0;

    function showQuestion(position) {
        index = position;
        document.querySelector("#count").textContent = (index + 1) + " / " + questions.length;
        question.textContent = questions[index];
        next.textContent = index === questions.length - 1 ? "おわる" : "つぎへ";
        question.focus();
    }

    function advance() {
        if (index + 1 < questions.length) {
            showQuestion(index + 1);
            return;
        }
        play.hidden = true;
        intro.hidden = false;
        start.focus();
    }

    start.addEventListener("click", () => {
        intro.hidden = true;
        play.hidden = false;
        showQuestion(0);
    });
    next.addEventListener("click", advance);
    pass.addEventListener("click", advance);
})();
