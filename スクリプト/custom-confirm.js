const sessionToken = new URLSearchParams(window.location.search).get("session");

const errorBox = document.getElementById("customConfirmError");
const errorText = document.getElementById("customConfirmErrorText");
const labelList = document.getElementById("confirmLabelList");
const labelCountEl = document.getElementById("confirmLabelCount");
const questionList = document.getElementById("confirmQuestionList");
const excludedList = document.getElementById("confirmExcludedList");
const excludedCountEl = document.getElementById("confirmExcludedCount");
const excludedSection = document.getElementById("confirmExcludedSection");
const questionCountEl = document.getElementById("confirmQuestionCount");
const totalElement = document.getElementById("confirmTotal");
const breakdownElement = document.getElementById("confirmBreakdown");
const startButton = document.getElementById("confirmStartButton");
const editLink = document.getElementById("confirmEditLink");
const shareButton = document.getElementById("confirmShareButton");
const shareStatus = document.getElementById("confirmShareStatus");

let labelsById = new Map();
let questionsById = new Map();
let questionsByLabel = new Map();
let selection = null;
const expandedLabels = new Set();

function showError(message) {
    document.querySelector(".confirm-controls").hidden = true;
    errorBox.hidden = false;
    if (errorText) errorText.textContent = message;
    if (startButton) startButton.disabled = true;
    if (shareButton) shareButton.disabled = true;
}

function hideError() {
    if (errorBox) errorBox.hidden = true;
}

function redirect(url) {
    window.location.href = url.toString();
}

function labelName(labelId) {
    return labelsById.get(labelId)?.name ?? labelId;
}

function persist() {
    if (!selection || !window.OmoiProgress?.writeSelection) return;
    window.OmoiProgress.writeSelection(selection);
}

function hasQuestionDetail(question) {
    if (!question) return false;
    const detailText = typeof question.detail === "string"
        ? question.detail
        : question.detail && typeof question.detail === "object" && typeof question.detail.text === "string"
            ? question.detail.text
            : "";
    return Boolean(question.scenario) ||
        (Array.isArray(question.summaryBlocks) && question.summaryBlocks.length > 0) ||
        Boolean(question.summary && question.summary !== question.question) ||
        detailText !== "" ||
        (Array.isArray(question.hints) && question.hints.length > 0) ||
        (Array.isArray(question.terms) && question.terms.length > 0);
}

// 用語は "用語: 説明" の文字列と {term, definition} の両方を受け取る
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

// 削除のたびに画面全体を作り直すため、フォーカスが外れた要素があると
// ブラウザによってはスクロール位置が先頭に戻ってしまう。位置とフォーカスを保つ。
function rerenderPreservingView(mutate, afterRender) {
    const scroller = document.querySelector(".confirm-selection");
    const listPosition = scroller.scrollTop;
    const scrollPosition = window.scrollY;
    if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
    }
    mutate();
    persist();
    render();
    if (typeof afterRender === "function") afterRender();
    scroller.scrollTop = listPosition;
    window.scrollTo(0, scrollPosition);
}

function focusNth(container, selector, index) {
    if (!container) return;
    const targets = [...container.querySelectorAll(selector)];
    if (targets.length === 0) {
        const fallback = container.closest(".confirm-category-card")?.querySelector(".confirm-toggle") || editLink;
        fallback.focus({ preventScroll: true });
        return;
    }
    const target = targets[Math.max(0, Math.min(index, targets.length - 1))];
    target.focus({ preventScroll: true });
}

