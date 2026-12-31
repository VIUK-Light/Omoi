// 学校・若者向け（student）のテーマ・深さ・問いの数・個別選択を決める画面。
// 選択内容は question.html のURLパラメータとして渡し、回答は保存しない。
(() => {
    const params = new URLSearchParams(window.location.search);
    const editMode = params.get("edit") === "1";

    const nextButton = document.getElementById("nextButton");
    const quickStartButton = document.getElementById("quickStartButton");
    const studentTabs = document.getElementById("studentTabs");
    const quickStartDescription = document.getElementById("quickStartDescription");
    const themeGroupsElement = document.getElementById("themeGroups");
    const themeSummary = document.getElementById("themeSummary");
    const clearThemesButton = document.getElementById("clearThemes");
    const levelButtons = [...document.querySelectorAll("[data-student-level]")];
    const studentRoleButton = document.querySelector('[data-student-role="student"]');
    const countButtons = [...document.querySelectorAll("[data-student-count]")];
    const roleStep = document.getElementById("roleStep");
    const settingsStep = document.getElementById("settingsStep");
    const actionBar = document.getElementById("actionBar");
    const backToSelect = document.getElementById("backToSelect");
    const backToRole = document.getElementById("backToRole");
    const backToDashboard = document.getElementById("backToDashboard");
    const studentHeading = document.getElementById("studentHeading");
    const quickStartSection = document.getElementById("studentQuickStart");
    const classroomToggle = document.getElementById("classroomToggle");
    const avoidHeavyInput = document.getElementById("avoidHeavy");
    const classroomInput = document.getElementById("classroomStart");
    const questionSearch = document.getElementById("questionSearch");
    const questionTopicFilter = document.getElementById("questionTopicFilter");
    const questionPicker = document.getElementById("questionPicker");
    const questionPickerStatus = document.getElementById("questionPickerStatus");
    const selectAllQuestionsButton = document.getElementById("selectAllQuestions");
    const showMoreQuestions = document.getElementById("showMoreQuestions");
    const openSelectedQuestions = document.getElementById("openSelectedQuestions");
    const selectedQuestionsDialog = document.getElementById("selectedQuestionsDialog");
    const selectedQuestionsSection = document.getElementById("selectedQuestionsSection");
    const selectedQuestionsStatus = document.getElementById("selectedQuestionsStatus");
    const selectedQuestionList = document.getElementById("selectedQuestionList");
    const clearQuestionsButton = document.getElementById("clearQuestions");
    const togglePickerButton = document.getElementById("togglePicker");
    const pickerBody = document.getElementById("pickerBody");
    const individualModeNotice = document.getElementById("individualModeNotice");
    const individualModeCount = document.getElementById("individualModeCount");
    const exitIndividualModeButton = document.getElementById("exitIndividualMode");
    const themeSettingsBlock = document.getElementById("themeSettingsBlock");
    const levelSettingsBlock = document.getElementById("levelSettingsBlock");
    const countSettingsBlock = document.getElementById("countSettingsBlock");
    const avoidHeavyToggle = document.getElementById("avoidHeavyToggle");
    const safetyNote = document.getElementById("safetyNote");
    const studentTotal = document.getElementById("studentTotal");
    const studentBreakdown = document.getElementById("studentBreakdown");
    const studentError = document.getElementById("studentError");
    const studentErrorText = document.getElementById("studentErrorText");
    const retryLoadButton = document.getElementById("retryLoadButton");

    const levelNames = {
        2: "低",
        3: "中",
        4: "高"
    };
    const levelDescriptions = {
        2: "意見が分かれる身近な話",
        3: "社会や価値観について",
        4: "人生に関わる難しい選択"
    };
    const pageSize = 30;
    const themeGroupDefinitions = [
        { title: "学校・友達", ids: ["school", "bullying", "friendship"] },
        { title: "家族・恋愛・支え", ids: ["family", "care", "romance"] },
        { title: "お金・経済・仕事", ids: ["money", "economy", "work"] },
        { title: "SNS・情報", ids: ["media", "technology", "privacy"] },
        { title: "こころ・体", ids: ["health", "sexuality", "gender", "disability"] },
        { title: "社会・未来", ids: ["politics", "environment", "culture", "ethics", "crime"] },
        { title: "自分", ids: ["values"] }
    ];
    // テーマの中身が伝わる問い。前から順に、設定に合うものを例として見せる。
    const themeExamples = {
        school: ["bridge-108", "education-003", "bridge-111"],
        bullying: ["bridge-077", "bridge-086", "bridge-076", "bullying-014"],
        friendship: ["bridge-064", "bridge-032", "bridge-048"],
        family: ["bridge-131", "family-law-003", "bridge-143"],
        care: ["bridge-146", "bridge-150", "bridge-154", "caregiving-001"],
        romance: ["bridge-072", "jealousy-014", "bridge-074", "r6-18-01-l3", "relationship-107"],
        money: ["bridge-024", "bridge-013", "bridge-177"],
        economy: ["economy-004", "r6-03-04-l3", "economy-001"],
        work: ["bridge-157", "bridge-174", "bridge-168", "work-policy-002"],
        media: ["bridge-196", "media-001", "r6-07-05-l3"],
        technology: ["technology-004", "technology-007", "technology-005", "bridge-191"],
        privacy: ["bridge-192", "bridge-186", "r6-09-05-l3"],
        health: ["bridge-214", "medicine-001", "bridge-210"],
        sexuality: ["sex-education-004", "menstruation-003", "sex-education-001"],
        gender: ["bridge-229", "gender-l3-018", "bridge-227"],
        disability: ["bridge-216", "bridge-222", "bridge-220"],
        politics: ["r6-02-02-l3", "politics-003", "r6-01-01-l3", "bridge-252"],
        environment: ["environment-003", "bridge-249", "animals-001"],
        culture: ["bridge-245", "r6-20-03-l3", "bridge-243"],
        ethics: ["ethics-003", "bridge-258", "bridge-280"],
        crime: ["justice-002", "r6-10-02-l3", "r6-10-04-l3"],
        values: ["bridge-271", "bridge-266", "bridge-274"]
    };
    const themeHints = {
        school: "校則・進路など",
        care: "家族や友達を支える",
        media: "SNS・情報との付き合い",
        technology: "AI・ネット"
    };

    let labelsById = new Map();
    let topicLabels = [];
    let questions = [];
    let scenarioById = new Map();
    let scenariosPending = true;
    function searchPending() {
        return scenariosPending && Boolean(questionSearch?.value.trim());
    }
    async function loadScenarios() {
        try {
            const datasets = await Promise.all([2, 3, 4].map(level =>
                fetch(`../../データ/質問/level${level}.json`)
                    .then(response => (response.ok ? response.json() : []))
                    .then(async rows => window.OmoiPublished ? (await window.OmoiPublished.level(rows, level)).questions : rows)
                    .catch(() => [])
            ));
            for (const dataset of datasets) {
                if (!Array.isArray(dataset)) continue;
                for (const question of dataset) {
                    if (question?.id && (question.scenario || "").trim()) {
                        scenarioById.set(question.id, question.scenario.trim());
                    }
                }
            }
        } catch (error) {
        }
    }
    let indexReady = false;
    let indexError = "";
    let indexPromise = null;
    let visibleQuestionCount = pageSize;

    const selectedThemes = new Set();
    const selectedLevels = new Set();
    const selectedQuestionIds = new Set();
    let countMode = "10";
    const roleParam = params.get("role");
    const fromSchool = params.get("from") === "school" && roleParam === "student";
    if (fromSchool) {
        // School で生徒を選んだ場合も、初回だけ「学校での使い方」を表示する。
        document.getElementById("welcome").removeAttribute("data-trigger");
    }
    const purposeParam = params.get("purpose");
    const purpose = roleParam === "teacher" && ["live", "worksheet"].includes(purposeParam) ? purposeParam : "";
    let role = roleParam === "teacher" ? "teacher" : (roleParam === "student" ? "student" : "");
    let roleChosen = role === "teacher" || role === "student";
    let avoidHeavy = params.get("heavy") === "1" || params.get("heavy") === "true";
    if (avoidHeavyInput) avoidHeavyInput.checked = avoidHeavy;
    const classroomParam = params.get("classroom") === "1" || params.get("classroom") === "true";
    let classroom = purpose === "live" || classroomParam;
    if (classroomInput) classroomInput.checked = classroom;
    let studentIndividual = false;
    let selectStudentTab;

    // 先生は、Live・ワークシート・授業用の問いを同じ準備画面で選ぶ。
    let lessonPrep = roleParam === "teacher";
    const prepHeadings = { live: "Omoi Live schoolの問いを選ぶ", worksheet: "ワークシートの問いを選ぶ", "": "授業用の問いを選ぶ" };
    const prepIcons = {
        student: "m2 9 10-5 10 5-10 5L2 9Zm4 2v6q6 5 12 0v-6m4-2v7",
        school: "M3 21V9l9-6 9 6v12H3Zm7 0v-6h4v6M12 8v3M6 12v2m12-2v2",
        family: "M12 21 3.8 13C-3 5.4 7.3-.2 12 6.9 16.7-.2 27 5.4 20.2 13Z",
        money: "M3 7h18v13H3ZM8 7V4h8v3M3 12q9 3 18 0M12 13v3",
        media: "M6 4h12q3 0 3 3v8q0 3-3 3h-7l-6 4v-4q-3 0-3-3V7q0-3 4-3ZM7 9h9m-9 4h6",
        health: "M2 12h5l3-8 4 16 3-8h5",
        politics: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3q-8 9 0 18 8-9 0-18Z",
        values: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 6 0 0 1 16 0Z"
    };

    function prepIcon(key) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const path = document.createElementNS(svg.namespaceURI, "path");
        path.setAttribute("d", prepIcons[key]);
        svg.append(path);
        return svg;
    }

    function setupStudentPicker() {
        const lead = document.getElementById("studentLead");
        const categoryLead = lead.textContent;
        const filterRow = pickerBody.querySelector(".question-filter-row");
        const toggleList = classroomToggle.parentElement;
        if (fromSchool) backToRole.querySelector("span").textContent = "Omoi School";
        for (const toggle of [avoidHeavyToggle, classroomToggle]) {
            toggle.classList.add("depth-live");
            toggle.append(toggle.querySelector("input"));
        }
        actionBar.prepend(toggleList);
        avoidHeavyToggle.querySelector(".student-toggle-body").append(safetyNote);
        avoidHeavyToggle.querySelector("small").textContent = "配慮が必要な問いを除く";
        safetyNote.textContent = "重い問いは飛ばせます";
        classroomToggle.querySelector("strong").textContent = "授業モード";
        classroomToggle.querySelector("small").textContent = "大きい文字と簡単な操作";
        openSelectedQuestions.addEventListener("click", () => {
            selectedQuestionsDialog.showModal();
            renderSelectedQuestions();
            selectedQuestionList.scrollTop = 0;
        });
        selectStudentTab = setupSelectionTabs(individual => {
            studentIndividual = individual;
            pickerBody.hidden = !individual;
            nextButton.querySelector("span").textContent = individual ? "この内容で始める" : "この条件で始める";
            if (individual) {
                lead.textContent = selectedThemes.size
                    ? "選んだカテゴリーから問いを探せます。"
                    : "学校・若者向けの問いから選べます。";
                filterRow.before(levelSettingsBlock);
                populateTopicFilter();
                visibleQuestionCount = pageSize;
                renderPicker();
            } else {
                lead.textContent = categoryLead;
                countSettingsBlock.before(levelSettingsBlock);
            }
            updateSelectionUi();
        });
    }

    function setupLessonPrep() {
        const screen = settingsStep.closest("main");
        screen.classList.add("live-prep", "astryx-entry");
        quickStartSection.remove();
        document.title = purpose === "live" ? "授業の問いを選ぶ - Omoi Live school" : prepHeadings[purpose] + " - Omoi";
        backToDashboard.textContent = "教師向けダッシュボード";
        backToDashboard.setAttribute("aria-label", "教師向けダッシュボードへ");
        const layout = document.getElementById("lessonPrepLayout").content.cloneNode(true);
        const browser = layout.querySelector(".prep-browser");
        const settings = layout.querySelector(".prep-settings");
        const toggleList = classroomToggle.parentElement;
        browser.querySelector(".prep-toolbar").append(togglePickerButton);
        togglePickerButton.hidden = false;
        togglePickerButton.setAttribute("aria-controls", "pickerBody");
        themeGroupsElement.setAttribute("aria-labelledby", "prepHeading");
        themeSettingsBlock.replaceChildren(themeGroupsElement);
        browser.append(themeSettingsBlock, pickerBody, selectedQuestionsSection);
        selectedQuestionsSection.prepend(clearQuestionsButton);
        settings.append(levelSettingsBlock, countSettingsBlock, toggleList, individualModeNotice, safetyNote, actionBar);
        settingsStep.replaceChildren(layout);
        levelSettingsBlock.querySelector("legend").insertAdjacentHTML("beforeend", '<span class="prep-multiple">複数選択可</span>');
        countSettingsBlock.querySelector(".student-setting-note").remove();
        questionSearch.placeholder = "キーワードで問いを検索";
        // 紙では飛ばせないので、印刷前に外せることを伝える。
        if (purpose === "worksheet") safetyNote.textContent = "重い内容を含む問いがあります。印刷する前に確認して外せます。";
        exitIndividualModeButton.textContent = "選択を解除してカテゴリーに戻る";
    }

    function syncLessonPrep() {
        const open = !pickerBody.hidden;
        const manual = selectedQuestionIds.size > 0;
        const browser = settingsStep.querySelector(".prep-browser");
        browser.querySelector("#prepHeading").textContent = open ? "問いを個別に選ぶ" : manual ? "選んだ問い" : "カテゴリー";
        browser.querySelector(".prep-multiple").hidden = open || manual;
        const note = browser.querySelector(".prep-note");
        note.hidden = !open && manual;
        if (open) {
            const categories = selectedThemeNames();
            note.textContent = categories.length
                ? "選択中の「" + categories.join("」「") + "」から探せます。テーマで検索範囲を変更できます。"
                : "話の深さと安全設定に合う問いを検索します。";
        } else {
            note.textContent = selectedThemes.size
                ? "学校・若者向け以外の問いも含め、重複を除きます。"
                : "ほかを選ぶと、学校・若者向け以外も含まれます。";
        }
        togglePickerButton.setAttribute("aria-expanded", String(open));
        togglePickerButton.textContent = open
            ? (manual ? "選んだ問いを見る" : "カテゴリーに戻る")
            : (manual ? "問いを追加する" : "問いを個別に選ぶ");
        themeSettingsBlock.hidden = open || manual;
        levelSettingsBlock.disabled = manual;
        avoidHeavyInput.disabled = !indexReady || manual;
        // 個別選択中も自動選択に戻ったときの問数を残し、選択した実数と区別する。
        countSettingsBlock.disabled = open || manual;
        countSettingsBlock.querySelector("legend").textContent = open || manual ? "問いの数（自動選択時）" : "問いの数";
        individualModeNotice.hidden = !manual;
        selectedQuestionsSection.hidden = open || !manual;
        if (manual) {
            individualModeCount.textContent = "個別選択を解除すると、話の深さと安全設定を変更できます。";
        }
    }

    function normalizeSearch(value) {
        return String(value ?? "").normalize("NFKC").toLowerCase();
    }

    function labelName(labelId) {
        return labelsById.get(labelId)?.name ?? labelId;
    }

    function levelHeavyMatch(question) {
        if (selectedLevels.size > 0 && !selectedLevels.has(question.level)) return false;
        if (avoidHeavy && question.sensitivity === 4) return false;
        return true;
    }

    function basePool() {
        return questions.filter(question => {
            if (!levelHeavyMatch(question)) return false;
            if (selectedThemes.size === 0) {
                return question.labels.includes("student");
            }
            return question.labels.some(label => selectedThemes.has(label));
        });
    }

    function themeCount(labelId) {
        return questions.filter(question =>
            question.labels.includes(labelId) && levelHeavyMatch(question)
        ).length;
    }

    function individuallySelectedQuestions() {
        const byId = new Map(questions.map(question => [question.id, question]));
        return [...selectedQuestionIds].map(id => byId.get(id)).filter(Boolean);
    }

    function manualSelection() {
        return role === "student" ? studentIndividual : selectedQuestionIds.size > 0;
    }

    function deckQuestions() {
        if (manualSelection()) {
            return individuallySelectedQuestions();
        }
        const pool = basePool();
        if (countMode === "all") return pool;
        return pool.slice(0, Number(countMode));
    }

    function filterPickerQuestions() {
        const rawTerm = questionSearch?.value ?? "";
        const term = normalizeSearch(rawTerm);
        const topic = questionTopicFilter?.value || "all";

        // 生徒の個別選択でも、学校向けの範囲・カテゴリー・深さ・安全設定を守る。
        const pool = role === "student" ? basePool() : questions.filter(levelHeavyMatch);
        return pool.filter(question => {
            if (topic === "@selected") {
                if (!question.labels.some(label => selectedThemes.has(label))) return false;
            } else if (topic !== "all" && !question.labels.includes(topic)) return false;
            if (!term) return true;
            const haystack = [
                question.question,
                question.reading,
                question.scenario ?? scenarioById.get(question.id),
                ...question.labels.map(labelName)
            ].join(" ").normalize("NFKC").toLowerCase();
            if (haystack.includes(term)) return true;
            return false;
        });
    }

    function showError(message, canRetry = true) {
        if (!studentError) return;
        studentError.hidden = false;
        if (studentErrorText) studentErrorText.textContent = message;
        if (retryLoadButton) retryLoadButton.hidden = !canRetry;
    }

    function hideError() {
        if (studentError) studentError.hidden = true;
    }

    function setLoadingState() {
        indexReady = false;
        // 先生が変更した直後にURLや履歴の初期値で上書きしないよう、復元後に操作を受け付ける。
        if (lessonPrep) {
            classroomInput.disabled = true;
            avoidHeavyInput.disabled = true;
        }
        indexError = "";
        if (themeGroupsElement) themeGroupsElement.replaceChildren();
        if (themeSummary) themeSummary.textContent = "読み込み中…";
        if (clearThemesButton) clearThemesButton.hidden = true;
        if (questionPicker) questionPicker.replaceChildren();
        if (questionPickerStatus) {
            questionPickerStatus.textContent = "読み込み中…";
            questionPickerStatus.dataset.empty = "false";
        }
        if (selectAllQuestionsButton) selectAllQuestionsButton.hidden = true;
        if (showMoreQuestions) showMoreQuestions.hidden = true;
        if (selectedQuestionsSection) selectedQuestionsSection.hidden = true;
        if (clearQuestionsButton) clearQuestionsButton.hidden = true;
        if (studentTotal) studentTotal.textContent = "—";
        if (studentBreakdown) studentBreakdown.textContent = "問いを読み込んでいます…";
        if (nextButton) nextButton.disabled = true;
        hideError();
    }

    function groupCount(group) {
        // 中のテーマでしぼっているときは、しぼった後の数にする。
        const chosen = group.ids.filter(id => selectedThemes.has(id));
        const ids = chosen.length > 0 ? chosen : group.ids;
        return questions.filter(question =>
            question.labels.some(label => ids.includes(label)) && levelHeavyMatch(question)
        ).length;
    }

    function selectedThemeNames() {
        return themeGroupDefinitions.filter(isGroupSelected).flatMap(group =>
            group.ids.every(id => selectedThemes.has(id))
                ? [group.title]
                : group.ids.filter(id => selectedThemes.has(id)).map(labelName)
        );
    }

    function exampleQuestions(id, limit) {
        const pool = questions.filter(question => question.labels.includes(id) && levelHeavyMatch(question));
        const chosen = (themeExamples[id] || []).map(value => pool.find(question => question.id === value)).filter(Boolean);
        if (chosen.length < limit) {
            // 状況の説明がないと分かりにくい問いは後に回す。
            const unclear = question => Number(/[このそ]の|こうした|そんな|今の/.test(question.question) || question.question.length < 24);
            chosen.push(...pool.filter(question => !chosen.includes(question))
                .sort((a, b) => unclear(a) - unclear(b) || a.labels.length - b.labels.length));
        }
        return chosen.slice(0, limit).map(question => question.question);
    }

    // テーマは一覧の下で絞り込み、長い例文は必要なときだけ開く。
    function renderTopics(group, container, onChange) {
        const all = group.ids.every(id => selectedThemes.has(id));
        const single = group.ids.length === 1;
        const chosenCount = group.ids.filter(id => selectedThemes.has(id)).length;
        container.hidden = !isGroupSelected(group);
        if (container.hidden) {
            container.replaceChildren();
            return;
        }
        const content = document.getElementById("prepTopics").content.cloneNode(true);
        content.querySelector("h3").textContent = group.title;
        const detail = content.querySelector("details");
        detail.open = Boolean(container.querySelector("details[open]"));
        detail.querySelector("summary").setAttribute("aria-label", group.title + "の問いの例");
        const rows = (single ? group.ids : ["", ...group.ids]).map(id => {
            const button = document.createElement(single ? "div" : "button");
            button.dataset.topic = id;
            const pressed = id ? !all && selectedThemes.has(id) : all;
            const count = id ? themeCount(id) : 0;
            if (id) {
                button.className = "prep-topic";
                const name = document.createElement("span");
                name.className = "prep-topic-name";
                const amount = document.createElement("small");
                amount.textContent = count + "問";
                name.append(labelName(id), amount);
                const examples = document.createElement("span");
                examples.className = "prep-topic-examples";
                examples.id = "topic-examples-" + id;
                // 1つにしぼったら、例を増やして中身を確かめられるようにする。
                examples.append(...exampleQuestions(id, single || (pressed && chosenCount === 1) ? 3 : 1).map(text => {
                    const example = document.createElement("span");
                    example.textContent = text;
                    return example;
                }));
                button.append(name);
                const title = document.createElement("strong");
                title.textContent = labelName(id);
                detail.append(title, examples);
            } else {
                button.textContent = "すべてのテーマ";
            }
            if (single) return button;
            button.type = "button";
            button.setAttribute("aria-pressed", String(pressed));
            if (id) button.setAttribute("aria-label", `${labelName(id)} ${count}問`);
            button.disabled = Boolean(id) && count === 0 && !pressed;
            button.addEventListener("click", () => {
                const next = new Set(id && !all ? group.ids.filter(value => selectedThemes.has(value)) : []);
                if (!id) group.ids.forEach(value => next.add(value));
                else if (next.has(id)) next.delete(id);
                else next.add(id);
                // 最後の1つを外したら、カテゴリー全体に戻す。
                if (next.size === 0) group.ids.forEach(value => next.add(value));
                for (const value of group.ids) {
                    if (next.has(value)) selectedThemes.add(value);
                    else selectedThemes.delete(value);
                }
                onChange();
                container.querySelector(`[data-topic="${id}"]`).focus({ preventScroll: true });
            });
            return button;
        });
        content.querySelector(".prep-topic-options").append(...rows);
        container.replaceChildren(content);
    }

    function isGroupSelected(group) {
        return group.ids.some(id => selectedThemes.has(id));
    }

    function selectedCategoryCount() {
        return themeGroupDefinitions.filter(group => isGroupSelected(group)).length;
    }

    function renderThemes() {
        if (!themeGroupsElement) return;
        const expanded = themeGroupsElement.querySelector("details[open]")?.closest(".prep-topics").id;
        themeGroupsElement.replaceChildren();

        const grid = document.createElement("div");
        grid.className = "label-grid student-category-grid";
        // キーボードでも一覧を順に選んでから、選択したテーマへ移動できるようにする。
        const topicRows = document.createDocumentFragment();

        if (lessonPrep) {
            const reset = document.getElementById("prepDefault").content.firstElementChild.cloneNode(true);
            reset.prepend(prepIcon("student"));
            reset.setAttribute("aria-pressed", String(!selectedThemes.size));
            reset.querySelector("small").textContent = "標準・" + themeCount("student") + "問";
            reset.addEventListener("click", () => {
                selectedThemes.clear();
                renderThemes();
                updateSelectionUi();
                themeGroupsElement.querySelector(".prep-default").focus({ preventScroll: true });
            });
            grid.append(reset);
        }

        for (const group of themeGroupDefinitions) {
            const labels = group.ids.map(id => labelsById.get(id)).filter(Boolean);
            if (labels.length === 0) continue;

            const count = groupCount(group);
            const selected = isGroupSelected(group);
            const card = document.createElement("label");
            card.className = "label-card student-category-card";

            const input = document.createElement("input");
            input.type = "checkbox";
            input.name = "theme-group";
            input.value = group.title;
            input.dataset.topicIds = group.ids.join(",");
            input.checked = selected;
            input.disabled = count === 0 && !selected;
            input.addEventListener("change", function () {
                if (input.checked) {
                    for (const id of group.ids) selectedThemes.add(id);
                } else {
                    for (const id of group.ids) selectedThemes.delete(id);
                }
                if (lessonPrep) {
                    refreshTopics();
                    grid.querySelector(".prep-default").setAttribute("aria-pressed", String(!selectedThemes.size));
                } else {
                    populateTopicFilter();
                }
                updateSelectionUi();
                renderThemeSummary();
            });

            const check = document.createElement("span");
            check.className = "label-check";
            check.setAttribute("aria-hidden", "true");

            const body = document.createElement("span");
            body.className = "label-card-body";

            const name = document.createElement("span");
            name.className = "label-card-name";
            name.textContent = group.title;

            const countElement = document.createElement("small");
            countElement.className = "label-card-count";
            countElement.textContent = `${count}問`;

            body.append(name, countElement);
            card.title = labels.map(label => label.name).join("、");
            if (lessonPrep) card.append(prepIcon(group.ids[0]));
            card.append(input, check, body);
            grid.append(card);
            if (!lessonPrep) continue;

            const topics = document.createElement("div");
            topics.className = "prep-topics";
            topics.id = "topics-" + group.ids[0];
            topics.setAttribute("role", "group");
            topics.setAttribute("aria-label", group.title + "のテーマと問いの例");
            input.setAttribute("aria-controls", topics.id);
            topicRows.append(topics);
            function refreshTopics() {
                const available = groupCount(group);
                input.disabled = available === 0 && !input.checked;
                countElement.textContent = `${available}問`;
                renderTopics(group, topics, () => {
                    refreshTopics();
                    updateSelectionUi();
                });
            }
            refreshTopics();
            if (topics.id === expanded && !topics.hidden) topics.querySelector("details").open = true;
        }

        grid.append(topicRows);
        themeGroupsElement.append(grid);
    }

    function renderThemeSummary() {
        if (lessonPrep || !themeSummary) return;
        if (!indexReady) {
            themeSummary.textContent = indexError ? "読み込めませんでした" : "読み込み中…";
            return;
        }
        const count = selectedCategoryCount();
        themeSummary.textContent = count
            ? `${count}カテゴリーを選択中`
            : `全${themeGroupsElement.querySelectorAll(".label-card").length}カテゴリー（複数選択可）`;
    }

    function renderLevelButtons() {
        if (lessonPrep) {
            levelSettingsBlock.querySelector(".student-setting-note").textContent = selectedLevels.size
                ? [...selectedLevels].sort().map(level => levelDescriptions[level]).join("、")
                : "身近な話から人生に関わる選択まで";
        }
        for (const button of levelButtons) {
            const value = button.dataset.studentLevel;
            const pressed = value === "all"
                ? selectedLevels.size === 0
                : selectedLevels.has(Number(value));
            button.setAttribute("aria-pressed", String(pressed));
            button.setAttribute("title", value === "all"
                ? "すべての深さ"
                : `${levelNames[Number(value)]}｜${levelDescriptions[Number(value)]}`);
        }
    }

    function renderCountButtons() {
        for (const button of countButtons) {
            button.setAttribute("aria-pressed", String(button.dataset.studentCount === countMode));
        }
    }

    function syncRoleUrl() {
        const url = new URL(window.location.href);
        if (roleChosen && role) url.searchParams.set("role", role);
        else url.searchParams.delete("role");
        history.replaceState(history.state, "", url.toString());
    }

    // 選んだ条件をこの画面の履歴に置き、ブラウザの「戻る」や再読み込みで復元する。
    function saveSettings() {
        if (!indexReady) return;
        try {
            history.replaceState({ ...history.state, studentSettings: {
                themes: [...selectedThemes],
                levels: [...selectedLevels],
                ids: [...selectedQuestionIds],
                individual: studentIndividual,
                count: countMode,
                heavy: avoidHeavy,
                classroom
            } }, "");
        } catch (error) {
            // 履歴に置けない環境でも、選んだ条件でそのまま始められる。
        }
    }

    function restoreFromHistory() {
        const saved = history.state?.studentSettings;
        if (!saved) return;
        const questionIds = new Set(questions.map(question => question.id));
        const refill = (target, values, isValid) => {
            target.clear();
            for (const value of values) if (isValid(value)) target.add(value);
        };
        refill(selectedThemes, saved.themes, id => labelsById.has(id));
        refill(selectedLevels, saved.levels, level => [2, 3, 4].includes(level));
        refill(selectedQuestionIds, saved.ids, id => questionIds.has(id));
        studentIndividual = saved.individual === true;
        countMode = saved.count;
        avoidHeavy = saved.heavy;
        classroom = saved.classroom;
    }

    function renderRoleNavigation() {
        const teacherSettings = roleChosen && role === "teacher";
        roleStep.hidden = roleChosen;
        settingsStep.hidden = !roleChosen;
        actionBar.hidden = !roleChosen;
        backToSelect.hidden = roleChosen;
        backToRole.hidden = !roleChosen || teacherSettings;
        backToDashboard.hidden = !teacherSettings;
        const student = roleChosen && role === "student";
        for (const link of document.querySelectorAll("link[data-layout]")) {
            link.media = (link.dataset.layout === "student") === student ? "all" : "not all";
        }
        if (!lessonPrep) settingsStep.closest("main").classList.toggle("astryx-entry", student);
        studentTabs.hidden = !student;
        document.getElementById("studentLead").hidden = !student;
        quickStartSection.hidden = !student;
        classroomToggle.hidden = Boolean(purpose);
        if (lessonPrep) {
            studentHeading.textContent = prepHeadings[purpose];
            nextButton.textContent = "セットを確認する";
        }
    }

    function showRoleStep() {
        roleChosen = false;
        role = "";
        syncRoleUrl();
        renderRoleNavigation();
    }

    function showSettingsStep() {
        if (!role) role = "student";
        roleChosen = true;
        syncRoleUrl();
        renderRoleNavigation();
        if (role === "student") {
            if (!selectStudentTab) setupStudentPicker();
            selectStudentTab(document.getElementById(studentIndividual ? "tabQuestions" : "tabLabels"));
        } else {
            updateSelectionUi();
            renderPicker();
        }
    }

    function updateSelectionUi() {
        // 条件を変えて対象外になった問いを個別のセットに残さない。
        const previousCount = selectedQuestionIds.size;
        if (role === "student" && previousCount) {
            const allowed = new Set(basePool().map(question => question.id));
            for (const id of selectedQuestionIds) {
                if (!allowed.has(id)) selectedQuestionIds.delete(id);
            }
        }
        renderSelectedQuestions();
        renderSummary();
        if (studentIndividual && previousCount > selectedQuestionIds.size) {
            studentBreakdown.textContent = `条件外の${previousCount - selectedQuestionIds.size}問を解除`;
        }
        updateSelectAllButton();
        if (clearThemesButton) clearThemesButton.hidden = selectedThemes.size === 0;
        if (clearQuestionsButton) clearQuestionsButton.hidden = selectedQuestionIds.size === 0;
        if (lessonPrep) syncLessonPrep();
    }

    function renderSummary() {
        saveSettings();
        if (!studentTotal || !studentBreakdown) return;
        if (safetyNote) safetyNote.hidden = true;
        if (!indexReady) {
            studentTotal.textContent = "—";
            studentBreakdown.textContent = indexError
                ? "問いを読み込めませんでした"
                : "問いを読み込んでいます…";
            if (nextButton) nextButton.disabled = true;
            return;
        }

        if (role === "student") {
            const count = questions.filter(q => q.labels.includes("student") && (!avoidHeavy || q.sensitivity !== 4)).length;
            quickStartDescription.textContent = `学校・若者向けから${count}問`;
        }
        // 個別選択中は、自動選択のセットで確認画面へ進まない。
        if (!pickerBody.hidden && !selectedQuestionIds.size) {
            studentTotal.textContent = "0問";
            studentBreakdown.textContent = "問いを選んでください";
            nextButton.disabled = true;
            safetyNote.hidden = !(lessonPrep ? questions : basePool()).some(question => levelHeavyMatch(question) && question.sensitivity === 4);
            return;
        }
        const deck = deckQuestions();
        studentTotal.textContent = `${deck.length}問`;

        if (deck.length === 0 && countMode === "0") {
            studentBreakdown.textContent = "問いを個別に選ぶか、「問いの数」を選び直してセットを作ってください。";
        } else if (deck.length === 0 && selectedQuestionIds.size === 0) {
            studentBreakdown.textContent = "テーマを選ぶか、深さ・重い内容の条件を見直してください";
        } else if (lessonPrep) {
            studentBreakdown.textContent = selectedQuestionIds.size
                ? "個別に選んだ問い"
                : `候補${basePool().length}問から${purpose === "worksheet" ? "おまかせ" : "出題"}`;
        } else if (studentIndividual) {
            studentBreakdown.textContent = "選んだ問いだけを出題";
        } else {
            const pool = basePool();
            studentBreakdown.textContent = `候補${pool.length}問${avoidHeavy ? "・重い内容を除外" : "から出題"}`;
        }

        const candidates = manualSelection() ? deck : basePool();
        if (safetyNote) safetyNote.hidden = !candidates.some(question => question.sensitivity === 4);
        if (nextButton) nextButton.disabled = deck.length === 0;
    }

    function renderSelectedQuestions() {
        if (!selectedQuestionsSection || !selectedQuestionList) return;

        if (role === "student") {
            const count = selectedQuestionIds.size;
            openSelectedQuestions.hidden = count === 0;
            openSelectedQuestions.textContent = `選択中の問いを見る（${count}問）`;
            if (!selectedQuestionsDialog.open) return;
            if (!count) selectedQuestionsDialog.close();
        } else if (lessonPrep && !pickerBody.hidden) {
            selectedQuestionsSection.hidden = true;
            return;
        }
        const selected = individuallySelectedQuestions();
        selectedQuestionsSection.hidden = selected.length === 0;

        if (selectedQuestionsStatus) {
            selectedQuestionsStatus.textContent = selected.length === 0
                ? ""
                : lessonPrep ? `${selected.length}問を選択中` : `${selected.length}問を選んでいます。この問いだけで始めます。`;
        }

        selectedQuestionList.replaceChildren();
        for (const question of selected) {
            const item = document.createElement("li");
            item.className = "selected-question-item";

            const text = document.createElement("span");
            text.className = "selected-question-text";
            text.textContent = question.question;
            text.title = question.question;

            const scenarioText = (question.scenario ?? scenarioById.get(question.id) ?? "").trim();
            let detailToggle = null;
            let scenario = null;
            if (scenarioText) {
                detailToggle = document.createElement("button");
                detailToggle.type = "button";
                detailToggle.className = "selected-question-detail-toggle";
                detailToggle.textContent = "i";
                detailToggle.setAttribute("aria-label", `「${question.question}」の背景を表示`);
                detailToggle.setAttribute("aria-expanded", "false");

                scenario = document.createElement("p");
                scenario.className = "selected-question-scenario";
                scenario.hidden = true;
                scenario.textContent = scenarioText;

                detailToggle.addEventListener("click", function () {
                    scenario.hidden = !scenario.hidden;
                    detailToggle.setAttribute("aria-expanded", String(!scenario.hidden));
                });
            }

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "selected-question-remove";
            remove.textContent = "×";
            remove.setAttribute("aria-label", `「${question.question}」を選択から外す`);
            remove.addEventListener("click", function () {
                const index = selected.findIndex(value => value.id === question.id);
                setQuestionSelected(question.id, false);
                const nextRemove = selectedQuestionList.children[
                    Math.min(Math.max(index, 0), selectedQuestionList.children.length - 1)
                ]?.querySelector(".selected-question-remove");
                if (nextRemove && typeof nextRemove.focus === "function") {
                    nextRemove.focus();
                } else if (questionSearch && typeof questionSearch.focus === "function") {
                    if (lessonPrep && pickerBody.hidden) togglePickerButton.focus();
                    else questionSearch.focus();
                }
            });

            item.append(text);
            if (detailToggle) item.append(detailToggle);
            item.append(remove);
            if (scenario) item.append(scenario);
            selectedQuestionList.append(item);
        }
    }

    function setQuestionSelected(id, isSelected) {
        if (isSelected) selectedQuestionIds.add(id);
        else selectedQuestionIds.delete(id);

        if (questionPicker) {
            const input = [...questionPicker.querySelectorAll('input[type="checkbox"]')]
                .find(element => element.value === id);
            if (input) {
                input.checked = isSelected;
                const item = input.closest(".question-pick");
                if (item) item.dataset.selected = isSelected ? "true" : "false";
            }
        }

        updateSelectionUi();
    }

    function updateSelectAllButton() {
        if (!selectAllQuestionsButton) return;
        selectAllQuestionsButton.disabled = searchPending();
        const list = filterPickerQuestions();
        if (!indexReady || list.length === 0) {
            selectAllQuestionsButton.hidden = true;
            return;
        }
        selectAllQuestionsButton.hidden = false;
        const allSelected = list.every(question => selectedQuestionIds.has(question.id));
        selectAllQuestionsButton.textContent = allSelected
            ? `候補${list.length}問の選択をすべて解除`
            : `候補${list.length}問をすべて選択`;
    }

    function renderPicker() {
        if (!questionPicker || pickerBody.hidden) return;
        questionPicker.replaceChildren();

        if (!indexReady) {
            if (questionPickerStatus) {
                questionPickerStatus.textContent = indexError
                    ? "問いを読み込めませんでした。"
                    : "読み込み中…";
                questionPickerStatus.dataset.empty = "false";
            }
            if (showMoreQuestions) showMoreQuestions.hidden = true;
            return;
        }

        const list = filterPickerQuestions();
        const shown = list.slice(0, visibleQuestionCount);
        const term = questionSearch?.value?.trim() ?? "";

        if (questionPickerStatus) {
            questionPickerStatus.dataset.empty = String(list.length === 0);
            if (searchPending()) {
                questionPickerStatus.textContent = "場面を読み込み中…";
            } else if (list.length === 0) {
                questionPickerStatus.textContent = term
                    ? `「${term}」に一致する問いがありません。別の言葉で探してみてください。`
                    : "条件に一致する問いがありません。";
            } else if (shown.length >= list.length) {
                questionPickerStatus.textContent = `${list.length}問を表示しています。`;
            } else {
                questionPickerStatus.textContent =
                    `${list.length}問中${shown.length}問を表示しています。`;
            }
        }

        for (const question of shown) {
            const item = document.createElement("li");
            item.className = "question-pick";
            item.dataset.selected = selectedQuestionIds.has(question.id) ? "true" : "false";

            const label = document.createElement("label");
            label.className = "question-pick-label";

            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.name = "question";
            checkbox.value = question.id;
            checkbox.checked = selectedQuestionIds.has(question.id);
            checkbox.dataset.questionId = question.id;
            checkbox.addEventListener("change", function () {
                setQuestionSelected(question.id, checkbox.checked);
            });

            const check = document.createElement("span");
            check.className = "question-pick-check";
            check.setAttribute("aria-hidden", "true");

            const text = document.createElement("span");
            text.className = "question-pick-text";

            const meta = document.createElement("span");
            meta.className = "question-pick-meta";

            const levelBadge = document.createElement("span");
            levelBadge.className = "level-badge";
            levelBadge.textContent = question.teacherText ? "先生作成・編集" : levelNames[question.level];
            meta.append(levelBadge);

            const labels = document.createElement("span");
            labels.className = "question-pick-labels";
            labels.textContent = question.labels
                .filter(value => value !== "student")
                .slice(0, 3)
                .map(labelName)
                .join("・");
            meta.append(labels);

            const questionText = document.createElement("span");
            questionText.className = "question-pick-question";
            questionText.textContent = question.question;

            text.append(meta, questionText);
            label.append(checkbox, check, text);
            item.append(label);

            const scenarioText = (question.scenario ?? scenarioById.get(question.id) ?? "").trim();
            if (scenarioText) {
                const detail = document.createElement("details");
                detail.className = "question-pick-detail";
                const summary = document.createElement("summary");
                summary.className = "question-pick-detail-summary";
                summary.textContent = "背景を見る";
                detail.append(summary);

                const block = document.createElement("div");
                block.className = "question-detail-block";
                const body = document.createElement("p");
                body.textContent = scenarioText;
                block.append(body);
                detail.append(block);
                item.append(detail);
            }

            questionPicker.append(item);
        }

        if (showMoreQuestions) {
            const remaining = list.length - shown.length;
            showMoreQuestions.hidden = remaining <= 0;
            showMoreQuestions.textContent = remaining > 0
                ? `もっと見る（残り${remaining}問）`
                : "もっと見る";
        }
    }

    function populateTopicFilter(useCategories = false) {
        if (!questionTopicFilter) return;
        const previous = useCategories && selectedThemes.size ? "@selected" : questionTopicFilter.value || "all";
        questionTopicFilter.replaceChildren();

        if (lessonPrep && selectedThemes.size) {
            const names = selectedThemeNames();
            const title = names.length === 1 ? names[0] : "選択したカテゴリー";
            questionTopicFilter.add(new Option(title + "（" + basePool().length + "問）", "@selected"));
        }
        const allOption = document.createElement("option");
        allOption.value = "all";
        allOption.textContent = "すべてのテーマ";
        questionTopicFilter.append(allOption);

        const pool = role === "student" ? basePool() : null;
        for (const label of topicLabels) {
            const count = pool ? pool.filter(q => q.labels.includes(label.id)).length : themeCount(label.id);
            if (count === 0) continue;
            const option = document.createElement("option");
            option.value = label.id;
            option.textContent = `${label.name}（${count}問）`;
            questionTopicFilter.append(option);
        }

        questionTopicFilter.value = [...questionTopicFilter.options].some(option => option.value === previous)
            ? previous
            : "all";
    }

    function renderAll() {
        renderThemes();
        renderLevelButtons();
        renderCountButtons();
        populateTopicFilter(lessonPrep);
        renderThemeSummary();
        renderPicker();
        updateSelectionUi();
    }

    function restoreEditSettings() {
        if (!editMode || !window.OmoiProgress?.read) return;
        const saved = window.OmoiProgress.read();
        if (!saved || saved.mode !== "student" || saved.version !== 3 || !saved.student) {
            return;
        }
        const settings = saved.student;

        selectedThemes.clear();
        for (const theme of Array.isArray(settings.themes) ? settings.themes : []) {
            if (labelsById.has(theme)) selectedThemes.add(theme);
        }

        selectedLevels.clear();
        for (const level of Array.isArray(settings.levels) ? settings.levels : []) {
            if ([2, 3, 4].includes(level)) selectedLevels.add(level);
        }

        countMode = settings.count === "all"
            ? "all"
            : String(Number.isInteger(settings.count) ? settings.count : 10);
        if (!["5", "10", "20", "all"].includes(countMode)) countMode = "10";

        avoidHeavy = settings.heavy === true;
        classroom = settings.classroom === true;
        if (avoidHeavyInput) avoidHeavyInput.checked = avoidHeavy;
        if (classroomInput) classroomInput.checked = classroom;

        selectedQuestionIds.clear();
        if (settings.source === "selection") {
            const hasCategoryMetadata =
                (Array.isArray(settings.themes) && settings.themes.length > 0) ||
                (Array.isArray(settings.levels) && settings.levels.length > 0) ||
                (settings.count && settings.count !== "all");
            const reclassified = avoidHeavy && Array.isArray(saved.ids) &&
                questions.some(q => q.sensitivity === 4 && saved.ids.includes(q.id));
            if (!hasCategoryMetadata || role === "student" || reclassified) {
                studentIndividual = role === "student";
                if (!studentIndividual) role = "teacher";
                roleChosen = true;
                const validIds = new Set(questions.map(question => question.id));
                for (const id of Array.isArray(saved.ids) ? saved.ids : []) {
                    if (validIds.has(id)) selectedQuestionIds.add(id);
                }
            } else if (!roleChosen) {
                role = "student";
                roleChosen = true;
            }
        } else if (!roleChosen) {
            // 編集で戻ってきた場合は役割選択を省略して設定画面を開く
            role = "student";
            roleChosen = true;
        }
    }

    function restoreFromParams() {
        const orderedDeckValue = window.OmoiShare.readOrderedDeckValue(params, window.location.hash);
        const hasParams = orderedDeckValue !== null || ["themes", "levels", "count", "heavy", "classroom", "sel"]
            .some(key => params.has(key));
        if (!hasParams) return;

        selectedThemes.clear();
        selectedLevels.clear();
        selectedQuestionIds.clear();
        countMode = "10";
        avoidHeavy = params.get("heavy") === "1" || params.get("heavy") === "true";
        classroom = classroomParam;

        const themeValues = (params.get("themes") || "")
            .split(",")
            .map(v => v.trim())
            .filter(v => /^[a-z][a-z_]{0,30}$/.test(v));
        for (const value of themeValues) {
            if (labelsById.has(value)) selectedThemes.add(value);
        }

        const levelValues = (params.get("pickerLevels") ?? params.get("levels") ?? "")
            .split(",")
            .map(v => Number(v.trim()))
            .filter(v => [2, 3, 4].includes(v));
        for (const value of levelValues) selectedLevels.add(value);

        const countParam = params.get("count");
        if (countParam === "all" || ["5", "10", "20"].includes(countParam)) {
            countMode = countParam;
        }

        // すべて外したセットを、自動選択に戻すのは先生が問数を選び直したときだけ。
        if (orderedDeckValue === "") countMode = "0";
        const idValues = window.OmoiShare.parseOrderedDeckIds(orderedDeckValue);
        if (idValues.length > 0) {
            selectedQuestionIds.clear();
            const validIds = new Set(questions.map(question => question.id));
            for (const id of idValues) {
                if (validIds.has(id)) selectedQuestionIds.add(id);
            }
        } else if (params.has("sel") && window.OmoiShare) {
            const indices = window.OmoiShare.decodeSharePayload(params.get("sel") || "");
            if (indices.length > 0) {
                selectedQuestionIds.clear();
                const byIndex = new Map(questions.map(q => [q.index, q]));
                for (const index of indices) {
                    const question = byIndex.get(index);
                    if (question) selectedQuestionIds.add(question.id);
                }
            }
        }
        if (selectedQuestionIds.size > 0) {
            if (role === "student") studentIndividual = true;
            else role = "teacher";
        }

        if (avoidHeavyInput) avoidHeavyInput.checked = avoidHeavy;
        if (classroomInput) classroomInput.checked = classroom;
        if (!role) role = "student";
        roleChosen = true;
    }

    function validateLabelsDocument(documentValue) {
        if (!documentValue || documentValue.version !== 1 ||
            !Array.isArray(documentValue.labels)) {
            throw new Error("Invalid labels document.");
        }
        const map = new Map();
        for (const label of documentValue.labels) {
            if (!label || typeof label.id !== "string" || typeof label.name !== "string" ||
                !["audience", "topic"].includes(label.kind)) {
                throw new Error("Invalid label definition.");
            }
            map.set(label.id, label);
        }
        return map;
    }

    function validateFilterDocument(documentValue, labelMap) {
        if (!documentValue || documentValue.version !== 1 ||
            !Array.isArray(documentValue.questions)) {
            throw new Error("Invalid question filter index.");
        }
        const seenIndices = new Set();
        return documentValue.questions.map(question => {
            if (!question || typeof question.id !== "string" || !question.id.trim() ||
                !Number.isInteger(question.index) || question.index < 0 ||
                !Number.isInteger(question.level) || ![2, 3, 4].includes(question.level) ||
                !Number.isInteger(question.sensitivity) ||
                question.sensitivity < 1 || question.sensitivity > 4 ||
                !Array.isArray(question.labels) || question.labels.length === 0 ||
                question.labels.some(label => !labelMap.has(label)) ||
                typeof question.question !== "string" || !question.question.trim() ||
                typeof question.reading !== "string") {
                throw new Error("Invalid question filter entry.");
            }
            if (seenIndices.has(question.index)) {
                throw new Error("Duplicate question index.");
            }
            seenIndices.add(question.index);
            return {
                index: question.index,
                id: question.id,
                level: question.level,
                sensitivity: question.sensitivity,
                labels: question.labels,
                question: question.question,
                reading: question.reading
            };
        }).sort((left, right) => left.index - right.index);
    }

    async function load() {
        setLoadingState();

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const [labelsResponse, filterResponse] = await Promise.all([
                fetch("../../データ/索引/labels.json", { signal: controller.signal }),
                fetch("../../データ/索引/question-filter-index.json", { signal: controller.signal })
            ]);
            if (!labelsResponse.ok || !filterResponse.ok) {
                throw new Error("Labels or question filter request failed.");
            }
            const [labelsDocument, filterDocument] = await Promise.all([
                labelsResponse.json(),
                filterResponse.json().then(window.OmoiPublished?.index)
            ]);

            labelsById = validateLabelsDocument(labelsDocument);
            topicLabels = [...labelsById.values()]
                .filter(label => label.kind === "topic")
                .sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
            questions = validateFilterDocument(filterDocument, labelsById);
            if (roleParam === "teacher" && params.has("draft")) {
                const cards = window.OmoiLessonCards;
                questions = cards.apply(questions, cards.read(params));
            }

            loadScenarios().then(() => {
                scenariosPending = false;
                if (lessonPrep && indexReady && selectedQuestionIds.size && pickerBody.hidden) renderSelectedQuestions();
                if (!indexReady || !pickerBody || pickerBody.hidden) return;
                const active = document.activeElement;
                const focusedId = questionPicker?.contains(active) && active.dataset.questionId;
                renderPicker();
                updateSelectAllButton();
                if (focusedId) {
                    const match = questionPicker.querySelector('input[data-question-id="' + CSS.escape(focusedId) + '"]');
                    (match || questionSearch)?.focus({ preventScroll: true });
                }
            });

            const validLabelIds = new Set(topicLabels.map(label => label.id));
            for (const id of [...selectedThemes]) {
                if (!validLabelIds.has(id)) selectedThemes.delete(id);
            }
            const validQuestionIds = new Set(questions.map(question => question.id));
            for (const id of [...selectedQuestionIds]) {
                if (!validQuestionIds.has(id)) selectedQuestionIds.delete(id);
            }

            restoreEditSettings();
            restoreFromParams();
            restoreFromHistory();
            // 旧URLは役割を指定せず、個別の問いだけで先生の設定に戻る。
            if (!lessonPrep && role === "teacher") {
                lessonPrep = true;
                setupLessonPrep();
            }
            // 保存・共有された固定セットにも現在の安全設定を適用する。
            // 全て該当したときは自動抽出に戻さない。
            const removed = avoidHeavy
                ? questions.filter(q => q.sensitivity === 4 && selectedQuestionIds.has(q.id))
                : [];
            for (const question of removed) selectedQuestionIds.delete(question.id);
            if (removed.length && !selectedQuestionIds.size) countMode = "0";
            if (purpose === "live") classroom = true;

            indexReady = true;
            if (lessonPrep) classroomInput.disabled = false;
            indexError = "";
            visibleQuestionCount = pageSize;
            if (avoidHeavyInput) avoidHeavyInput.checked = avoidHeavy;
            if (classroomInput) classroomInput.checked = classroom;

            hideError();
            if (removed.length) showError(`安全設定に合わせて、重い内容に分類された問いを${removed.length}問除外しました。セットを確認してください。`, false);
            renderAll();
            if (roleChosen) showSettingsStep();
            else showRoleStep();
        } catch (error) {
            console.error("Omoi: 学校・若者向けの設定を読み込めませんでした。", error);
            indexReady = false;
            indexError = controller.signal.aborted
                ? "読み込みに時間がかかっています。接続を確認してください。"
                : "問いを読み込めませんでした。接続を確認してください。";
            if (!controller.signal.aborted) controller.abort();
            showError(indexError, true);
            renderThemeSummary();
            renderSummary();
            renderPicker();
        } finally {
            clearTimeout(timeout);
        }
    }

    function ensureLoad() {
        if (indexReady) return Promise.resolve();
        if (!indexPromise) {
            indexPromise = load().finally(() => {
                indexPromise = null;
            });
        }
        return indexPromise;
    }

    function redirect(url) {
        window.location.href = url.toString();
    }

    function buildStartUrl() {
        const isTeacher = role === "teacher";
        const url = new URL(isTeacher ? "student-preview.html" : "../対話/question.html", window.location.href);
        url.search = "";
        url.searchParams.set("mode", "student");
        if (isTeacher) {
            url.searchParams.set("role", role);
            if (params.has("draft")) url.searchParams.set("draft", params.get("draft"));
            if (purpose) url.searchParams.set("purpose", purpose);
        }

        if (manualSelection()) {
            window.OmoiShare.setOrderedDeckIds(url, [...selectedQuestionIds]);
            if (!isTeacher) url.searchParams.set("role", "student");
            if (selectedThemes.size) url.searchParams.set("themes", [...selectedThemes].join(","));
            if (countMode !== "0") url.searchParams.set("count", countMode);
            if (isTeacher && selectedLevels.size) {
                url.searchParams.set("pickerLevels", [...selectedLevels].sort().join(","));
            } else if (selectedLevels.size) {
                url.searchParams.set("levels", [...selectedLevels].sort().join(","));
            }
        } else {
            if (selectedThemes.size > 0) {
                const order = new Map(topicLabels.map((label, index) => [label.id, index]));
                url.searchParams.set(
                    "themes",
                    [...selectedThemes]
                        .sort((left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0))
                        .join(",")
                );
            }
            if (selectedLevels.size > 0) {
                url.searchParams.set(
                    "levels",
                    [...selectedLevels].sort((left, right) => left - right).join(",")
                );
            }
            url.searchParams.set("count", countMode);
        }

        if (avoidHeavy) url.searchParams.set("heavy", "1");
        if (classroom) {
            url.searchParams.set("classroom", "1");
        }
        if (fromSchool && !isTeacher) url.searchParams.set("from", "school");
        return url;
    }

    levelButtons.forEach(button => {
        button.addEventListener("click", function () {
            if (!indexReady) return;
            const value = button.dataset.studentLevel;
            if (value === "all") {
                selectedLevels.clear();
            } else {
                const level = Number(value);
                if (selectedLevels.has(level)) selectedLevels.delete(level);
                else selectedLevels.add(level);
            }
            renderLevelButtons();
            renderThemes();
            populateTopicFilter();
            renderPicker();
            renderThemeSummary();
            updateSelectionUi();
        });
    });

    countButtons.forEach(button => {
        button.addEventListener("click", function () {
            if (!indexReady) return;
            countMode = button.dataset.studentCount || "10";
            renderCountButtons();
            renderSummary();
        });
    });

    if (avoidHeavyInput) {
        avoidHeavyInput.addEventListener("change", function () {
            avoidHeavy = avoidHeavyInput.checked;
            renderThemes();
            populateTopicFilter();
            renderPicker();
            renderThemeSummary();
            updateSelectionUi();
        });
    }

    if (classroomInput) {
        classroomInput.addEventListener("change", function () {
            classroom = classroomInput.checked;
            saveSettings();
            if (classroom && avoidHeavyInput && !avoidHeavyInput.checked) {
                // 個別に選んだ問いがあるときも、選択済みの問いを外さずに済む場合は除外を有効にする。
                if (manualSelection() && individuallySelectedQuestions().some(q => q.sensitivity === 4)) return;
                avoidHeavyInput.checked = true;
                avoidHeavy = true;
                renderThemes();
                populateTopicFilter();
                renderPicker();
                renderThemeSummary();
                updateSelectionUi();
            }
        });
    }

    if (questionSearch) {
        questionSearch.addEventListener("input", function () {
            visibleQuestionCount = pageSize;
            renderPicker();
            updateSelectAllButton();
        });
        questionSearch.addEventListener("search", function () {
            visibleQuestionCount = pageSize;
            renderPicker();
            updateSelectAllButton();
        });
        questionSearch.addEventListener("focus", function () {
            renderPicker();
        });
    }

    if (questionTopicFilter) {
        questionTopicFilter.addEventListener("change", function () {
            visibleQuestionCount = pageSize;
            renderPicker();
            updateSelectAllButton();
        });
    }

    if (selectAllQuestionsButton) {
        selectAllQuestionsButton.addEventListener("click", function () {
            const list = filterPickerQuestions();
            if (list.length === 0) return;
            const allSelected = list.every(question => selectedQuestionIds.has(question.id));
            for (const question of list) {
                if (allSelected) selectedQuestionIds.delete(question.id);
                else selectedQuestionIds.add(question.id);
            }
            renderPicker();
            updateSelectionUi();
        });
    }

    if (showMoreQuestions) {
        showMoreQuestions.addEventListener("click", function () {
            visibleQuestionCount += pageSize;
            renderPicker();
        });
    }

    if (clearThemesButton) {
        clearThemesButton.addEventListener("click", function () {
            if (selectedThemes.size === 0) return;
            selectedThemes.clear();
            renderThemes();
            populateTopicFilter();
            renderThemeSummary();
            updateSelectionUi();
            const firstCheckbox = themeGroupsElement?.querySelector('input[type="checkbox"]');
            if (firstCheckbox && typeof firstCheckbox.focus === "function") {
                firstCheckbox.focus();
            }
        });
    }

    if (clearQuestionsButton) {
        clearQuestionsButton.addEventListener("click", function () {
            if (selectedQuestionIds.size === 0) return;
            selectedQuestionIds.clear();
            renderPicker();
            updateSelectionUi();
            if (lessonPrep && pickerBody.hidden) togglePickerButton.focus();
            else if (questionSearch && typeof questionSearch.focus === "function") {
                questionSearch.focus();
            }
        });
    }

    if (exitIndividualModeButton) {
        exitIndividualModeButton.addEventListener("click", function () {
            if (selectedQuestionIds.size === 0) return;
            selectedQuestionIds.clear();
            if (lessonPrep) pickerBody.hidden = true;
            renderPicker();
            updateSelectionUi();
            const firstTheme = themeGroupsElement?.querySelector(lessonPrep ? ".prep-default" : 'input[name="theme-group"]');
            if (firstTheme && typeof firstTheme.focus === "function") {
                firstTheme.focus();
            }
        });
    }

    if (togglePickerButton) {
        togglePickerButton.addEventListener("click", function () {
            if (role !== 'teacher' || !pickerBody) return;
            pickerBody.hidden = !pickerBody.hidden;
            if (lessonPrep) {
                if (!pickerBody.hidden) {
                    if (!selectedQuestionIds.size) populateTopicFilter(true);
                    visibleQuestionCount = pageSize;
                    renderPicker();
                }
                updateSelectionUi();
                togglePickerButton.scrollIntoView({block: "nearest"});
            }
        });
    }

    studentRoleButton?.addEventListener("click", function () {
        role = "student";
        if (countMode === "0") countMode = "10";
        selectedQuestionIds.clear();
        studentIndividual = false;
        showSettingsStep();
        if (!indexReady) ensureLoad();
    });

    if (backToRole) {
        backToRole.addEventListener("click", function () {
            if (fromSchool) {
                redirect(new URL("../../school/", window.location.href));
                return;
            }
            showRoleStep();
            const first = roleStep?.querySelector('[data-student-role]');
            if (first && typeof first.focus === "function") first.focus();
        });
    }

    if (retryLoadButton) {
        retryLoadButton.addEventListener("click", ensureLoad);
    }

    if (nextButton) {
        nextButton.addEventListener("click", function () {
            if (nextButton.disabled || !indexReady) return;
            const url = buildStartUrl();
            if (url) redirect(url);
        });
    }

    if (quickStartButton) {
        quickStartButton.addEventListener("click", function () {
            const isTeacher = role === "teacher";
            const url = new URL(isTeacher ? "student-preview.html" : "../対話/question.html", window.location.href);
            url.search = "";
            url.searchParams.set("mode", "student");
            if (isTeacher) url.searchParams.set("role", "teacher");
            if (avoidHeavy || isTeacher) url.searchParams.set("heavy", "1");
            if (classroom || isTeacher) url.searchParams.set("classroom", "1");
            if (fromSchool && !isTeacher) url.searchParams.set("from", "school");
            redirect(url);
        });
    }

    if (lessonPrep) setupLessonPrep();
    if (roleChosen) showSettingsStep();
    else renderRoleNavigation();
    setLoadingState();
    ensureLoad();
    // E2E がクリック可能になるタイミングを判定できるよう、初期化完了を記録する。
    document.documentElement.dataset.studentSelectReady = "true";
})();
