// お試しは通常の進捗にも初回案内の既読状態にも触れない。
(() => {
    const dialog = document.getElementById("trial");
    if (!dialog?.showModal) return;

    const cards = dialog.querySelectorAll("[data-trial-id]");
    const hint = dialog.querySelector("details");
    const preview = document.querySelector(".preview-text");
    let index = 0;
    function showCard(position) {
        index = position;
        hint.open = false;
        preview.replaceChildren(...Array.from(cards[index].childNodes, node => node.cloneNode(true)));
        cards.forEach((card, i) => { card.hidden = i !== index; });
    }

    showCard(0);
    document.querySelector(".deck").hidden = false;
    for (const button of document.querySelectorAll(".trial-open")) {
        button.hidden = false;
        button.addEventListener("click", () => {
            hint.open = false;
            dialog.showModal();
        });
    }
    function nextCard() {
        showCard((index + 1) % cards.length);
    }
    document.querySelector(".preview-next").addEventListener("click", nextCard);
    dialog.querySelector(".trial-pass").addEventListener("click", nextCard);
})();