function renderDetail(container, question) {
    if (!container) return;
    container.replaceChildren();

    const summaryBlocks = Array.isArray(question.summaryBlocks) ? question.summaryBlocks : [];
    const detailText = typeof question.detail === "string"
        ? question.detail
        : question.detail && typeof question.detail === "object" && typeof question.detail.text === "string"
            ? question.detail.text
            : "";
    const sources = question.detail && typeof question.detail === "object" && Array.isArray(question.detail.sources)
        ? question.detail.sources.filter(source => source && typeof source === "object")
        : [];
    const terms = Array.isArray(question.terms) ? question.terms.map(termParts).filter(Boolean) : [];

    const hasDetail = Boolean(question.scenario) || summaryBlocks.length > 0 ||
        Boolean(question.summary && question.summary !== question.question) ||
        detailText !== "" || sources.length > 0 ||
        (Array.isArray(question.hints) && question.hints.length > 0) || terms.length > 0;

    if (!hasDetail) {
        const note = document.createElement("p");
        note.className = "confirm-nested-detail-empty";
        note.textContent = "詳細情報はありません。";
        container.append(note);
        return;
    }

    if (question.scenario) {
        const block = document.createElement("div");
        block.className = "confirm-nested-detail-block";
        const heading = document.createElement("strong");
        heading.textContent = "背景";
        const body = document.createElement("p");
        body.textContent = question.scenario;
        block.append(heading, body);
        container.append(block);
    }
    if (summaryBlocks.length > 0) {
        const block = document.createElement("div");
        block.className = "confirm-nested-detail-block";
        const heading = document.createElement("strong");
        heading.textContent = "要点";
        block.append(heading);
        for (const summaryBlock of summaryBlocks) {
            if (summaryBlock?.type === "text" && typeof summaryBlock.text === "string") {
                const body = document.createElement("p");
                body.textContent = summaryBlock.text;
                block.append(body);
            } else if (summaryBlock?.type === "bullets" && Array.isArray(summaryBlock.items)) {
                const list = document.createElement("ul");
                for (const item of summaryBlock.items) {
                    if (!item || typeof item !== "object") continue;
                    const li = document.createElement("li");
                    if (typeof item.label === "string" && item.label) {
                        const label = document.createElement("strong");
                        label.textContent = `${item.label}：`;
                        li.append(label);
                    }
                    if (typeof item.text === "string") li.append(document.createTextNode(item.text));
                    list.append(li);
                }
                block.append(list);
            }
        }
        container.append(block);
    } else if (question.summary && question.summary !== question.question) {
        const block = document.createElement("div");
        block.className = "confirm-nested-detail-block";
        const heading = document.createElement("strong");
        heading.textContent = "要点";
        const body = document.createElement("p");
        body.textContent = question.summary;
        block.append(heading, body);
        container.append(block);
    }
    if (Array.isArray(question.hints) && question.hints.length > 0) {
        const block = document.createElement("div");
        block.className = "confirm-nested-detail-block";
        const heading = document.createElement("strong");
        heading.textContent = "ヒント";
        const list = document.createElement("ul");
        for (const hint of question.hints) {
            const li = document.createElement("li");
            li.textContent = hint;
            list.append(li);
        }
        block.append(heading, list);
        container.append(block);
    }
    if (terms.length > 0) {
        const block = document.createElement("div");
        block.className = "confirm-nested-detail-block";
        const heading = document.createElement("strong");
        heading.textContent = "用語";
        const list = document.createElement("dl");
        for (const term of terms) {
            if (term.term) {
                const dt = document.createElement("dt");
                dt.textContent = term.term;
                list.append(dt);
            }
            if (term.definition) {
                const dd = document.createElement("dd");
                dd.textContent = term.definition;
                list.append(dd);
            }
        }
        block.append(heading, list);
        container.append(block);
    }
    if (detailText !== "" || sources.length > 0) {
        const block = document.createElement("div");
        block.className = "confirm-nested-detail-block";
        const heading = document.createElement("strong");
        heading.textContent = "背景説明";
        block.append(heading);
        if (detailText !== "") {
            const body = document.createElement("p");
            body.textContent = detailText;
            block.append(body);
        }
        if (sources.length > 0) {
            const list = document.createElement("ul");
            for (const source of sources) {
                const title = typeof source.title === "string" ? source.title : "";
                const url = typeof source.url === "string" ? source.url : "";
                const li = document.createElement("li");
                if (/^https?:\/\//i.test(url)) {
                    const anchor = document.createElement("a");
                    anchor.href = url;
                    anchor.target = "_blank";
                    anchor.rel = "noopener noreferrer";
                    anchor.textContent = title || url;
                    li.append(anchor);
                } else if (title) {
                    li.textContent = title;
                }
                if (li.childNodes.length > 0) list.append(li);
            }
            block.append(list);
        }
        container.append(block);
    }
}

function selectedQuestions() {
    if (!selection) return [];
    return window.OmoiShare.customQuestionPool(
        [...questionsById.values()], selection.labels, selection.ids, selection.excludedIds
    );
}

function removeQuestion(id) {
    selection.ids = selection.ids.filter(value => value !== id);
    const question = questionsById.get(id);
    if (question?.labels.some(label => selection.labels.includes(label)) && !selection.excludedIds.includes(id)) {
        selection.excludedIds.push(id);
    }
}

function actionButton(className, label, text = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", label);
    button.textContent = text;
    return button;
}

