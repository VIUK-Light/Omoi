(() => {
    const params = new URLSearchParams(window.location.search);
    const backLink = document.getElementById("backLink");
    const printButton = document.getElementById("printButton");
    const includeHelpers = document.getElementById("includeHelpers");
    const worksheetPage = document.getElementById("worksheetPage");
    const worksheetOptions = document.getElementById("worksheetOptions");
    const useColor = document.getElementById("useColor");
    const showCategory = document.getElementById("showCategory");
    const showHeavy = document.getElementById("showHeavy");
    const heavyOption = document.getElementById("heavyOption");
    const helpersOption = document.getElementById("helpersOption");
    const worksheetMeta = document.getElementById("worksheetMeta");
    const worksheetNote = document.getElementById("worksheetNote");
    const worksheetError = document.getElementById("worksheetError");
    const worksheetList = document.getElementById("worksheetList");

    const levelNames = { 2: "低", 3: "中", 4: "高" };
    const answerLineCount = 4;

    let labelMetaById = new Map();

    const avoidHeavy = params.get("heavy") === "1" || params.get("heavy") === "true";
    let safeSelectionIds = null;

    const selectionIds = window.OmoiShare.parseOrderedDeckIds(
        window.OmoiShare.readOrderedDeckValue(params, window.location.hash)
    );

    function showError(message) {
        if (worksheetError) {
            worksheetError.hidden = false;
            worksheetError.textContent = message;
        }
        if (printButton) printButton.disabled = true;
        worksheetOptions.hidden = true;
    }

    // 確認画面との行き来や再読み込みでは設定を残し、別の機会には注意を付けた状態から始める。
    const OPTIONS_KEY = "omoi-worksheet-options";
    const savedOptions = [useColor, showCategory, showHeavy];

    function restoreOptions() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(OPTIONS_KEY)) ?? {};
            for (const input of savedOptions) {
                if (typeof saved[input.id] === "boolean") input.checked = saved[input.id];
            }
        } catch (error) {}
    }

    function applyOptions() {
        worksheetPage.classList.toggle("is-mono", !useColor.checked);
        worksheetPage.classList.toggle("hide-category", !showCategory.checked);
        worksheetPage.classList.toggle("hide-heavy", !showHeavy.checked);
        worksheetList?.classList.toggle("show-helpers", includeHelpers.checked);
    }

    function buildBackUrl() {
        const url = new URL("../選択/student-preview.html", window.location.href);
        url.search = "";
        url.searchParams.set("mode", "student");
        const role = params.get("role");
        if (role) url.searchParams.set("role", role);
        const purpose = params.get("purpose");
        if (role === "teacher" && ["live", "worksheet"].includes(purpose)) url.searchParams.set("purpose", purpose);
        for (const key of ["sel", "themes", "levels", "count", "heavy", "classroom", "pickerLevels", "draft"]) {
            const value = params.get(key);
            if (value) url.searchParams.set(key, value);
        }
        if (safeSelectionIds !== null) {
            url.searchParams.delete("sel");
            if (safeSelectionIds.length) window.OmoiShare.setOrderedDeckIds(url, safeSelectionIds);
            else url.searchParams.set("ids", "");
        } else {
            window.OmoiShare.setOrderedDeckIds(url, selectionIds);
            if (window.OmoiShare.readOrderedDeckValue(params, window.location.hash) === "") url.searchParams.set("ids", "");
        }
        return url.toString();
    }

    function resolveQuestions(allQuestions) {
        if (selectionIds.length > 0) {
            const byId = new Map(allQuestions.map(q => [q.id, q]));
            return selectionIds.map(id => byId.get(id)).filter(Boolean);
        }
        const indices = params.has("sel") && window.OmoiShare
            ? window.OmoiShare.decodeSharePayload(params.get("sel") || "")
            : [];
        const seen = new Set();
        const result = [];
        const byIndex = new Map(allQuestions.map(q => [q.index, q]));
        for (const index of indices) {
            const q = byIndex.get(index);
            if (!q || seen.has(q.id)) continue;
            seen.add(q.id);
            result.push(q);
        }
        return result;
    }

    function topicName(question) {
        const topics = (Array.isArray(question.labels) ? question.labels : [])
            .map(id => labelMetaById.get(id))
            .filter(meta => meta && meta.kind === "topic")
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        return topics[0]?.name ?? "";
    }

    function summaryText(summary) {
        if (typeof summary === "string") return summary.trim();
        if (!Array.isArray(summary)) return "";
        const parts = [];
        for (const block of summary) {
            if (typeof block === "string") {
                parts.push(block.trim());
            } else if (block?.type === "text" && typeof block.text === "string") {
                parts.push(block.text.trim());
            } else if (block?.type === "bullets" && Array.isArray(block.items)) {
                for (const item of block.items) {
                    if (!item) continue;
                    const text = typeof item === "string" ? item : item.text;
                    if (typeof text === "string" && text.trim()) parts.push(text.trim());
                }
            }
        }
        return parts.filter(Boolean).join("\n");
    }

    function termParts(term) {
        if (typeof term === "string") {
            const separator = term.indexOf(":");
            if (separator > 0) {
                return {
                    term: term.slice(0, separator).trim(),
                    definition: term.slice(separator + 1).trim()
                };
            }
            return { term: "", definition: term.trim() };
        }
        if (!term || typeof term !== "object") return null;
        const name = typeof term.term === "string" ? term.term.trim() : "";
        const definition = typeof term.definition === "string" ? term.definition.trim() : "";
        if (!name && !definition) return null;
        return { term: name, definition };
    }

    function helperSection(className, label, build) {
        const section = document.createElement("section");
        section.className = `worksheet-helper ${className}`;
        const heading = document.createElement("p");
        heading.className = "worksheet-helper-label";
        heading.textContent = label;
        section.append(heading);
        build(section);
        return section;
    }

    function buildHelpers(question) {
        const helpers = document.createElement("div");
        helpers.className = "worksheet-helpers";

        const summary = summaryText(question.summary);
        if (summary) {
            helpers.append(helperSection("worksheet-helper-summary", "問いの要点", section => {
                const text = document.createElement("p");
                text.className = "worksheet-helper-text";
                text.textContent = summary;
                section.append(text);
            }));
        }

        const hints = (Array.isArray(question.hints) ? question.hints : [])
            .filter(hint => typeof hint === "string" && hint.trim());
        if (hints.length > 0) {
            helpers.append(helperSection("worksheet-helper-hints", "会話のヒント", section => {
                const list = document.createElement("ul");
                list.className = "worksheet-helper-list";
                for (const hint of hints) {
                    const item = document.createElement("li");
                    item.textContent = hint.trim();
                    list.append(item);
                }
                section.append(list);
            }));
        }

        const terms = (Array.isArray(question.terms) ? question.terms : [])
            .map(termParts)
            .filter(Boolean);
        if (terms.length > 0) {
            helpers.append(helperSection("worksheet-helper-terms", "用語", section => {
                const list = document.createElement("dl");
                list.className = "worksheet-term-list";
                for (const term of terms) {
                    if (term.term) {
                        const name = document.createElement("dt");
                        name.textContent = term.term;
                        list.append(name);
                    }
                    const definition = document.createElement("dd");
                    definition.textContent = term.definition;
                    list.append(definition);
                }
                section.append(list);
            }));
        }

        return helpers.childElementCount > 0 ? helpers : null;
    }

    function render(questions) {
        if (worksheetList) worksheetList.replaceChildren();
        if (worksheetMeta) {
            const levels = [...new Set(questions.map(q => q.level))]
                .filter(level => levelNames[level])
                .sort();
            const levelText = levels.length > 0
                ? levels.map(level => `${levelNames[level]}`).join("・")
                : "";
            worksheetMeta.textContent = levelText
                ? `${questions.length}問 ／ ${levelText}`
                : `${questions.length}問`;
        }
        const hasHeavy = questions.some(q => q.sensitivity === 4);
        heavyOption.hidden = !hasHeavy;
        if (worksheetNote) {
            worksheetNote.hidden = !hasHeavy;
            worksheetNote.textContent = hasHeavy
                ? "重い内容を含む問いがあります。答えたくない問いは飛ばしても大丈夫です。"
                : "";
        }

        let hasAnyHelpers = false;

        for (const [i, question] of questions.entries()) {
            const item = document.createElement("li");
            item.className = "worksheet-item";

            const head = document.createElement("div");
            head.className = "worksheet-item-head";

            const num = document.createElement("span");
            num.className = "worksheet-num";
            num.textContent = `Q${i + 1}`;

            const meta = document.createElement("div");
            meta.className = "worksheet-item-meta";

            const level = document.createElement("span");
            level.className = "worksheet-level";
            level.textContent = question.teacherText ? "先生作成・編集" : levelNames[question.level];
            meta.append(level);

            const topic = topicName(question);
            if (topic) {
                const category = document.createElement("span");
                category.className = "worksheet-category";
                category.textContent = topic;
                meta.append(category);
            }

            if (question.sensitivity === 4) {
                const badge = document.createElement("span");
                badge.className = "worksheet-heavy";
                badge.textContent = "重い内容";
                meta.append(badge);
            }

            head.append(num, meta);

            const scenario = typeof question.scenario === "string"
                ? question.scenario.trim()
                : "";
            let scenarioBlock = null;
            if (scenario) {
                scenarioBlock = document.createElement("div");
                scenarioBlock.className = "worksheet-scenario";
                const scenarioLabel = document.createElement("p");
                scenarioLabel.className = "worksheet-scenario-label";
                scenarioLabel.textContent = "こんな場面を想像してください";
                const scenarioText = document.createElement("p");
                scenarioText.className = "worksheet-scenario-text";
                scenarioText.textContent = scenario;
                scenarioBlock.append(scenarioLabel, scenarioText);
            }

            const text = document.createElement("p");
            text.className = "worksheet-question";
            text.textContent = question.question;

            const helpers = buildHelpers(question);
            if (helpers) hasAnyHelpers = true;

            const answer = document.createElement("div");
            answer.className = "worksheet-answer";
            answer.setAttribute("aria-hidden", "true");
            const answerLabel = document.createElement("p");
            answerLabel.className = "worksheet-answer-label";
            answerLabel.textContent = "メモ";
            answer.append(answerLabel);
            for (let line = 0; line < answerLineCount; line++) {
                const l = document.createElement("div");
                l.className = "worksheet-answer-line";
                answer.append(l);
            }

            item.append(head);
            if (scenarioBlock) item.append(scenarioBlock);
            item.append(text);
            if (helpers) item.append(helpers);
            item.append(answer);
            worksheetList.append(item);
        }

        if (!hasAnyHelpers && helpersOption) {
            helpersOption.hidden = true;
        }
        if (printButton) printButton.disabled = questions.length === 0;
    }

    async function load() {
        if (backLink) backLink.href = buildBackUrl();
        try {
            const labelsPromise = fetch("../../データ/索引/labels.json")
                .then(res => (res.ok ? res.json() : null))
                .catch(() => null);
            const [res, labelsDoc] = await Promise.all([
                fetch("../../データ/索引/questions-index.json"),
                labelsPromise
            ]);
            if (!res.ok) throw new Error("load failed");
            const doc = await res.json().then(window.OmoiPublished?.index);
            labelMetaById = new Map(
                (Array.isArray(labelsDoc?.labels) ? labelsDoc.labels : [])
                    .map(label => [label.id, label])
            );
            let all = Array.isArray(doc.questions) ? doc.questions : [];
            if (params.has("draft")) {
                const cards = window.OmoiLessonCards;
                all = cards.apply(all, cards.read(params));
            }
            const requested = resolveQuestions(all);
            const selected = avoidHeavy ? requested.filter(q => q.sensitivity !== 4) : requested;
            const removed = requested.length - selected.length;
            if (removed) {
                safeSelectionIds = selected.map(q => q.id);
                if (backLink) backLink.href = buildBackUrl();
                const message = `安全設定に合わせて、重い内容に分類された問いを${removed}問除外しました。`;
                if (!selected.length) {
                    showError(message + "設定から問いを選び直してください。");
                    return;
                }
                const notice = document.getElementById("worksheetSafetyNotice");
                notice.textContent = message + "残りのセットを確認してください。";
                notice.hidden = false;
            }
            if (selected.length === 0) {
                showError("問いが見つかりませんでした。セットを選び直してください。");
                return;
            }
            render(selected);
        } catch (error) {
            console.error("Omoi: worksheet load failed", error);
            showError("ワークシートを読み込めませんでした。");
        }
    }

    if (printButton) {
        printButton.addEventListener("click", () => {
            if (printButton.disabled) return;
            window.print();
        });
    }

    worksheetOptions.addEventListener("change", () => {
        applyOptions();
        try {
            sessionStorage.setItem(OPTIONS_KEY,
                JSON.stringify(Object.fromEntries(savedOptions.map(input => [input.id, input.checked]))));
        } catch (error) {}
    });
    restoreOptions();
    applyOptions();

    load();
})();
