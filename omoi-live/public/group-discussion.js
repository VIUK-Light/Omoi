export function createGroupDiscussion(send) {
    const get = id => document.getElementById(id);
    const panel = get("groupDiscussion");
    const list = get("groupMessages");
    const input = get("groupMessageInput");
    const button = get("groupMessageSend");
    const status = get("groupMessageStatus");
    let question = null;
    let connected = false;
    let pending = null;
    let rendered = [];

    function say(message) {
        status.textContent = message;
        status.hidden = !message;
    }

    function updateControls() {
        input.readOnly = connected && Boolean(pending);
        button.disabled = !connected || Boolean(pending);
    }

    function acknowledge(id) {
        if (pending?.id !== id) return;
        if (input.value.trim() === pending.text) input.value = "";
        pending = null;
        say("");
        updateControls();
    }

    function reject(message) {
        if (!pending) return false;
        pending = null;
        say(message);
        updateControls();
        return true;
    }

    function render(state, online, myId) {
        const nextQuestion = state?.role === "student" && state.group && state.phase === "active" && state.revealed
            ? state.qIndex : null;
        if (question !== nextQuestion) {
            question = nextQuestion;
            pending = null;
            input.value = "";
            say("");
        }
        const messages = online && question !== null ? state.groupMessages ?? [] : [];
        if (pending && messages.some(message => message.authorId === myId && message.id === pending.id)) acknowledge(pending.id);
        else if (pending && online && !connected) reject("送信結果を確認できませんでした。必要ならもう一度送信してください。");
        connected = online;
        panel.hidden = question === null;
        updateControls();

        const ids = messages.map(message => `${message.authorId}/${message.id}`);
        if (ids.length === rendered.length && ids.every((id, index) => id === rendered[index])) return;
        const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        const existing = new Map(Array.from(list.children, (item, index) => [rendered[index], item]));
        list.replaceChildren(...messages.map((message, index) => {
            if (existing.has(ids[index])) return existing.get(ids[index]);
            const item = document.createElement("li");
            const name = document.createElement("p");
            name.className = "who";
            name.textContent = message.name + (message.authorId === myId ? "（あなた）" : "");
            const text = document.createElement("p");
            text.className = "text";
            text.textContent = message.text;
            item.append(name, text);
            return item;
        }));
        rendered = ids;
        if (atEnd) list.scrollTop = list.scrollHeight;
    }

    get("groupMessageForm").addEventListener("submit", event => {
        event.preventDefault();
        if (question === null || pending) return;
        const text = input.value.trim();
        if (!text) {
            say("メッセージを入力してください。");
            return;
        }
        const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
        if (!send({ t: "group-message", qIndex: question, id, text })) return;
        pending = { id, text };
        say("送信しています…");
        updateControls();
    });

    return { render, acknowledge, reject };
}
