const printSheets = document.getElementById("printSheets");
const printStatus = document.getElementById("printStatus");
const printOverflowWarning = document.getElementById("printOverflowWarning");
const printButton = document.getElementById("printButton");
const cardSizeSelect = document.getElementById("cardSize");
const printPageOrientation = document.getElementById("printPageOrientation");
const fullOrientationSelect = document.getElementById("fullOrientation");
const fullOrientationOption = document.getElementById("fullOrientationOption");
const halfOrientationSelect = document.getElementById("halfOrientation");
const halfOrientationOption = document.getElementById("halfOrientationOption");
const largeModeOption = document.getElementById("largeModeOption");
const optLarge = document.getElementById("optLarge");
const STORAGE_KEY = "omoi-print-selection";

const optQuestion = document.getElementById("optQuestion");
const optScenario = document.getElementById("optScenario");
const optPicture = document.getElementById("optPicture");
const optDetail = document.getElementById("optDetail");
const optHints = document.getElementById("optHints");
const optTerms = document.getElementById("optTerms");
const optId = document.getElementById("optId");

const levelNames = { 2: "低", 3: "中", 4: "高" };
const layouts = {
    compact: { cardsPerPage: 4, orientation: "portrait", width: 210, height: 297 },
    half: { cardsPerPage: 2, orientation: "landscape", width: 297, height: 210 },
    full: { cardsPerPage: 1, orientation: "portrait", width: 210, height: 297 }
};

let questions = [];
const selectedIds = readSelection();
// 戻り先にもこの印刷画面の固定セットを渡す。他のタブが保存した選択を使わない。
// 大きなセットや空セットもHTTPリクエストに含めない。
const backUrl = new URL("../データベース/database.html", window.location.href);
if (new URLSearchParams(window.location.search).get("from") === "teacher") {
    backUrl.searchParams.set("from", "teacher");
}
backUrl.hash = new URLSearchParams({ printIds: selectedIds.join(",") }).toString();
document.getElementById("printCardsBackLink").href = backUrl.href;
let questionDetails = null;
let questionDetailsPromise = null;
let detailFailed = false;

function readSelection() {
    const ids = new URLSearchParams(location.hash.slice(1)).get("printIds");
    if (ids !== null) {
        const snapshot = [...new Set(ids.split(",").filter(Boolean))];
        // Preserve this preview on reload without changing the normal share URL.
        try {
            history.replaceState({ ...history.state, printIds: snapshot }, "", location.pathname + location.search);
        } catch (e) {
            // 履歴を保存できない場合も、URLの固定セットはそのまま使える。
        }
        return snapshot;
    }
    if (Array.isArray(history.state?.printIds)) return history.state.printIds;
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        return Array.isArray(saved) ? saved : [];
    } catch (e) { return []; }
}

async function loadData() {
    const indexDoc = await fetch("../../データ/索引/questions-index.json").then(r => r.json()).then(window.OmoiPublished?.index);
    questions = [...(indexDoc.questions ?? []), ...kidsQuestions];
    render();
}

function loadQuestionDetails() {
    if (questionDetails) return Promise.resolve();
    if (!questionDetailsPromise) {
        questionDetailsPromise = fetch("../../データ/索引/question-details-index.json")
            .then(response => {
                if (!response.ok) throw new Error(`Question detail request failed (${response.status}).`);
                return response.json();
            })
            .then(detailIndex => {
                if (!Array.isArray(detailIndex.questions)) {
                    throw new Error("Question detail index data is invalid.");
                }
                questionDetails = new Map(detailIndex.questions.map(question => [question.id, question]));
            })
            .catch(error => {
                questionDetailsPromise = null;
                throw error;
            });
    }
    return questionDetailsPromise;
}

function appendLabel(parent, text) {
    const label = document.createElement("p");
    label.className = "print-card-label";
    label.textContent = text;
    parent.append(label);
}

function termParts(term) {
    if (typeof term === "string") {
        const separator = term.indexOf(":");
        return separator > 0
            ? { term: term.slice(0, separator).trim(), definition: term.slice(separator + 1).trim() }
            : { term: "", definition: term.trim() };
    }
    if (!term || typeof term !== "object") return null;
    const name = typeof term.term === "string" ? term.term.trim() : "";
    const definition = typeof term.definition === "string" ? term.definition.trim() : "";
    return name || definition ? { term: name, definition } : null;
}

function getActiveLayout() {
    const layout = layouts[cardSizeSelect.value];
    if (cardSizeSelect.value !== "full" && cardSizeSelect.value !== "half") return layout;

    const orientation = cardSizeSelect.value === "full"
        ? fullOrientationSelect.value
        : halfOrientationSelect.value;
    return {
        ...layout,
        orientation,
        width: orientation === "landscape" ? 297 : 210,
        height: orientation === "landscape" ? 210 : 297
    };
}

