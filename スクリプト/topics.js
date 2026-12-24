// 特集ページの共有。問いの本文は一覧のHTMLから写し、別の質問データは持たない。
(() => {
    const items = [...document.querySelectorAll("li[data-id]")];
    const status = document.getElementById("topicStatus");
    if (!items.length || !status) return;

    async function share(item) {
        const url = new URL(`#q-${item.dataset.id}`, location.href).href;
        const text = item.querySelector("h3").textContent;
        clearTimeout(share.timer);
        try {
            if (navigator.share) await navigator.share({ title: document.title, text, url });
            else {
                await navigator.clipboard.writeText(`${text}\n${url}`);
                status.textContent = "問いとリンクをコピーしました";
            }
        } catch (error) {
            if (error.name === "AbortError") return;
            const link = document.createElement("a");
            link.href = link.textContent = url;
            status.replaceChildren("共有できませんでした。このリンクをコピーしてください ", link);
            return;
        }
        share.timer = setTimeout(() => { status.textContent = ""; }, 5000);
    }

    document.addEventListener("click", event => {
        const button = event.target.closest("[data-share]");
        if (button) share(button.closest("li[data-id]"));
    });
})();