function questionItem(question, kind, list) {
    const nested = kind === "category";
    const excluded = kind === "excluded";
    const item = document.createElement("li");
    const row = document.createElement("div");
    row.className = "confirm-item-row";
    const text = document.createElement("span");
    text.textContent = question.question;
    row.append(text);
    item.append(row);

    if (!excluded && hasQuestionDetail(question)) {
        const detail = document.createElement("div");
        detail.className = "confirm-nested-detail";
        detail.hidden = true;
        const info = actionButton("confirm-info", "「" + question.question + "」の詳細を見る", "詳細");
        info.setAttribute("aria-expanded", "false");
        info.addEventListener("click", () => {
            if (!detail.hasChildNodes()) renderDetail(detail, question);
            detail.hidden = !detail.hidden;
            info.setAttribute("aria-expanded", String(!detail.hidden));
            info.textContent = detail.hidden ? "詳細" : "閉じる";
            info.setAttribute("aria-label", "「" + question.question + "」の詳細を" + (detail.hidden ? "見る" : "閉じる"));
        });
        row.append(info);
        item.append(detail);
    }

    const className = nested ? "confirm-nested-remove" : "confirm-remove";
    const action = excluded
        ? actionButton(className, "除外を解除する", "戻す")
        : actionButton(className, "「" + question.question + "」を選択から外す");
    action.addEventListener("click", () => {
        const index = [...list.children].indexOf(item);
        const toggle = list.closest(".confirm-category-card")?.querySelector(".confirm-toggle");
        rerenderPreservingView(() => {
            if (excluded) selection.excludedIds = selection.excludedIds.filter(id => id !== question.id);
            else removeQuestion(question.id);
        }, () => {
            const newList = toggle ? document.getElementById(toggle.getAttribute("aria-controls")) : list;
            focusNth(newList, "." + className, index);
        });
    });
    row.append(action);
    return item;
}

function categoryCard(labelId, index, questions) {
    const card = document.createElement("div");
    card.className = "confirm-category-card";
    card.dataset.labelId = labelId;
    const head = document.createElement("div");
    head.className = "confirm-category-head";
    const title = labelName(labelId);
    const toggle = actionButton("confirm-toggle", title + "の問い " + questions.length + "問");
    const name = document.createElement("span");
    name.textContent = title;
    const meta = document.createElement("span");
    meta.className = "confirm-category-meta";
    meta.textContent = questions.length + "問";
    toggle.append(name, meta);

    const remove = actionButton("confirm-remove", title + "を選択から外す");
    remove.addEventListener("click", () => {
        rerenderPreservingView(() => {
            expandedLabels.delete(labelId);
            selection.labels = selection.labels.filter(id => id !== labelId);
            selection.excludedIds = selection.excludedIds.filter(id =>
                questionsById.get(id)?.labels.some(label => selection.labels.includes(label)));
        }, () => focusNth(labelList, ".confirm-category-head .confirm-remove", index));
    });
    head.append(toggle, remove);
    const list = document.createElement("ul");
    list.id = "confirm-category-" + index;
    list.className = "confirm-nested-list";
    toggle.setAttribute("aria-controls", list.id);
    function setOpen(open) {
        list.hidden = !open;
        toggle.setAttribute("aria-expanded", String(open));
        if (!open || list.hasChildNodes()) return;
        if (!questions.length) {
            const empty = document.createElement("li");
            empty.textContent = "このカテゴリーの問いはすべて除外されています。";
            list.append(empty);
        }
        for (const q of questions) list.append(questionItem(q, "category", list));
    }
    setOpen(expandedLabels.has(labelId));
    toggle.addEventListener("click", () => {
        if (list.hidden) expandedLabels.add(labelId);
        else expandedLabels.delete(labelId);
        setOpen(list.hidden);
    });
    card.append(head, list);
    return card;
}

function render() {
    const pool = selectedQuestions();
    const excluded = new Set(selection.excludedIds);
    const individual = selection.ids.filter(id => !excluded.has(id) && questionsById.has(id));
    const omitted = selection.excludedIds.filter(id => questionsById.has(id));

    labelCountEl.textContent = selection.labels.length + "件";
    document.getElementById("confirmLabels").hidden = !selection.labels.length;
    labelList.replaceChildren();
    let listed = individual.length;
    selection.labels.forEach((labelId, index) => {
        const questions = (questionsByLabel.get(labelId) ?? []).filter(q => !excluded.has(q.id));
        listed += questions.length;
        labelList.append(categoryCard(labelId, index, questions));
    });

    questionCountEl.textContent = individual.length + "問";
    document.getElementById("confirmQuestions").hidden = !individual.length;
    questionList.replaceChildren(...individual.map(id => questionItem(questionsById.get(id), "individual", questionList)));
    excludedCountEl.textContent = omitted.length + "問";
    excludedSection.hidden = !omitted.length;
    excludedList.replaceChildren(...omitted.map(id => questionItem(questionsById.get(id), "excluded", excludedList)));

    // 共有・開始と同じ重複除外済みの集合から、話の深さ別の内訳も数える。
    totalElement.textContent = pool.length + "問";
    document.getElementById("confirmOverlap").hidden = listed <= pool.length;
    document.getElementById("confirmEmpty").hidden = pool.length > 0 || omitted.length > 0;
    breakdownElement.hidden = !pool.length;
    const counts = [0, 0, 0];
    for (const q of pool) counts[q.level - 2]++;
    ["lowCount", "midCount", "highCount"].forEach((id, i) => {
        document.getElementById(id).textContent = counts[i] + "問";
    });
    startButton.disabled = shareButton.disabled = !pool.length;
}

