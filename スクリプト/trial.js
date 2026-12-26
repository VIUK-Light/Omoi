// お試しは通常の進捗にも初回案内の既読状態にも触れない。
(() => {
    const dialog = document.getElementById("trial");
    if (!dialog?.showModal) return;

    const cards = dialog.querySelectorAll("[data-trial-id]");
    const hint = dialog.querySelector("details");
    let index = 0;
    function showCard(position) {
        index = position;
        hint.open = false;
        cards.forEach((card, i) => { card.hidden = i !== index; });
    }

    for (const button of document.querySelectorAll(".trial-open")) {
        button.hidden = false;
        button.addEventListener("click", () => {
            showCard(index);
            dialog.showModal();
            dialog.scrollTop = 0;
        });
    }
    function nextCard() {
        showCard((index + 1) % cards.length);
    }
    dialog.querySelector(".trial-pass").addEventListener("click", nextCard);
})();
