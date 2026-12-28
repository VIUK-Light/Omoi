// 家庭用と学校用で、カードの表示・ふりがなを共通にする。
function kidsReflection(card, solo = false) {
    return {
        topic: card.topic,
        original: solo ? card : null,
        scene: solo ? `たとえば、「${card.example}」` : card.question,
        question: solo
            ? "自分の考えと、どこが同じ？ どこがちがう？"
            : "ほかの人の考えを聞いて、どう思った？",
        more: solo
            ? "この人に聞いてみたいことはある？"
            : "「なるほど」と思ったことや、もっと聞きたいことはある？"
    };
}

// 画面が切り替わった直後の二度押しで、同じ場所の別の操作まで実行しない。
function ignoreSecondPress(first) {
    if (!first.detail) return;
    let touched = false;
    // click だけでは、連打の回数もタッチかどうかも分からない端末がある。
    function press(event) {
        touched = event.pointerType === "touch";
    }
    function ignore(event) {
        // マウスで押し直した操作と、キーボードの操作は通す。
        if (!event.detail || (event.detail === 1 && !touched)) return;
        if (Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) > 30) return;
        event.preventDefault();
        event.stopPropagation();
    }
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("click", ignore, true);
    setTimeout(() => {
        document.removeEventListener("pointerdown", press, true);
        document.removeEventListener("click", ignore, true);
    }, 500);
}

function createKidsCardView(onLeave, actions) {
    const sheet = document.querySelector(".trial-sheet");
    if (!sheet.querySelector(".trial-meta")) sheet.innerHTML = `
        <div class="trial-meta">
            <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14 17.5a8 8 0 0 1-5.5.3L4 20l1.2-4A7.5 7.5 0 1 1 18 9"/>
                <path d="M21.7 15.8a5.3 5.3 0 0 1-1 3.1l.8 3-3.2-1.3a5.3 5.3 0 1 1 3.4-4.8Z"/>
            </svg>
            <span id="topic"></span>
            <span id="count"></span>
        </div>`;
    sheet.insertAdjacentHTML("beforeend", `
        <div class="trial-card">
            <p id="scene"></p>
            <p id="question" data-phrases></p>
            <details id="original" hidden>
                <summary data-reading>もとのカードを見る</summary>
                <p></p><p></p>
            </details>
        </div>
        <div class="kids-tools">
            <button type="button" id="more" aria-controls="trial-hint" aria-expanded="false">
                <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-8-8v16"/></svg>
                <span></span>
            </button>
        </div>
        <div id="trial-hint" hidden><p></p></div>`);
    if (actions) actions.prepend(sheet.querySelector(".kids-tools"));
    const speaker = document.querySelector("#speaker");
    const nextLabel = document.querySelector("#next span");
    const more = document.querySelector("#more");
    const hint = document.querySelector("#trial-hint");
    const original = document.querySelector("#original");
    const confirmStop = document.querySelector("#confirm-stop");

    function showHint(open) {
        hint.hidden = !open;
        more.setAttribute("aria-expanded", String(open));
        if (open) more.setAttribute("aria-describedby", hint.id);
        else more.removeAttribute("aria-describedby");
    }

    function show({ title, card, count, action, moreLabel = "もっと話す" }) {
        showHint(false);
        setKidsText(speaker, title);
        setKidsText(document.querySelector("#topic"), card.topic);
        document.querySelector("#count").textContent = count;
        setKidsText(document.querySelector("#scene"), card.scene);
        setKidsText(document.querySelector("#question"), card.question);
        original.open = false;
        original.hidden = !card.original;
        if (card.original) {
            const [scene, question] = original.querySelectorAll("p");
            setKidsText(scene, card.original.scene);
            setKidsText(question, card.original.question);
        }
        setKidsText(hint.querySelector("p"), card.more);
        setKidsText(more.querySelector("span"), moreLabel);
        setKidsText(nextLabel, action);
        speaker.focus({ preventScroll: true });
        window.scrollTo(0, 0);
    }

    function askStop() {
        confirmStop.showModal();
    }

    document.querySelector("#stop").addEventListener("click", askStop);
    document.querySelector("#keep").addEventListener("click", () => confirmStop.close());
    document.querySelector("#leave").addEventListener("click", () => {
        confirmStop.close();
        onLeave();
    });
    more.addEventListener("click", () => showHint(hint.hidden));
    // 規約の全文は別のタブで開き、今のカードや話す順番をそのまま残す。
    const terms = document.querySelector("main footer a");
    const rules = document.createElement("dialog");
    rules.id = "kids-rules";
    rules.setAttribute("aria-labelledby", "rules-title");
    rules.innerHTML = `
        <h2 id="rules-title">つかうときのやくそく</h2>
        <p data-reading>${actions ? "話したくないときは、聞くだけでもいいよ。" : "話したくないときは、パスしていいよ。"}</p>
        <p data-reading>ちがう考えも、さいごまで聞こう。</p>
        <a target="_blank" rel="noopener">おうちの人・先生へ（利用規約）</a>
        <form method="dialog"><button class="start-button" autofocus></button></form>`;
    rules.querySelector("a").href = terms.href;
    terms.closest("main").append(rules);
    terms.setAttribute("aria-haspopup", "dialog");
    terms.addEventListener("click", event => {
        event.preventDefault();
        rules.querySelector("button").textContent = document.querySelector("#play").hidden ? "もどる" : "カードにもどる";
        rules.showModal();
    });
    document.querySelectorAll("[data-reading]").forEach(element => {
        setKidsText(element, element.textContent);
    });
    // 表示設定だけを端末に残す。家庭用と学校用で同じ設定を使う。
    const furigana = document.querySelector("#furigana");
    const furiganaKey = "omoi-kids-furigana";
    try {
        furigana.checked = localStorage.getItem(furiganaKey) !== "off";
    } catch {
        // 保存できない端末では、毎回ふりがなを表示して始める。
    }
    furigana.addEventListener("change", () => {
        try {
            localStorage.setItem(furiganaKey, furigana.checked ? "on" : "off");
        } catch {
            // 保存できなくても、この画面での切り替えは使える。
        }
    });
    document.querySelector("#reading-setting").hidden = false;
    return { show, askStop };
}