function buildShareUrl() {
    if (!selection) return null;
    const url = new URL("../対話/question.html", window.location.href);
    url.search = "";
    url.searchParams.set("mode", "custom");
    url.searchParams.set("v", "1");

    const indices = selectedQuestions().map(question => question.index);
    if (!indices.length || !indices.every(Number.isInteger)) return null;
    const payload = window.OmoiShare.encodeSharePayload(indices);
    if (!payload) return null;
    url.searchParams.set("sel", payload);
    return url.href;
}

function load() {
    if (!sessionToken) {
        showError("選択内容が見つかりませんでした。選択画面からやり直してください。");
        return;
    }
    if (!window.OmoiProgress?.readSelection) {
        showError("この環境では選択内容を読み取れません。");
        return;
    }
    selection = window.OmoiProgress.readSelection(sessionToken);
    if (editLink && sessionToken) {
        editLink.href = "custom-select.html?edit=1&session=" + encodeURIComponent(sessionToken);
    }
    if (!selection) {
        showError("選択内容が見つかりませんでした。選択画面からやり直してください。");
        return;
    }
    selection.excludedIds ??= [];
    liveCheckbox.checked = selection.live === true;

    Promise.all([
        fetch("../../データ/索引/labels.json"),
        fetch("../../データ/索引/questions-index.json"),
        fetch("../../データ/索引/question-details-index.json")
    ])
        .then(responses => {
            if (!responses[0].ok || !responses[1].ok || !responses[2].ok) throw new Error("load failed");
            return Promise.all([responses[0].json(), responses[1].json().then(window.OmoiPublished?.index), responses[2].json()]);
        })
        .then(([labelsDocument, indexDocument, detailsDocument]) => {
            for (const label of labelsDocument.labels ?? []) {
                labelsById.set(label.id, label);
            }
            const detailsById = new Map();
            for (const detail of detailsDocument.questions ?? []) {
                if (detail && typeof detail.id === "string") detailsById.set(detail.id, detail);
            }
            for (const question of indexDocument.questions ?? []) {
                const detail = detailsById.get(question.id);
                if (detail) {
                    question.summaryBlocks = Array.isArray(detail.summaryBlocks) ? detail.summaryBlocks : [];
                    question.detail = detail.detail ?? null;
                }
                questionsById.set(question.id, question);
                for (const labelId of question.labels ?? []) {
                    if (!questionsByLabel.has(labelId)) questionsByLabel.set(labelId, []);
                    questionsByLabel.get(labelId).push(question);
                }
            }
            hideError();
            render();
        })
        .catch(error => {
            console.error("Omoi: 選択内容の読み込みに失敗しました。", error);
            showError("選択内容の読み込みに失敗しました。");
        });
}

const liveCheckbox = document.getElementById("liveMode");

liveCheckbox.addEventListener("change", () => {
    if (!selection) return;
    selection.live = liveCheckbox.checked;
    persist();
});

async function collectLiveCards() {
    return window.OmoiLive.cardsForIds(selectedQuestions().map(question => question.id));
}

if (startButton) {
    startButton.addEventListener("click", function () {
        if (startButton.disabled || !selection) return;
        if (liveCheckbox && liveCheckbox.checked) {
            // ルーム投入時にシャッフルされる
            window.OmoiLive.startLiveMode(startButton, collectLiveCards());
            return;
        }
        const url = new URL("../対話/question.html", window.location.href);
        url.searchParams.set("mode", "custom");
        url.searchParams.set("session", sessionToken);
        redirect(url);
    });
}

let shareTimer;
function showShareStatus(message) {
    clearTimeout(shareTimer);
    shareStatus.textContent = message;
    shareTimer = setTimeout(() => { shareStatus.textContent = ""; }, 3500);
}

if (shareButton) {
    shareButton.addEventListener("click", async function () {
        const url = buildShareUrl();
        if (!url) {
            showShareStatus("この選択を共有できません。内容を確認してください。");
            return;
        }
        shareStatus.textContent = "";
        try {
            if (typeof navigator.share === "function") {
                await navigator.share({
                    title: "Omoi｜質問カード",
                    text: "カスタムモードの選択",
                    url
                });
                showShareStatus("共有しました");
                return;
            }
        } catch (error) {
            if (error?.name === "AbortError") return;
        }
        try {
            await navigator.clipboard.writeText(url);
            showShareStatus("リンクをコピーしました");
        } catch (error) {
            window.prompt("このURLをコピーしてください。", url);
        }
    });
}

load();