function buildCard(q) {
    const card = document.createElement("article");
    card.className = "print-card";
    function setCopy(element, text) {
        if (q.kids) appendKidsText(element, text);
        else element.textContent = text;
    }

    const header = document.createElement("header");
    header.className = "print-card-header";
    const brand = document.createElement("span");
    brand.className = "print-card-brand";
    brand.textContent = "Omoi";
    if (q.kids) {
        const kids = document.createElement("span");
        kids.className = "print-card-kids";
        kids.textContent = "Kids";
        brand.append(" ", kids);
    }
    header.append(brand);

    const meta = document.createElement("span");
    meta.className = "print-card-meta";
    setCopy(meta, [
        q.kids ? `${q.kids.number}　${q.kids.topic}` : levelNames[q.level] ?? q.level,
        optId.checked ? q.id : ""
    ].filter(Boolean).join(" ・ "));
    header.append(meta);
    card.append(header);

    const content = document.createElement("div");
    content.className = "print-card-content";

    if (optPicture.checked && q.kids) {
        const picture = document.createElement("img");
        picture.className = "print-card-picture";
        picture.alt = "";
        picture.src = `../../school/kids/illustrations/${q.kids.number}.webp`;
        content.append(picture);
    }

    if (optScenario.checked && q.scenario) {
        const scenarioBlock = document.createElement("section");
        scenarioBlock.className = "print-card-scenario";
        appendLabel(scenarioBlock, q.kids ? "ばめん" : "こんな場面を想像してください");
        const scenarioText = document.createElement("p");
        scenarioText.className = "print-card-copy";
        setCopy(scenarioText, q.scenario);
        scenarioBlock.append(scenarioText);
        content.append(scenarioBlock);
    }

    if (optQuestion.checked) {
        const question = document.createElement("p");
        question.className = "print-card-question";
        setCopy(question, q.question || "");
        content.append(question);
    }

    const questionDetail = questionDetails?.get(q.id)?.detail;
    if (optDetail.checked && questionDetail?.text) {
        const detail = document.createElement("section");
        detail.className = "print-card-extra print-card-detail";
        appendLabel(detail, "背景説明");
        const detailText = document.createElement("p");
        detailText.className = "print-card-copy";
        detailText.textContent = questionDetail.text;
        detail.append(detailText);
        content.append(detail);
    }

    if (optHints.checked && q.kids) {
        for (const [title, text] of q.kidsDetails) {
            const section = document.createElement("section");
            section.className = "print-card-extra print-card-hints";
            const heading = document.createElement("p");
            heading.className = "print-card-label";
            appendKidsText(heading, title);
            const copy = document.createElement("p");
            copy.className = "print-card-copy";
            appendKidsText(copy, text);
            section.append(heading, copy);
            content.append(section);
        }
    } else if (optHints.checked && Array.isArray(q.hints) && q.hints.length > 0) {
        const hints = document.createElement("section");
        hints.className = "print-card-extra print-card-hints";
        appendLabel(hints, "会話のヒント");
        const list = document.createElement("ul");
        list.className = "print-card-copy";
        q.hints.forEach(hint => {
            const item = document.createElement("li");
            item.textContent = hint;
            list.append(item);
        });
        hints.append(list);
        content.append(hints);
    }

    if (optTerms.checked && Array.isArray(q.terms) && q.terms.length > 0) {
        const terms = document.createElement("section");
        terms.className = "print-card-extra";
        appendLabel(terms, "用語");
        const list = document.createElement("dl");
        list.className = "print-card-copy print-card-terms";
        q.terms.map(termParts).filter(Boolean).forEach(term => {
            if (term.term) {
                const name = document.createElement("dt");
                name.textContent = term.term;
                list.append(name);
            }
            const definition = document.createElement("dd");
            definition.textContent = term.definition;
            list.append(definition);
        });
        terms.append(list);
        content.append(terms);
    }

    card.append(content);

    const footer = document.createElement("footer");
    footer.className = "print-card-footer";
    footer.textContent = "原作：VIUK-Light · omoi.viuk-light.org";
    card.append(footer);

    return card;
}

function updatePreviewScale() {
    const layout = getActiveLayout();
    const pageWidth = layout.width * (96 / 25.4);
    const scale = Math.min(1, printSheets.clientWidth / pageWidth);

    printSheets.style.setProperty("--print-page-width", `${layout.width}mm`);
    printSheets.querySelectorAll(".print-page-frame").forEach(frame => {
        frame.style.width = `${pageWidth * scale}px`;
        frame.style.height = `${layout.height * (96 / 25.4) * scale}px`;
        frame.style.setProperty("--preview-scale", scale);
    });
}

