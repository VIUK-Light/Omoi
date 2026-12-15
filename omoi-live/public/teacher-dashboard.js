import { createGroupMessageComposer, createGroupMessageList } from "./group-discussion.js";
import { downloadClassroomAnswers } from "./classroom-export.js";

const get = id => document.getElementById(id);
const nameOrder = new Intl.Collator("ja", { numeric: true });
const answerPageSize = 50;
const skippedAnswer = "書かずに済ませました";

function updateText(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

function updateStatus(element, text) {
    updateText(element, text);
    element.hidden = !text;
}

function updateFilterSummary(details, ...values) {
    const count = values.filter(Boolean).length;
    updateText(details.querySelector("summary"), count ? `絞り込み（${count}）` : "絞り込み");
}

function rosterOrder(a, b) {
    const aNumber = a.rosterNumber ?? Infinity;
    const bNumber = b.rosterNumber ?? Infinity;
    return (aNumber === bNumber ? 0 : aNumber - bNumber) || nameOrder.compare(a.name, b.name);
}

function searchable(value) {
    return value.normalize("NFKC").toLowerCase();
}

function searchTerms(input) {
    return searchable(input.value).trim().split(/\s+/).filter(Boolean);
}

function matchesTerms(terms, ...values) {
    if (!terms.length) return true;
    const text = searchable(values.join(" "));
    return terms.every(term => text.includes(term));
}

function audienceLabel(answer, current, revealed) {
    const scheduled = current && !revealed ? "予定" : "";
    if (answer.visibility === "group") return `グループ ${answer.group}に共有${scheduled}`;
    if (answer.visibility === "class") return `クラスに公開${scheduled}`;
    return "教師のみ";
}

function questionLabel(index, question) {
    const title = (question ?? "").replace(/\s+/g, " ").trim();
    const shortTitle = [...title].slice(0, 32).join("");
    return `問い ${index + 1}${title ? `　${shortTitle}${shortTitle.length < title.length ? "…" : ""}` : ""}`;
}

function cell(row, text = "", className = "", tag = "td") {
    const item = document.createElement(tag);
    item.className = className;
    item.textContent = text;
    if (tag === "th") item.scope = "row";
    row.append(item);
    return item;
}

function createTeacherRoster(send) {
    const rows = get("teacherRosterRows");
    const search = get("teacherRosterSearch");
    const filters = get("teacherRosterFilters");
    const connectionFilter = get("teacherRosterConnection");
    const submissionFilter = get("teacherRosterSubmission");
    const dialog = get("participantDialog");
    const renameForm = get("participantRenameForm");
    const nameInput = get("participantName");
    const renameButton = get("participantRename");
    const removeButton = get("participantRemove");
    const removeConfirmation = get("participantRemoveConfirmation");
    const removeConfirmButton = get("participantRemoveConfirm");
    const dialogStatus = get("participantDialogStatus");
    const moderationStatus = get("teacherModerationStatus");
    let state;
    let online;
    let myId;
    let currentParticipant;
    let returnFocusId;
    let pending;
    let signature;

    function actionButton(id) {
        return [...rows.querySelectorAll("button")].find(button => button.dataset.participantId === id);
    }

    function renderRows() {
        if (!state) return;
        const active = state.phase === "active";
        const groupMode = active && Boolean(state.groupCount);
        get("teacherRosterSubmissionFilter").hidden = !active;
        get("teacherRosterSubmissionColumn").hidden = !active;
        get("teacherRosterGroupColumn").hidden = !groupMode;
        const terms = searchTerms(search);
        const connection = connectionFilter.value;
        const submission = active ? submissionFilter.value : "";
        updateFilterSummary(filters, connection, submission);
        const participants = state.participants.filter(participant =>
            matchesTerms(terms, participant.name, participant.rosterNumber && `${participant.rosterNumber}番`) &&
            (!connection || participant.connected === (connection === "connected")) &&
            (!submission || (participant.role === "student" && participant.submitted === (submission === "submitted")))
        ).sort((a, b) => Number(b.role === "teacher") - Number(a.role === "teacher") || rosterOrder(a, b));
        get("teacherRosterEmpty").hidden = participants.length > 0;
        const nextSignature = JSON.stringify([active, groupMode, online, myId, participants]);
        if (signature === nextSignature) return;
        signature = nextSignature;
        const focusedId = rows.contains(document.activeElement) ? document.activeElement.dataset.participantId : null;
        rows.replaceChildren(...participants.map(participant => {
            const row = document.createElement("tr");
            const student = participant.role === "student";
            cell(row, participant.rosterNumber ?? "—", "teacher-table-number");
            const name = cell(row, participant.name, "teacher-table-name", "th");
            if (!student) {
                const role = document.createElement("span");
                role.className = "teacher-table-role";
                role.textContent = participant.id === myId ? "教師（あなた）" : "教師";
                name.append(role);
            }
            const connectionCell = cell(row, participant.connected ? "接続中" : "オフライン", "teacher-table-connection");
            connectionCell.dataset.connected = String(participant.connected);
            if (active) cell(row, !student ? "—" : participant.submitted ? "提出済み" : "未提出", "teacher-table-status");
            if (groupMode) cell(row, !student ? "—" : participant.group ? String(participant.group) : "未参加", "teacher-table-number");
            const button = document.createElement("button");
            button.type = "button";
            button.className = "subtle teacher-row-action";
            button.dataset.participantId = participant.id;
            button.setAttribute("aria-label", `${participant.name}の操作`);
            button.setAttribute("aria-haspopup", "dialog");
            button.textContent = "操作";
            button.disabled = !online;
            cell(row, "", "teacher-table-action").append(button);
            return row;
        }));
        if (focusedId) (actionButton(focusedId) ?? search).focus({ preventScroll: true });
    }

    function setDialogView(confirmRemoval) {
        renameForm.hidden = confirmRemoval;
        removeConfirmation.hidden = !confirmRemoval;
        updateStatus(dialogStatus, "");
        if (confirmRemoval) {
            dialog.setAttribute("aria-describedby", "participantRemoveMessage");
            get("participantRemoveCancel").focus();
        } else {
            dialog.removeAttribute("aria-describedby");
            nameInput.focus();
        }
    }

    function canOperate() {
        const enabled = online && !pending;
        nameInput.disabled = !enabled;
        renameButton.disabled = !enabled;
        removeButton.disabled = !enabled;
        removeConfirmButton.disabled = !enabled;
    }

    function submitAction(action, name) {
        if (!currentParticipant || pending) return;
        const participantId = currentParticipant.id;
        if (send({ t: `${action}-participant`, participantId, ...(action === "rename" ? { name } : {}) })) {
            pending = { action, participantId, name: name ?? currentParticipant.name };
            canOperate();
        } else {
            updateStatus(dialogStatus, "接続を確認して、もう一度操作してください。");
        }
    }

    rows.addEventListener("click", event => {
        const button = event.target.closest("button[data-participant-id]");
        if (!button || !online || pending) return;
        currentParticipant = state.participants.find(participant => participant.id === button.dataset.participantId);
        if (!currentParticipant) return;
        returnFocusId = currentParticipant.id;
        nameInput.value = currentParticipant.name;
        nameInput.setCustomValidity("");
        updateText(get("participantDialogHeading"), `${currentParticipant.name}の操作`);
        updateText(get("participantRemoveMessage"), `${currentParticipant.name}さんをこの授業から退出させますか？`);
        updateStatus(moderationStatus, "");
        removeButton.hidden = currentParticipant.role === "teacher";
        setDialogView(false);
        canOperate();
        dialog.showModal();
        nameInput.focus();
        nameInput.select();
    });
    nameInput.addEventListener("input", () => nameInput.setCustomValidity(""));
    renameForm.addEventListener("submit", event => {
        event.preventDefault();
        const name = nameInput.value.trim();
        if (!name) {
            nameInput.setCustomValidity("名前を入力してください。");
            nameInput.reportValidity();
            return;
        }
        submitAction("rename", name);
    });
    removeButton.addEventListener("click", () => setDialogView(true));
    get("participantRemoveCancel").addEventListener("click", () => setDialogView(false));
    removeConfirmButton.addEventListener("click", () => submitAction("remove"));
    dialog.addEventListener("close", () => {
        currentParticipant = null;
        if (returnFocusId) (actionButton(returnFocusId) ?? search).focus({ preventScroll: true });
        returnFocusId = null;
    });
    search.addEventListener("input", renderRows);
    connectionFilter.addEventListener("change", renderRows);
    submissionFilter.addEventListener("change", renderRows);

    return {
        showStatus(filter) {
            search.value = "";
            connectionFilter.value = filter === "offline" ? "offline" : "";
            submissionFilter.value = filter === "pending" ? "pending" : "";
            filters.open = true;
            renderRows();
        },
        render(snapshot, connected, id) {
            state = snapshot;
            online = connected;
            myId = id;
            if (!online && pending) {
                pending = null;
                if (dialog.open) updateStatus(dialogStatus, "接続が切れました。接続が戻ってから参加者一覧を確認してください。");
            }
            canOperate();
            renderRows();
        },
        acknowledge(data) {
            if (!pending || pending.participantId !== data.participantId || pending.action !== data.action) return;
            const { action, name } = pending;
            pending = null;
            if (dialog.open) dialog.close();
            updateStatus(moderationStatus, action === "rename" ? `名前を「${name}」に変更しました。` : `「${name}」さんを退出させました。`);
        },
        reject(data) {
            if (!pending) return false;
            pending = null;
            canOperate();
            updateStatus(dialog.open ? dialogStatus : moderationStatus, data.message);
            if (dialog.open) (removeConfirmation.hidden ? nameInput : removeConfirmButton).focus();
            return true;
        },
        clear() {
            state = null;
            pending = null;
            signature = null;
            returnFocusId = null;
            if (dialog.open) dialog.close();
            rows.replaceChildren();
            search.value = connectionFilter.value = submissionFilter.value = nameInput.value = "";
            updateStatus(moderationStatus, "");
        }
    };
}

function createTeacherAnswers() {
    const panel = get("teacherAnswersPanel");
    const rows = get("teacherAnswersList");
    const search = get("teacherAnswerSearch");
    const filters = get("teacherAnswerFilters");
    const questionFilter = get("teacherAnswerQuestion");
    const participantFilter = get("teacherAnswerParticipant");
    const visibilityFilter = get("teacherAnswerVisibility");
    const kindFilter = get("teacherAnswerKind");
    const exportButton = get("teacherAnswersExport");
    const previous = get("teacherAnswersPrevious");
    const next = get("teacherAnswersNext");
    const dialog = get("teacherAnswerDialog");
    const dialogHeading = get("teacherAnswerDialogHeading");
    const share = get("teacherAnswerShare");
    let state;
    let online;
    let history;
    let historyComplete;
    let exportRows = [];
    let exportQuestions = [];
    let selectedAnswer;
    let page = 0;
    let signature;
    const optionSignatures = new WeakMap();

    function updateOptions(select, labels) {
        const options = JSON.stringify(labels);
        if (optionSignatures.get(select) === options) return;
        optionSignatures.set(select, options);
        const selected = select.value;
        select.replaceChildren(new Option("すべて", ""), ...labels.map(([value, text]) => new Option(text, value)));
        select.value = labels.some(([value]) => value === selected) ? selected : "";
    }

    function currentQuestion() {
        return { qIndex: state.qIndex, question: state.question, answers: state.answers ?? [], revealed: state.revealed };
    }

    function findAnswer(qIndex, id) {
        const question = state.qIndex === qIndex ? currentQuestion() : history.find(item => item.qIndex === qIndex);
        const answer = question?.answers.find(item => item.id === id);
        return answer ? { ...answer, qIndex, question: question.question } : null;
    }

    function renderDialog() {
        if (!selectedAnswer) return;
        const { id, qIndex } = selectedAnswer;
        const latest = findAnswer(qIndex, id);
        if (latest) selectedAnswer = latest;
        const participant = state.participants.find(item => item.id === id);
        const current = qIndex === state.qIndex;
        updateText(get("teacherAnswerDialogQuestion"), `問い ${qIndex + 1}　${selectedAnswer.question ?? ""}`);
        const name = participant?.name ?? selectedAnswer.name;
        const rosterNumber = participant?.rosterNumber ?? selectedAnswer.rosterNumber;
        updateText(get("teacherAnswerDialogName"), `${rosterNumber == null ? "" : `${rosterNumber}番 `}${name}`);
        updateText(get("teacherAnswerDialogVisibility"), audienceLabel(selectedAnswer, current, state.revealed));
        updateText(get("teacherAnswerDialogText"), selectedAnswer.text || `（${skippedAnswer}）`);

        const canShare = Boolean(current && latest?.text && participant && state.revealed &&
            (latest.visibility === "class" || (latest.visibility === "group" && latest.group)));
        get("teacherAnswerSharing").hidden = !canShare;
        share.disabled = !canShare || !online;
        if (!canShare) {
            delete share.dataset.spotlightId;
            return;
        }
        share.dataset.spotlightId = id;
        const shared = state.spotlightId === id;
        const inClass = latest.visibility === "class";
        updateText(share, shared ? "共有表示を終了" : inClass ? "クラスと投影に表示" : `グループ ${latest.group} に表示`);
        share.setAttribute("aria-pressed", String(shared));
        updateText(get("teacherAnswerShareHelp"), inClass
            ? "クラス全員と投影画面に、この回答を表示します。"
            : `グループ ${latest.group} の生徒の画面に、この回答を表示します。`);
    }

    function renderTable() {
        if (!state || panel.hidden) return;
        const active = state.phase === "active";
        const questions = active ? [...history, currentQuestion()] : [];
        const participants = new Map(state.participants.filter(participant => participant.role === "student").map(participant => [
            participant.id, { ...participant, removed: false }
        ]));
        for (const { answers } of questions) {
            for (const answer of answers) {
                if (!participants.has(answer.id)) participants.set(answer.id, { ...answer, removed: true });
            }
        }
        updateOptions(questionFilter, questions.map(({ qIndex, question }) => [String(qIndex), questionLabel(qIndex, question)]));
        updateOptions(participantFilter, [...participants.values()].sort(rosterOrder).map(({ id, name, rosterNumber, removed }) => [
            id, `${rosterNumber == null ? "" : `${rosterNumber}番 `}${name}${removed ? "（退出済み）" : ""}`
        ]));
        const terms = searchTerms(search);
        const question = questionFilter.value;
        const participantId = participantFilter.value;
        const visibility = visibilityFilter.value;
        const kind = kindFilter.value;
        updateFilterSummary(filters, question, participantId, visibility, kind);
        const matching = questions.filter(({ qIndex }) => !question || String(qIndex) === question).flatMap(({ qIndex, question: questionText, answers }) =>
            answers.map(answer => {
                const { name, rosterNumber, removed } = participants.get(answer.id);
                return { ...answer, name, rosterNumber, removed, qIndex };
            }).filter(answer =>
                (!participantId || answer.id === participantId) && (!visibility || answer.visibility === visibility) &&
                (!kind || Boolean(answer.text) === (kind === "written")) &&
                matchesTerms(terms, answer.name, answer.rosterNumber && `${answer.rosterNumber}番`,
                    questionText, `問い ${qIndex + 1}`, answer.text || skippedAnswer)
            ).sort(rosterOrder)
        );
        exportRows = matching;
        exportQuestions = questions;
        exportButton.disabled = !historyComplete || matching.length === 0;
        const resultCount = matching.length;
        const pageCount = Math.ceil(resultCount / answerPageSize);
        page = Math.min(page, Math.max(0, pageCount - 1));
        const first = page * answerPageSize;
        const pageRows = matching.slice(first, first + answerPageSize);
        updateStatus(get("teacherAnswerQuestionText"), question ? questions.find(item => String(item.qIndex) === question)?.question ?? "" : "");
        const resultStatus = resultCount
            ? pageCount > 1 ? `${resultCount}件中 ${first + 1}〜${first + pageRows.length}件` : `${resultCount}件`
            : terms.length || question || participantId || visibility || kind ? "条件に一致する回答はありません。" : "回答はまだありません。";
        updateText(get("teacherAnswerResults"), historyComplete ? resultStatus : "以前の回答を読み込んでいます。");
        get("teacherAnswerTable").hidden = resultCount === 0;
        get("teacherAnswerPagination").hidden = pageCount < 2;
        previous.disabled = page === 0;
        next.disabled = page + 1 >= pageCount;
        const nextSignature = JSON.stringify([state.qIndex, state.revealed, state.spotlightId, pageRows]);
        if (signature === nextSignature) return;
        signature = nextSignature;
        const focusedAnswer = rows.contains(document.activeElement) ? document.activeElement.dataset : null;
        rows.replaceChildren(...pageRows.map(answer => {
            const row = document.createElement("tr");
            const current = answer.qIndex === state.qIndex;
            cell(row, `問い ${answer.qIndex + 1}`, "teacher-table-number");
            const name = cell(row, answer.name, "teacher-table-name", "th");
            if (answer.rosterNumber != null || answer.removed) {
                const roster = document.createElement("span");
                roster.className = "teacher-table-role";
                roster.textContent = [answer.rosterNumber != null ? `${answer.rosterNumber}番` : "", answer.removed ? "退出済み" : ""].filter(Boolean).join("・");
                name.append(roster);
            }
            const response = cell(row, "", "teacher-response");
            const responseText = document.createElement("p");
            responseText.textContent = answer.text || `（${skippedAnswer}）`;
            response.append(responseText);
            const view = document.createElement("button");
            view.type = "button";
            view.className = "teacher-answer-view";
            view.dataset.answerId = answer.id;
            view.dataset.qIndex = String(answer.qIndex);
            view.setAttribute("aria-haspopup", "dialog");
            view.textContent = "回答を見る";
            response.append(view);
            const audience = cell(row, audienceLabel(answer, current, state.revealed), "teacher-table-status");
            if (current && answer.id === state.spotlightId) {
                const shared = document.createElement("span");
                shared.className = "teacher-answer-shared";
                shared.textContent = "表示中";
                audience.append(shared);
            }
            return row;
        }));
        if (focusedAnswer) focusAnswer(focusedAnswer.answerId, Number(focusedAnswer.qIndex));
    }

    function focusAnswer(id, qIndex) {
        const button = [...rows.querySelectorAll("button")]
            .find(item => item.dataset.answerId === id && Number(item.dataset.qIndex) === qIndex);
        (button ?? search).focus({ preventScroll: true });
    }

    function filter() {
        page = 0;
        renderTable();
    }

    function turnPage(offset) {
        page += offset;
        renderTable();
        if (document.activeElement.disabled) (offset > 0 ? previous : next).focus();
    }

    search.addEventListener("input", filter);
    for (const select of [questionFilter, participantFilter, visibilityFilter, kindFilter]) select.addEventListener("change", filter);
    exportButton.addEventListener("click", () => {
        if (!exportButton.disabled) downloadClassroomAnswers(exportRows, exportQuestions, get("codeLabel").textContent);
    });
    previous.addEventListener("click", () => turnPage(-1));
    next.addEventListener("click", () => turnPage(1));
    rows.addEventListener("click", event => {
        const button = event.target.closest("button[data-answer-id]");
        if (!button) return;
        selectedAnswer = findAnswer(Number(button.dataset.qIndex), button.dataset.answerId);
        if (!selectedAnswer) return;
        renderDialog();
        dialog.showModal();
        dialogHeading.focus();
    });
    dialog.addEventListener("close", () => {
        if (selectedAnswer) focusAnswer(selectedAnswer.id, selectedAnswer.qIndex);
        selectedAnswer = null;
    });

    return {
        update(snapshot, connected, answerHistory, complete) {
            if (state?.qIndex !== snapshot.qIndex) page = 0;
            state = snapshot;
            online = connected;
            history = answerHistory;
            historyComplete = complete;
            renderTable();
            if (dialog.open) renderDialog();
        },
        render: renderTable,
        clear() {
            state = history = signature = null;
            exportRows = exportQuestions = [];
            exportButton.disabled = true;
            selectedAnswer = null;
            if (dialog.open) dialog.close();
            for (const id of ["teacherAnswerDialogQuestion", "teacherAnswerDialogName", "teacherAnswerDialogVisibility", "teacherAnswerDialogText"]) {
                updateText(get(id), "");
            }
            delete share.dataset.spotlightId;
            page = 0;
            rows.replaceChildren();
            search.value = visibilityFilter.value = kindFilter.value = "";
            updateOptions(questionFilter, []);
            updateOptions(participantFilter, []);
            updateStatus(get("teacherAnswerQuestionText"), "");
            updateText(get("teacherAnswerResults"), "");
        }
    };
}

export function createTeacherDashboard(send) {
    const room = get("roomView");
    const toolSwitch = get("teacherToolSwitch");
    const tabs = [...toolSwitch.querySelectorAll("[role='tab']")];
    const roster = createTeacherRoster(send);
    const answers = createTeacherAnswers();
    const toolsPanel = get("teacherToolsPanel");
    const sharePanel = get("teacherSharePanel");
    const roomActions = get("roomActions");
    const discussionPanel = get("teacherDiscussion");
    const groupSelect = get("teacherDiscussionGroup");
    const messageList = get("teacherDiscussionMessages");
    const renderMessages = createGroupMessageList(messageList);
    const composer = createGroupMessageComposer(get("teacherGroupMessageForm"), send, groupSelect);
    let groupCount = 0;
    let discussionQuestion = null;
    let groupMessages = null;
    let teacherId = null;

    function renderDiscussion() {
        const group = Number(groupSelect.value) || null;
        const messages = groupMessages?.[group] ?? [];
        composer.render({ question: discussionQuestion, group, messages, online: groupMessages !== null, myId: teacherId });
        if (toolsPanel.hidden || discussionPanel.hidden || !discussionPanel.open) return;
        updateText(get("teacherGroupMessageSend"), `グループ ${group} に送信`);
        const status = discussionQuestion === null ? "回答を締め切って討議を始めると、グループにメッセージを送れます。"
            : !groupMessages ? "接続が戻ると会話を表示します。"
            : messages.length === 0 ? "このグループにはまだメッセージがありません。" : "";
        messageList.hidden = messages.length === 0;
        updateStatus(get("teacherDiscussionStatus"), status);
        renderMessages(messages, teacherId);
    }

    function selectTab(tab) {
        for (const button of tabs) {
            const selected = button === tab;
            button.setAttribute("aria-selected", String(selected));
            button.tabIndex = selected ? 0 : -1;
            get(button.getAttribute("aria-controls")).hidden = !selected;
        }
        answers.render();
        renderDiscussion();
    }

    function render(state, online, myId, answerHistory = [], historyComplete = true) {
        teacherId = myId;
        const visible = state.phase !== "ended";
        room.classList.toggle("teacher-room", visible);
        document.body.classList.toggle("teacher-room-page", visible);
        get("teacherOverview").hidden = !visible;
        toolSwitch.hidden = !visible;
        if (!visible) {
            for (const tab of tabs) get(tab.getAttribute("aria-controls")).hidden = true;
            roster.clear();
            answers.clear();
            discussionQuestion = groupMessages = null;
            renderDiscussion();
            renderMessages([]);
            return;
        }

        if (sharePanel.parentElement !== toolsPanel) {
            toolsPanel.prepend(sharePanel);
            toolsPanel.append(roomActions);
            selectTab(tabs[0]);
        }

        const active = state.phase === "active";
        const inGroups = Boolean(state.groupCount);
        const students = state.participants.filter(participant => participant.role === "student");
        const connectedCount = students.filter(participant => participant.connected).length;
        const submittedCount = students.filter(participant => participant.submitted).length;
        updateText(get("teacherPhase"), !active ? "授業の準備中" : !state.revealed ? "回答受付中"
            : inGroups ? "グループ討議中" : "回答締切済み");
        updateText(get("teacherStatsSummary"), active ? `提出 ${submittedCount}/${students.length}` : `接続 ${connectedCount}名`);
        updateText(get("teacherQuestionCount"), active ? `${state.qIndex + 1} / ${state.total}` : `全 ${state.total} 問`);
        updateText(get("teacherStudentCount"), `${students.length} / ${state.studentLimit} 名`);
        updateText(get("teacherConnectedCount"), `${connectedCount} 名`);
        get("viewOfflineParticipants").hidden = connectedCount === students.length;
        get("teacherSubmissionStat").hidden = !active;
        updateText(get("teacherSubmissionCount"), `${submittedCount} / ${students.length} 名`);
        const progress = get("teacherSubmissionProgress");
        progress.max = students.length || 1;
        progress.value = submittedCount;
        get("viewPendingParticipants").hidden = !active || submittedCount === students.length;
        roster.render(state, online, myId);
        answers.update(state, online, answerHistory, historyComplete);

        if (state.groupCount !== groupCount) {
            const selectedGroup = groupSelect.value;
            groupCount = state.groupCount;
            groupSelect.replaceChildren(...Array.from({ length: groupCount }, (_, index) =>
                new Option(`グループ ${index + 1}`, String(index + 1))
            ));
            if (Number(selectedGroup) <= groupCount && selectedGroup) groupSelect.value = selectedGroup;
        }
        discussionPanel.hidden = !inGroups;
        get("classroomNotes").hidden = !active;
        discussionQuestion = active && state.revealed && inGroups ? state.qIndex : null;
        groupMessages = online ? state.teacherGroupMessages ?? {} : null;
        if (discussionQuestion === null || !online) renderMessages([]);
        renderDiscussion();
    }

    for (const tab of tabs) tab.addEventListener("click", () => selectTab(tab));
    for (const [id, filter] of [["viewOfflineParticipants", "offline"], ["viewPendingParticipants", "pending"]]) {
        get(id).addEventListener("click", () => {
            roster.showStatus(filter);
            selectTab(tabs[0]);
            get("teacherRosterFilters").querySelector("summary").focus();
        });
    }
    toolSwitch.addEventListener("keydown", event => {
        const index = tabs.indexOf(event.target);
        if (index === -1) return;
        const target = { Home: tabs[0], End: tabs.at(-1), ArrowLeft: tabs[(index + tabs.length - 1) % tabs.length],
            ArrowRight: tabs[(index + 1) % tabs.length] }[event.key];
        if (!target) return;
        event.preventDefault();
        selectTab(target);
        target.focus();
    });
    discussionPanel.addEventListener("toggle", renderDiscussion);
    groupSelect.addEventListener("change", () => {
        renderMessages([]);
        renderDiscussion();
    });
    return {
        render,
        acknowledge: composer.acknowledge,
        reject: composer.reject,
        acknowledgeModeration: roster.acknowledge,
        rejectModeration: roster.reject
    };
}
