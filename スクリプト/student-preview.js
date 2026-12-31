(() => {
    const params = new URLSearchParams(window.location.search);
    const shared = params.has("lesson");
    const role = shared ? "teacher" : params.get("role") || "";
    const purposeParam = params.get("purpose");
    const purpose = role === "teacher" && ["live", "worksheet"].includes(purposeParam) ? purposeParam : "";

    const backLink = document.getElementById("backLink");
    const previewSummary = document.getElementById("previewSummary");
    const previewCount = document.getElementById("previewCount");
    const previewList = document.getElementById("previewList");
    const previewTotal = document.getElementById("previewTotal");
    const previewBreakdown = document.getElementById("previewBreakdown");
    const startButton = document.getElementById("startButton");
    const classroomLive = document.getElementById("classroomLive");
    const classroomLiveStart = document.getElementById("classroomLiveStart");
    const classroomPassword = document.getElementById("classroomPassword");
    const classroomRosterNumberRequired = document.getElementById("classroomRosterNumberRequired");
    const shareButton = document.getElementById("shareButton");
    const printButton = document.getElementById("printButton");
    const previewShareStatus = document.getElementById("previewShareStatus");
    const previewError = document.getElementById("previewError");
    const previewErrorText = document.getElementById("previewErrorText");
    const retryLoadButton = document.getElementById("retryLoadButton");
    const saveLesson = document.getElementById("saveLesson");
    const lessonName = document.getElementById("lessonName");
    const lessonStatus = document.getElementById("lessonStatus");

    const levelNames = { 2: "低", 3: "中", 4: "高" };

    let labelsById = new Map();
    let topicLabels = [];
    let questions = [];
    let deck = [];
    let scenarioById = new Map();
    let loadPromise = null;

    function parseThemeParameter(value) {
        if (typeof value !== "string" || value.trim() === "") return [];
        return [...new Set(
            value.split(",")
                .map(theme => theme.trim())
                .filter(theme => /^[a-z][a-z_]{0,30}$/.test(theme))
        )].slice(0, 24);
    }

    function parseLevelsParameter(value) {
        if (typeof value !== "string" || value.trim() === "") return [];
        return [...new Set(
            value.split(",")
                .map(v => Number(v.trim()))
                .filter(v => [2, 3, 4].includes(v))
        )].sort((a, b) => a - b);
    }

    function parseCountParameter(value) {
        if (value === "all") return "all";
        if (typeof value !== "string" || !/^[0-9]{1,3}$/.test(value)) return null;
        const count = Number(value);
        return count >= 1 && count <= 200 ? count : null;
    }

    const selectedThemes = parseThemeParameter(params.get("themes"));
    const selectedLevels = parseLevelsParameter(params.get("levels"));
    const countParam = parseCountParameter(params.get("count"));
    const cloud = window.OmoiSharedLessons;
    const cards = window.OmoiLessonCards;
    const addQuestion = document.getElementById("addQuestion");
    let draft = null;
    let draftFailed = false;
    let refreshCloud;

    function lessonDeck() {
        const edits = cards.collect(deck);
        return { ids: deck.map(q => q.id), heavy, ...(edits.length ? { edits } : {}) };
    }

    let heavy = params.get("heavy") === "1" || params.get("heavy") === "true";
    const classroom = purpose === "live" || params.get("classroom") === "1" || params.get("classroom") === "true";
    const canStartClassroomLive = role === "teacher" && purpose !== "worksheet";
    const lessonMode = document.getElementById("lessonMode");
    const classroomReturnKey = "omoi-classroom-deck-return";
    const returnToken = !shared && role === "teacher" ? params.get("deckReturn") : null;
    const orderedDeckValue = shared ? null : window.OmoiShare.readOrderedDeckValue(params, window.location.hash)
        ?? readReturnedDeck();
    let explicitDeck = orderedDeckValue !== null || params.has("sel");
    let explicitlyEmptied = orderedDeckValue === "";
    let selectionIds = window.OmoiShare.parseOrderedDeckIds(orderedDeckValue);
    const selectionIndices = !shared && !selectionIds.length && params.has("sel") && window.OmoiShare
        ? window.OmoiShare.decodeSharePayload(params.get("sel") ?? "")
        : [];

    function readReturnedDeck() {
        if (!returnToken) return null;
        try {
            const saved = JSON.parse(sessionStorage.getItem(classroomReturnKey));
            return saved?.token === returnToken && typeof saved.value === "string" ? saved.value : null;
        } catch {
            return null;
        }
    }

    function classroomReturnUrl() {
        const url = new URL(window.location.href);
        if (!url.hash.startsWith("#ids=")) return url.href;

        const value = window.OmoiShare.readOrderedDeckValue(url.searchParams, url.hash);
        try {
            // 授業ルームは戻り先をクエリで受け取るので、大きいセットを
            // URLに入れ直さず、同じタブに戻ったときだけ復元する。
            const token = crypto.randomUUID();
            sessionStorage.setItem(classroomReturnKey, JSON.stringify({ token, value }));
            url.hash = "";
            url.searchParams.set("deckReturn", token);
            return url.href;
        } catch {
            // 保存できない環境では長いURLを送らず、授業設定に戻す。
            const settingsUrl = new URL("student-select.html", window.location.href);
            settingsUrl.searchParams.set("role", "teacher");
            if (purpose) settingsUrl.searchParams.set("purpose", purpose);
            selectionParams(settingsUrl);
            return settingsUrl.href;
        }
    }

    function showError(message, canRetry = true) {
        if (previewError) previewError.hidden = false;
        if (previewErrorText) previewErrorText.textContent = message;
        if (retryLoadButton) retryLoadButton.hidden = !canRetry;
    }

    function hideError() {
        if (previewError) previewError.hidden = true;
    }

    function shuffle(list) {
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list;
    }

    function resolveDeck(edits) {
        if (selectionIds.length > 0) {
            const byId = new Map(cards.apply(questions, edits).map(question => [question.id, question]));
            return selectionIds.map(id => byId.get(id)).filter(Boolean);
        }
        if (selectionIndices.length > 0) {
            const seen = new Set();
            const selected = [];
            const byIndex = new Map(questions.map(q => [q.index, q]));
            for (const index of selectionIndices) {
                const question = byIndex.get(index);
                if (!question || seen.has(question.id)) continue;
                seen.add(question.id);
                selected.push(question);
            }
            return selected;
        }
        if (explicitDeck || returnToken) return [];

        const themeSet = new Set(selectedThemes);
        const levelSet = new Set(selectedLevels);
        const pool = questions.filter(question => {
            if (!Array.isArray(question.labels)) return false;
            if (themeSet.size > 0) {
                if (!question.labels.some(label => themeSet.has(label))) return false;
            } else if (!question.labels.includes("student")) {
                return false;
            }
            if (levelSet.size > 0 && !levelSet.has(question.level)) return false;
            if (heavy && question.sensitivity === 4) return false;
            return true;
        });
        shuffle(pool);
        if (countParam === "all" || countParam === null) return pool;
        return pool.slice(0, countParam);
    }

    function selectionParams(url) {
        if (draft) url.searchParams.set("draft", draft);
        if (selectedThemes.length > 0) url.searchParams.set("themes", selectedThemes.join(","));
        if (selectedLevels.length > 0) url.searchParams.set("levels", selectedLevels.join(","));
        if (countParam) url.searchParams.set("count", String(countParam));
        if (heavy) url.searchParams.set("heavy", "1");
        if (classroom) url.searchParams.set("classroom", "1");
    }

    function pickerParams(url) {
        const levels = parseLevelsParameter(params.get("pickerLevels"));
        if (levels.length) url.searchParams.set("pickerLevels", levels.join(","));
    }

    function syncUrl() {
        const state = lessonDeck();
        try {
            draft = state.edits ? cards.save(state.edits, draft || undefined) : null;
            draftFailed = false;
        } catch {
            draftFailed = true;
            draft = cards.token(); // 復元時に誤って編集前の本文を表示しない。
            showError("編集内容をタブに保存できません。「準備を完了」を押すか、ブラウザの保存設定をご確認ください。", false);
        }
        const url = new URL(window.location.href);
        url.search = "";
        url.hash = "";
        url.searchParams.set("mode", "student");
        if (role) url.searchParams.set("role", role);
        if (purpose) url.searchParams.set("purpose", purpose);
        // 条件だけで作る新規セットと、すべて外した空のセットを区別する。
        if (deck.length) window.OmoiShare.setOrderedDeckIds(url, deck.map(q => q.id));
        else url.searchParams.set("ids", "");
        selectionParams(url);
        pickerParams(url);
        cloud.addParams(url, state);
        history.replaceState(null, "", url.toString());
    }

    function buildQuestionUrl() {
        const url = new URL("../対話/question.html", window.location.href);
        url.search = "";
        url.searchParams.set("mode", "student");
        window.OmoiShare.setOrderedDeckIds(url, deck.map(q => q.id));
        selectionParams(url);
        return url;
    }

    function backUrl() {
        const url = new URL("student-select.html", window.location.href);
        url.search = "";
        if (role) url.searchParams.set("role", role);
        if (purpose) url.searchParams.set("purpose", purpose);
        selectionParams(url);
        pickerParams(url);
        // 手で外した問いは、設定に戻ったときも候補から選び直さない。
        if (explicitlyEmptied) {
            url.searchParams.set("ids", "");
        } else if (explicitDeck && deck.length) {
            window.OmoiShare.setOrderedDeckIds(url, deck.map(question => question.id));
        }
        return url.toString();
    }

    function renderSummary() {
        const parts = [];
        if (explicitDeck) {
            parts.push("選んだ問い");
            if (heavy) parts.push("重い内容を除外");
        } else {
            if (selectedThemes.length > 0) parts.push(`${selectedThemes.length}カテゴリー`);
            else parts.push("学校・若者向け");
            if (selectedLevels.length > 0) {
                parts.push(`${selectedLevels.map(l => levelNames[l]).join("・")}`);
            } else {
                parts.push("すべての深さ");
            }
            if (countParam !== "all" && countParam !== null) parts.push(`${countParam}問`);
            else parts.push("すべて");
            if (heavy) parts.push("重い内容を除外");
        }
        if (classroom) parts.push("授業モード");
        if (role === "teacher") parts.push("教師");
        if (previewSummary) previewSummary.textContent = parts.join("・");
    }

    function updateDeck() {
        lessonStatus.textContent = "";
        refreshCloud?.();
        explicitDeck = true;
        explicitlyEmptied = deck.length === 0;
        syncUrl();
        renderSummary();
        renderList();
        renderAction();
    }

    function moveButton(index, offset) {
        const button = document.createElement("button");
        const target = index + offset;
        button.type = "button";
        button.className = "student-preview-move";
        button.textContent = offset < 0 ? "↑" : "↓";
        button.setAttribute("aria-label", `${index + 1}問目を${offset < 0 ? "上" : "下"}へ移動`);
        button.disabled = target < 0 || target >= deck.length;
        button.addEventListener("click", () => {
            [deck[index], deck[target]] = [deck[target], deck[index]];
            updateDeck();
            const buttons = previewList.children[target].querySelectorAll(".student-preview-move");
            const next = buttons[offset < 0 ? 0 : 1];
            (next.disabled ? buttons[offset < 0 ? 1 : 0] : next).focus();
            previewCount.textContent = `${index + 1}問目を${target + 1}問目に移動しました`;
        });
        return button;
    }

    function scenarioOf(question) {
        return question.teacherText ? question.scenario : scenarioById.get(question.id) || "";
    }

    const editor = document.getElementById("questionEditor");
    const promptInput = document.getElementById("editQuestion");
    const scenarioInput = document.getElementById("editScenario");
    const undo = document.getElementById("undoQuestion");
    let editIndex;
    function openEditor(index) {
        editIndex = index;
        const question = deck[index];
        document.getElementById("editorTitle").textContent = question ? (index + 1) + "問目を編集" : "問いを追加";
        promptInput.value = question?.question || "";
        promptInput.setCustomValidity("");
        scenarioInput.value = question ? scenarioOf(question) : "";
        undo.hidden = !question?.teacherText || cards.own(question.id);
        editor.showModal();
        promptInput.focus();
    }

    function finishEdit(question) {
        deck[editIndex] = question;
        editor.close();
        updateDeck();
        previewList.children[editIndex].querySelector(".student-preview-edit").focus();
    }

    if (role === "teacher") {
        addQuestion.addEventListener("click", () => openEditor(deck.length));
        document.getElementById("cancelQuestion").addEventListener("click", () => editor.close());
        promptInput.addEventListener("input", () => promptInput.setCustomValidity(""));
        undo.addEventListener("click", () => {
            const original = questions.find(q => q.id === deck[editIndex]?.id);
            if (original) finishEdit(original);
        });
        document.getElementById("editQuestionForm").addEventListener("submit", event => {
            event.preventDefault();
            const question = promptInput.value.trim();
            const scenario = scenarioInput.value.trim();
            if (!question) {
                promptInput.setCustomValidity("問いを入力してください。");
                promptInput.reportValidity();
                return;
            }
            const id = deck[editIndex]?.id || "own-" + cards.token();
            const original = questions.find(q => q.id === id);
            if (original && question === original.question && scenario === scenarioOf(original)) {
                finishEdit(original);
                return;
            }
            const edited = cards.apply(original ? [original] : [], [{ id, question, scenario }]);
            finishEdit(edited[0]);
        });
    }

    function renderList() {
        if (!previewList) return;
        previewList.replaceChildren();
        deck.forEach((question, index) => {
            const item = document.createElement("li");
            item.className = "student-preview-item";

            const main = document.createElement("div");
            main.className = "student-preview-item-main";

            const meta = document.createElement("div");
            meta.className = "student-preview-meta";

            const num = document.createElement("span");
            num.className = "student-preview-num";
            num.textContent = String(index + 1);

            const level = document.createElement("span");
            level.className = "level-badge";
            level.textContent = `${levelNames[question.level] ?? question.level}`;
            if (question.teacherText) level.textContent = cards.own(question.id) ? "先生作成" : "編集済み";
            meta.append(num, level);
            if (role === "teacher") {
                const edit = document.createElement("button");
                edit.type = "button";
                edit.className = "student-preview-edit";
                edit.textContent = "編集";
                edit.setAttribute("aria-label", (index + 1) + "問目を編集");
                edit.addEventListener("click", () => openEditor(index));
                meta.append(edit);
            }

            if (question.sensitivity === 4) {
                const heavyBadge = document.createElement("span");
                heavyBadge.className = "student-preview-badge student-preview-badge-heavy";
                heavyBadge.textContent = "重い内容";
                meta.append(heavyBadge);
            }

            const text = document.createElement("p");
            text.className = "student-preview-question";
            text.textContent = question.question;

            const scenario = scenarioOf(question);
            if (scenario) {
                const scenarioBlock = document.createElement("p");
                scenarioBlock.className = "student-preview-scenario";
                scenarioBlock.textContent = scenario;
                main.append(meta, scenarioBlock, text);
            } else {
                main.append(meta, text);
            }

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "student-preview-remove";
            remove.textContent = "×";
            remove.setAttribute("aria-label", `${index + 1}問目「${question.question}」をセットから外す`);
            remove.addEventListener("click", () => {
                deck = deck.filter(q => q.id !== question.id);
                updateDeck();
                if (deck.length > 0) {
                    const items = previewList.querySelectorAll(".student-preview-remove");
                    const target = items[Math.min(index, items.length - 1)];
                    if (target) target.focus();
                } else {
                    backLink?.focus();
                }
            });

            const controls = document.createElement("div");
            controls.className = "student-preview-controls";
            controls.append(remove);
            if (role === "teacher" && deck.length > 1) {
                controls.append(moveButton(index, -1), moveButton(index, 1));
            }
            item.append(main, controls);
            previewList.append(item);
        });
    }

    function renderAction() {
        const count = deck.length;
        const teacherText = deck.some(q => q.teacherText);
        document.getElementById("teacherTextNote").hidden = !teacherText;
        if (backLink && draftFailed) backLink.removeAttribute("href");
        else if (backLink) backLink.href = backUrl();
        if (previewCount) previewCount.textContent = count > 0 ? `${count}問` : "0問";
        if (previewTotal) previewTotal.textContent = `${count}問`;
        if (previewBreakdown) {
            previewBreakdown.textContent = count > 0
                ? "このセットで始められます"
                : role === "teacher" ? "「＋ 問いを追加」か設定から問いを選んでください。" : "問いがありません。設定に戻って選び直してください。";
        }
        if (startButton) startButton.disabled = !count || draftFailed;
        if (classroomLiveStart) {
            classroomLiveStart.disabled = !canStartClassroomLive || count === 0 || classroomLiveStart.dataset.liveBusy === "1";
        }
        shareButton.hidden = teacherText;
        shareButton.disabled = !count || teacherText;
        if (printButton) printButton.disabled = !count || draftFailed;
        saveLesson.querySelector("button").disabled = count === 0;
    }

    async function load() {
        renderSummary();
        let edits = [];
        if (shared) {
            try {
                const lesson = await cloud.load(params.get("lesson"));
                explicitDeck = true;
                selectionIds = lesson.ids;
                heavy = lesson.heavy;
                edits = lesson.edits;
                explicitlyEmptied = false;
                backLink.textContent = "← 問いを選び直す";
            } catch (error) {
                showError(error.message, error.status !== 404);
                previewSummary.textContent = "共有セットを開けませんでした。";
                previewBreakdown.textContent = "共有リンクを確認してください。";
                backLink.href = "teacher-dashboard.html";
                backLink.textContent = "← 教師向けダッシュボードへ";
                return;
            }
        }
        if (!shared && role === "teacher") {
            try {
                if (params.has("localLesson")) {
                    edits = window.OmoiTeacherDecks.localEdits(params.get("localLesson"));
                } else {
                    edits = cards.read(params);
                    draft = params.get("draft");
                }
            } catch {
                showError("編集内容を復元できません。共有リンクか保存したセットから開き直してください。", false);
                backLink.href = "teacher-dashboard.html";
                return;
            }
        }
        try {
            const [labelsRes, filterRes, indexRes] = await Promise.all([
                fetch("../../データ/索引/labels.json"),
                fetch("../../データ/索引/question-filter-index.json"),
                fetch("../../データ/索引/questions-index.json").catch(() => null)
            ]);
            if (!labelsRes.ok || !filterRes.ok) throw new Error("load failed");
            const [labelsDoc, filterDoc] = await Promise.all([labelsRes.json(), filterRes.json().then(window.OmoiPublished?.index)]);
            labelsById = new Map((labelsDoc.labels ?? []).map(label => [label.id, label]));
            topicLabels = (labelsDoc.labels ?? [])
                .filter(label => label.kind === "topic")
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            questions = Array.isArray(filterDoc.questions) ? filterDoc.questions : [];
            if (indexRes && indexRes.ok) {
                const indexDoc = await indexRes.json().then(window.OmoiPublished?.index);
                const all = Array.isArray(indexDoc.questions) ? indexDoc.questions : [];
                scenarioById = new Map(
                    all
                        .filter(question => typeof question?.id === "string" && typeof question?.scenario === "string")
                        .map(question => [question.id, question.scenario.trim()])
                );
            }
            deck = resolveDeck(edits);
            const previousLength = deck.length;
            const missing = selectionIds.length > previousLength ? selectionIds.length - previousLength : 0;
            if (heavy) deck = deck.filter(question => question.sensitivity !== 4);
            const removed = previousLength - deck.length;
            hideError();
            if (removed || missing) {
                explicitDeck = true;
                explicitlyEmptied = deck.length === 0;
                const notices = [];
                if (missing) notices.push(`公開されていない問いを${missing}問除外しました。`);
                if (removed) notices.push(`安全設定に合わせて、重い内容に分類された問いを${removed}問除外しました。`);
                notices.push(deck.length ? "残りのセットを確認してください。" : "設定から問いを選び直してください。");
                showError(notices.join(""), false);
            }
            if (role === "teacher") {
                saveLesson.hidden = false;
                document.getElementById("jumpToLesson").hidden = purpose === "worksheet";
                addQuestion.hidden = false;
                refreshCloud = cloud.init(lessonDeck, {
                    onChange() {
                        explicitDeck = true;
                        syncUrl();
                        renderSummary();
                        renderAction();
                    },
                    lock(busy) {
                        addQuestion.disabled = busy;
                        previewList.inert = busy;
                        document.querySelector(".student-preview-actions").inert = busy;
                    }
                });
            }
            if (returnToken && orderedDeckValue === null) {
                showError("直前の授業セットを復元できませんでした。設定から選び直してください。", false);
            } else {
                syncUrl();
            }
            renderSummary();
            renderList();
            renderAction();
        } catch (error) {
            console.error("Omoi: preview load failed", error);
            showError("問いを読み込めませんでした。接続を確認してください。", true);
            if (previewTotal) previewTotal.textContent = "—";
            if (previewBreakdown) previewBreakdown.textContent = "問いを読み込めませんでした";
            if (startButton) startButton.disabled = true;
        }
    }

    function ensureLoad() {
        if (!loadPromise) loadPromise = load().finally(() => { loadPromise = null; });
        return loadPromise;
    }

    if (retryLoadButton) {
        retryLoadButton.addEventListener("click", () => ensureLoad());
    }
    if (startButton) {
        startButton.hidden = Boolean(purpose);
        startButton.addEventListener("click", () => {
            if (startButton.disabled || deck.length === 0) return;
            // 先生自身が始めたときだけ、設定を変えた後の戻り先を教師用にする。
            const url = buildQuestionUrl();
            if (role === "teacher") url.searchParams.set("role", role);
            window.location.href = url.href;
        });
    }

    if (role === "teacher") {
        if (purpose !== "worksheet") {
            document.getElementById("studentDistribution").append(shareButton);
            document.title = "授業の準備 - Omoi School";
            document.querySelector("h1").textContent = "授業の準備";
            document.getElementById("previewLead").textContent = "問いを編集し、授業で使う順番に並べてください。";
        }
        shareButton.textContent = purpose === "worksheet" ? "生徒用リンク" : "生徒用リンクをコピー";
        lessonName.addEventListener("input", () => { lessonStatus.textContent = ""; });
        document.getElementById("saveLessonForm").addEventListener("submit", event => {
            event.preventDefault();
            if (!deck.length) return;
            const name = lessonName.value.trim();
            if (!name) {
                lessonStatus.textContent = "セット名を入力してください。";
                lessonName.focus();
                return;
            }
            try {
                const saved = window.OmoiTeacherDecks.save({ name, ...lessonDeck() });
                lessonStatus.textContent = saved ? `「${name}」を保存しました（${deck.length}問）。` : "上書きをキャンセルしました。";
                saveLesson.querySelector("a").hidden = false;
            } catch {
                lessonStatus.textContent = "保存できませんでした。ブラウザの保存設定と空き容量を確認してください。";
            }
        });
    }

    if (canStartClassroomLive && classroomLive && classroomLiveStart) {
        const liveChoice = lessonMode.querySelector('[value="live"]');
        lessonMode.hidden = false;
        if (purpose === "live") liveChoice.checked = true;
        startButton.textContent = "通常で始める";
        function applyLessonMode() {
            classroomLive.hidden = classroomLiveStart.hidden = !liveChoice.checked;
            startButton.hidden = liveChoice.checked;
        }
        lessonMode.addEventListener("change", applyLessonMode);
        applyLessonMode();
        const peek = document.getElementById("peekPassword");
        const reveal = () => { classroomPassword.type = "text"; };
        const conceal = () => { classroomPassword.type = "password"; };
        classroomPassword.addEventListener("pointerenter", event => {
            if (event.pointerType === "mouse") reveal();
        });
        classroomPassword.addEventListener("pointerleave", conceal);
        classroomPassword.addEventListener("blur", conceal);
        peek.addEventListener("pointerdown", event => {
            if (event.button !== 0) return;
            event.preventDefault();
            peek.setPointerCapture(event.pointerId);
            reveal();
        });
        peek.addEventListener("keydown", event => {
            if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                reveal();
            }
        });
        for (const type of ["keyup", "pointerup", "pointercancel", "lostpointercapture", "blur"]) {
            peek.addEventListener(type, conceal);
        }
        window.addEventListener("blur", conceal);
        window.addEventListener("pagehide", conceal);
        document.addEventListener("visibilitychange", conceal);
        classroomLive.addEventListener("submit", async event => {
            event.preventDefault();
            conceal();
            if (!liveChoice.checked || classroomLiveStart.disabled || deck.length === 0) return;
            const password = classroomPassword.value;
            const ids = deck.map(question => question.id);
            const liveCards = window.OmoiLive.cardsForIds(ids, { avoidHeavy: heavy, edits: cards.collect(deck) }).then(loadedCards => {
                if (loadedCards.length !== ids.length) throw new Error("選んだ問いをすべて読み込めませんでした。");
                return loadedCards;
            });
            lessonMode.disabled = true;
            await window.OmoiLive.startLiveMode(classroomLiveStart, liveCards, undefined, {
                mode: "classroom",
                returnUrl: classroomReturnUrl(),
                shuffle: false,
                password,
                ...(classroomRosterNumberRequired.checked ? { rosterNumberRequired: true } : {})
            });
            lessonMode.disabled = false;
            renderAction();
        });
    }

    if (shareButton) {
        shareButton.addEventListener("click", async () => {
            if (shareButton.disabled || deck.length === 0) return;
            const url = buildQuestionUrl().href;
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(url);
                } else {
                    const area = document.createElement("textarea");
                    area.value = url;
                    area.style.position = "fixed";
                    area.style.opacity = "0";
                    document.body.appendChild(area);
                    area.select();
                    document.execCommand("copy");
                    area.remove();
                }
                if (previewShareStatus) {
                    previewShareStatus.textContent = "✓ セットのURLをコピーしました。";
                    window.setTimeout(() => {
                        if (previewShareStatus.textContent === "✓ セットのURLをコピーしました。") {
                            previewShareStatus.textContent = "";
                        }
                    }, 3000);
                }
            } catch (error) {
                if (previewShareStatus) previewShareStatus.textContent = "URLをコピーできませんでした。";
            }
        });
    }

    if (printButton) {
        if (purpose === "worksheet") {
            printButton.textContent = "ワークシートを確認する";
            printButton.classList.replace("student-preview-secondary-button", "student-preview-primary-button");
        }
        printButton.addEventListener("click", () => {
            if (printButton.disabled || deck.length === 0) return;
            const url = new URL("../対話/worksheet.html", window.location.href);
            url.search = "";
            window.OmoiShare.setOrderedDeckIds(url, deck.map(q => q.id));
            if (role === "teacher") url.searchParams.set("role", role);
            if (purpose) url.searchParams.set("purpose", purpose);
            selectionParams(url);
            pickerParams(url);
            window.location.href = url.toString();
        });
    }

    if (backLink) backLink.href = backUrl();
    ensureLoad();
})();
