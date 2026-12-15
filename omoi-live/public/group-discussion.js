export function createGroupMessageList(list) {
    let rendered = [];

    return function renderMessages(messages, myId) {
        // 名前が訂正された発言だけ描き直し、それ以外の行とスクロール位置を保つ。
        const ids = messages.map(message => `${message.authorId}/${message.id}/${message.name}`);
        if (ids.length === rendered.length && ids.every((id, index) => id === rendered[index])) return;
        const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        const existing = new Map(Array.from(list.children, (item, index) => [rendered[index], item]));
        list.replaceChildren(...messages.map((message, index) => {
            if (existing.has(ids[index])) return existing.get(ids[index]);
            const item = document.createElement("li");
            const name = document.createElement("p");
            const teacher = message.role === "teacher";
            name.className = teacher ? "who teacher" : "who";
            name.textContent = message.name + (teacher ? "（先生）" : "") + (message.authorId === myId ? "（あなた）" : "");
            const text = document.createElement("p");
            text.className = "text";
            text.textContent = message.text;
            item.append(name, text);
            return item;
        }));
        rendered = ids;
        if (atEnd) list.scrollTop = list.scrollHeight;
    };
}

export function createGroupMessageComposer(form, send, groupSelect) {
    const input = form.querySelector("textarea");
    const button = form.querySelector('button[type="submit"]');
    const status = form.querySelector('[role="status"]');
    const drafts = new Map();
    let question = null;
    let group = null;
    let connected = false;
    let pending = null;

    function say(message) {
        status.textContent = message;
        status.hidden = !message;
    }

    function updateControls() {
        input.readOnly = connected && Boolean(pending);
        button.disabled = !connected || Boolean(pending);
        if (groupSelect) groupSelect.disabled = Boolean(pending);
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

    function render({ question: nextQuestion, group: nextGroup = null, messages, online, myId }) {
        if (question !== nextQuestion || group !== nextGroup) {
            if (question !== nextQuestion) drafts.clear();
            else drafts.set(group, input.value);
            question = nextQuestion;
            group = nextGroup;
            pending = null;
            input.value = drafts.get(group) ?? "";
            say("");
        }
        if (pending && messages.some(message => message.authorId === myId && message.id === pending.id)) acknowledge(pending.id);
        else if (pending && online && !connected) reject("送信結果を確認できませんでした。必要ならもう一度送信してください。");
        connected = online;
        form.hidden = question === null;
        updateControls();
    }

    form.addEventListener("submit", event => {
        event.preventDefault();
        if (question === null || !connected || pending) return;
        const text = input.value.trim();
        if (!text) {
            say("メッセージを入力してください。");
            return;
        }
        const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
        if (!send({ t: "group-message", qIndex: question, id, text, ...(group === null ? {} : { group }) })) {
            say("接続を確認して、もう一度送信してください。");
            return;
        }
        pending = { id, text };
        say("送信しています…");
        updateControls();
    });

    return { render, acknowledge, reject };
}

export function createGroupDiscussion(send) {
    const get = id => document.getElementById(id);
    const panel = get("groupDiscussion");
    const renderMessages = createGroupMessageList(get("groupMessages"));
    const composer = createGroupMessageComposer(get("groupMessageForm"), send);

    function render(state, online, myId) {
        const question = state?.role === "student" && state.group && state.phase === "active" && state.revealed
            ? state.qIndex : null;
        const messages = online && question !== null ? state.groupMessages ?? [] : [];
        panel.hidden = question === null;
        composer.render({ question, messages, online, myId });
        renderMessages(messages, myId);
    }

    return { render, acknowledge: composer.acknowledge, reject: composer.reject };
}
