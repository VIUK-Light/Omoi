// 特集ページの「1問ずつ見る」と共有。問いの本文は一覧のHTMLから写し、別の質問データは持たない。
(() => {
    const stage = document.querySelector("[data-stage]");
    const items = [...document.querySelectorAll("li[data-id]")];
    const status = document.getElementById("topicStatus");
    if (!stage || !items.length) return;

    const random = stage.dataset.stage === "random";
    const part = name => stage.querySelector(`[data-part="${name}"]`);
    let index = items.findIndex(item => item.dataset.id === stage.dataset.id);
    let queue = [];

    function setText(element, source) {
        element.textContent = source?.textContent ?? "";
        element.hidden = !source;
    }

    function show(next, focus = true) {
        index = next;
        const item = items[index];
        const group = item.closest("section");
        stage.dataset.id = item.dataset.id;
        setText(part("setting"), item.querySelector("[data-scene]"));
        if (part("setting-box")) part("setting-box").hidden = !item.querySelector("[data-scene]");
        setText(part("question"), item.querySelector("h3"));
        if (part("field")) {
            part("field").textContent = group.querySelector("h2").textContent;
            part("number").textContent = `${index + 1} / ${items.length}`;
        }
        if (part("deeper-text")) {
            part("deeper-text").textContent = group.querySelector(".aside span").textContent;
            part("deeper").hidden = true;
            part("deepen").setAttribute("aria-expanded", "false");
        }
        part("open").href = item.dataset.open;
        if (focus) part("question").focus({ preventScroll: true });
    }

    function shuffled() {
        const rest = items.map((_, i) => i).filter(i => i !== index);
        for (let i = rest.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        return rest;
    }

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

    function openFromHash() {
        const target = items.findIndex(item => `#q-${item.dataset.id}` === decodeURIComponent(location.hash));
        if (target < 0) return;
        queue = queue.filter(i => i !== target);
        show(target);
        // 社会問題は一覧の該当位置で読めるため、画面の移動はブラウザに任せる。
        if (random) stage.scrollIntoView({ block: "start" });
    }

    part("next").addEventListener("click", () => {
        if (random && !queue.length) queue = shuffled();
        show(random ? queue.pop() : (index + 1) % items.length);
    });
    part("deepen")?.addEventListener("click", ({ currentTarget }) => {
        part("deeper").hidden = !part("deeper").hidden;
        currentTarget.setAttribute("aria-expanded", String(!part("deeper").hidden));
    });
    document.addEventListener("click", event => {
        const button = event.target.closest("[data-share]");
        if (button) share(button.closest("li[data-id]") ?? items[index]);
        const link = event.target.closest('a[href^="#q-"]');
        if (link && link.hash === decodeURIComponent(location.hash)) {
            if (random) event.preventDefault();
            openFromHash();
        }
    });
    addEventListener("hashchange", openFromHash);
    openFromHash();
})();
