import { createGroupMessageComposer, createGroupMessageList } from "./group-discussion.js";

export function createTeacherDashboard(send) {
    const get = id => document.getElementById(id);
    const room = get("roomView");
    const toolSwitch = get("teacherToolSwitch");
    const buttons = [...toolSwitch.querySelectorAll("button")];
    const sharePanel = get("teacherSharePanel");
    const discussionPanel = get("teacherDiscussion");
    const groupSelect = get("teacherDiscussionGroup");
    const messageList = get("teacherDiscussionMessages");
    const renderMessages = createGroupMessageList(messageList);
    const composer = createGroupMessageComposer(get("teacherGroupMessageForm"), send, groupSelect);
    const notesPanel = get("classroomNotes");
    let selectedPanel = sharePanel.id;
    let groupCount = 0;
    let discussionQuestion = null;
    let groupMessages = null;
    let teacherId = null;

    function updateText(id, text) {
        const element = get(id);
        if (element.textContent !== text) element.textContent = text;
    }

    function renderDiscussion() {
        const group = Number(groupSelect.value) || null;
        const messages = groupMessages?.[group] ?? [];
        composer.render({ question: discussionQuestion, group, messages, online: groupMessages !== null, myId: teacherId });
        if (discussionPanel.hidden) return;
        updateText("teacherGroupMessageSend", `グループ ${group} に送信`);
        const status = discussionQuestion === null ? "回答を締め切って討議を始めると、グループにメッセージを送れます。"
            : !groupMessages ? "接続が戻ると会話を表示します。"
            : messages.length === 0 ? "このグループにはまだメッセージがありません。" : "";
        messageList.hidden = messages.length === 0;
        updateText("teacherDiscussionStatus", status);
        get("teacherDiscussionStatus").hidden = !status;
        renderMessages(messages, teacherId);
    }

    function selectPanel(id) {
        selectedPanel = id;
        for (const button of buttons) {
            button.setAttribute("aria-pressed", String(button.getAttribute("aria-controls") === id));
        }
        sharePanel.hidden = id !== sharePanel.id;
        discussionPanel.hidden = id !== discussionPanel.id;
        notesPanel.hidden = id !== notesPanel.id;
        if (!discussionPanel.hidden) renderDiscussion();
    }

    function render(state, online, myId) {
        teacherId = myId;
        const visible = state.phase !== "ended";
        room.classList.toggle("teacher-room", visible);
        document.body.classList.toggle("teacher-room-page", visible);
        get("teacherOverview").hidden = !visible;
        toolSwitch.hidden = !visible;
        get("teacherBackToProgress").hidden = !visible;
        if (!visible) {
            selectPanel(sharePanel.id);
            discussionQuestion = null;
            groupMessages = null;
            renderDiscussion();
            renderMessages([]);
            return;
        }

        const active = state.phase === "active";
        const inGroups = Boolean(state.groupCount);
        const students = state.participants.filter(participant => participant.role === "student");
        const connectedCount = students.filter(participant => participant.connected).length;
        updateText("teacherPhase", !active ? "授業の準備中" : !state.revealed ? "回答受付中"
            : inGroups ? "グループ討議中" : "回答締切済み");
        updateText("teacherQuestionCount", active ? `${state.qIndex + 1} / ${state.total}` : `全 ${state.total} 問`);
        updateText("teacherConnectedCount", `${connectedCount} / ${students.length} 名`);
        get("teacherSubmissionStat").hidden = !active;
        updateText("teacherSubmissionCount", `${students.filter(participant => participant.submitted).length} / ${students.length} 名`);

        if (state.groupCount !== groupCount) {
            const selectedGroup = groupSelect.value;
            groupCount = state.groupCount;
            groupSelect.replaceChildren(...Array.from({ length: groupCount }, (_, index) =>
                new Option(`グループ ${index + 1}`, String(index + 1))
            ));
            if (Number(selectedGroup) <= groupCount && selectedGroup) groupSelect.value = selectedGroup;
        }
        discussionQuestion = active && state.revealed && inGroups ? state.qIndex : null;
        groupMessages = online ? state.teacherGroupMessages ?? {} : null;
        if (discussionQuestion === null || !online) renderMessages([]);

        for (const button of buttons) {
            const panel = button.getAttribute("aria-controls");
            button.hidden = (panel === discussionPanel.id && !inGroups) || (panel === notesPanel.id && !active);
        }
        if (buttons.some(button => button.hidden && button.getAttribute("aria-controls") === selectedPanel)) {
            selectPanel(sharePanel.id);
        }
        renderDiscussion();
    }

    for (const button of buttons) {
        button.addEventListener("click", () => selectPanel(button.getAttribute("aria-controls")));
    }
    for (const link of room.querySelectorAll(".teacher-tools-jump")) {
        link.addEventListener("click", event => {
            event.preventDefault();
            const target = get(link.hash.slice(1));
            target.focus({ preventScroll: true });
            target.scrollIntoView();
        });
    }
    groupSelect.addEventListener("change", () => {
        renderMessages([]);
        renderDiscussion();
    });
    return { render, acknowledge: composer.acknowledge, reject: composer.reject };
}