function render() {
    const chosen = selectedIds.map(id => questions.find(q => q.id === id)).filter(Boolean);
    const cardSize = cardSizeSelect.value;
    const layout = getActiveLayout();
    const cardsPerPage = layout.cardsPerPage;
    fullOrientationOption.hidden = cardSize !== "full";
    halfOrientationOption.hidden = cardSize !== "half";
    document.getElementById("pictureOption").hidden = !chosen.some(q => q.kids);
    largeModeOption.hidden = cardSize !== "full" && cardSize !== "half";
    printPageOrientation.textContent = `@page { size: A4 ${layout.orientation}; margin: 0; }`;
    const pageCount = Math.ceil(chosen.length / cardsPerPage);
    printSheets.replaceChildren();

    for (let offset = 0; offset < chosen.length; offset += cardsPerPage) {
        const frame = document.createElement("div");
        frame.className = "print-page-frame";
        frame.dataset.cardSize = cardSize;
        const page = document.createElement("section");
        page.className = "print-page";
        page.dataset.cardSize = cardSize;
        page.dataset.orientation = layout.orientation;
        page.classList.toggle("print-page-large", (cardSize === "full" || cardSize === "half") && optLarge.checked);
        page.setAttribute("aria-label", `印刷ページ ${Math.floor(offset / cardsPerPage) + 1}`);
        const grid = document.createElement("div");
        grid.className = "print-page-grid";
        chosen.slice(offset, offset + cardsPerPage).forEach(q => grid.append(buildCard(q)));
        page.append(grid);
        frame.append(page);
        printSheets.append(frame);
    }

    updatePreviewScale();
    fitPrintCards();
    if (optDetail.checked && !questionDetails) {
        printButton.disabled = true;
        printStatus.textContent = detailFailed
            ? "背景説明の読み込みに失敗しました。チェックを外すと背景説明なしで印刷できます。再度チェックすると再読み込みします。"
            : "背景説明を読み込み中…";
        return;
    }
    printButton.disabled = chosen.length === 0;
    printStatus.textContent = chosen.length === 0
        ? "印刷する問いが選択されていません。データベースに戻って選択してください。"
        : `${chosen.length}問を${pageCount}ページ（1ページ${cardsPerPage}枚）に印刷します`;
}

function contentOverflows(content) {
    return content.scrollHeight > content.clientHeight || content.scrollWidth > content.clientWidth;
}

function fitPrintCards() {
    const contents = Array.from(printSheets.querySelectorAll(".print-card-content"));
    for (const card of printSheets.querySelectorAll(".print-card[data-fit]")) {
        delete card.dataset.fit;
    }
    const pictures = Array.from(printSheets.querySelectorAll(".print-card-picture"));
    for (const picture of pictures) picture.hidden = false;
    if (cardSizeSelect.value === "full" && optLarge.checked) {
        // A full sheet holds one card. Recheck at the requested size before adjusting each sheet.
        for (const page of printSheets.querySelectorAll(".print-page")) {
            page.classList.add("print-page-large");
            page.classList.remove("print-page-tight");
        }
        const oversizedContents = contents.filter(contentOverflows);
        for (const content of oversizedContents) {
            content.closest(".print-page").classList.add("print-page-tight");
        }
        for (const content of oversizedContents.filter(contentOverflows)) {
            content.closest(".print-page").classList.remove("print-page-large", "print-page-tight");
        }
    }
    // 同じ用紙の短いカードはそのままにし、段階ごとに全件の計測と更新を分ける。
    let overflowing = contents.filter(contentOverflows);
    for (const fit of ["tight", "smaller", "dense", "minimum", "continuous"]) {
        if (!overflowing.length) break;
        for (const content of overflowing) {
            content.closest(".print-card").dataset.fit = fit;
        }
        overflowing = overflowing.filter(contentOverflows);
    }
    // 絵は文の残りの高さに入れる。小さすぎて見えないカードでは出さない。
    const unreadable = pictures.filter(picture => picture.clientHeight < 45);
    for (const picture of unreadable) picture.hidden = true;
    printOverflowWarning.hidden = overflowing.length === 0;
}

if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(updatePreviewScale).observe(printSheets);
} else {
    window.addEventListener("resize", updatePreviewScale);
}

[optQuestion, optScenario, optPicture, optHints, optTerms, optId, optLarge, cardSizeSelect, fullOrientationSelect, halfOrientationSelect].forEach(el => {
    if (el) el.addEventListener("change", render);
});
if (optDetail) optDetail.addEventListener("change", async () => {
    detailFailed = false;
    render();
    if (!optDetail.checked || questionDetails) return;
    try {
        await loadQuestionDetails();
    } catch (error) {
        detailFailed = true;
        console.error(error);
    }
    if (optDetail.checked) render();
});
if (printButton) printButton.addEventListener("click", async () => {
    if (printButton.disabled) return;
    // 絵の読み込みが終わる前に、空白のまま印刷しない。
    await Promise.allSettled(Array.from(printSheets.querySelectorAll("img"), picture => picture.decode()));
    window.print();
});
window.addEventListener("beforeprint", fitPrintCards);
document.fonts?.addEventListener("loadingdone", fitPrintCards);

loadData().catch(err => {
    printStatus.textContent = "読み込みに失敗しました。";
    console.error(err);
});
