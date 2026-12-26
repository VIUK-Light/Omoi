// お試しは通常のセッションや進捗を読み書きしない。
(() => {
    const trial = document.getElementById("trial");
    const cards = trial.querySelectorAll("[data-trial-id]");
    const position = trial.querySelector("#trial-position");
    const hint = trial.querySelector("#trial-hint");
    const deepen = trial.querySelector(".trial-deepen");
    const previous = trial.querySelector("#previousQuestionButton");
    const label = trial.querySelector("#nextQuestionLabel");
    let index = 0;

    function showHint(open) {
        hint.hidden = !open;
        deepen.setAttribute("aria-expanded", String(open));
    }

    function showQuestion(next) {
        showHint(false);
        cards[index].hidden = true;
        hint.children[index].hidden = true;
        index = next;
        cards[index].hidden = false;
        hint.children[index].hidden = false;
        position.textContent = `${index + 1} / ${cards.length}`;
        previous.disabled = index === 0;
        label.textContent = index === cards.length - 1 ? "ほかの問いを選ぶ" : "次の問いを見る";
        window.scrollTo(0, 0);
        trial.querySelector("#questionText").focus({ preventScroll: true });
    }

    deepen.addEventListener("click", () => showHint(hint.hidden));
    previous.addEventListener("click", () => showQuestion(index - 1));
    trial.querySelector("#nextQuestionButton").addEventListener("click", () => {
        if (index === cards.length - 1) {
            trial.querySelector(".finish-button").click();
            return;
        }
        showQuestion(index + 1);
    });
    trial.querySelector("#dialogueBar").hidden = false;
    trial.querySelector(".question-actions").hidden = false;
})();
