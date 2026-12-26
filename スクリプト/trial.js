// お試しの問いは、この画面内だけで切り替え、通常の進捗には触れない。
(() => {
    const trial = document.getElementById("trial");
    const cards = trial.querySelectorAll("[data-trial-id]");
    const position = trial.querySelector("#trial-position");
    const hint = trial.querySelector("#trial-hint");
    const deepen = trial.querySelector(".trial-deepen");
    let index = 0;

    function showHint(open) {
        hint.hidden = !open;
        deepen.setAttribute("aria-expanded", String(open));
    }

    deepen.addEventListener("click", () => showHint(hint.hidden));
    trial.querySelector(".trial-pass").addEventListener("click", () => {
        showHint(false);
        cards[index].hidden = true;
        hint.children[index].hidden = true;
        index = (index + 1) % cards.length;
        cards[index].hidden = false;
        hint.children[index].hidden = false;
        position.textContent = `${index + 1} / ${cards.length}`;
    });
    trial.querySelector(".trial-actions").hidden = false;
})();
