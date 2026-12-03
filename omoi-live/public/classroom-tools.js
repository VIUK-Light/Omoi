export function createClassroomTools() {
    const get = id => document.getElementById(id);
    const noteInput = get("classroomNote");
    const copyNotesButton = get("copyClassroomNotes");
    const presentationLink = get("classroomPresentationLink");
    const presentationFallback = get("presentationLinkFallback");
    let storageKey;
    let notes = new Map();
    let currentQuestion;

    function say(id, message) {
        const status = get(id);
        status.textContent = message;
        status.hidden = !message;
    }

    function connect(key, code, presentationKey) {
        if (storageKey !== key) {
            storageKey = key;
            currentQuestion = null;
            try {
                notes = new Map(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
            } catch (error) {
                notes = new Map();
            }
        }
        if (typeof presentationKey === "string" && presentationKey) {
            const url = new URL(`/present/${code}`, location.origin);
            url.hash = new URLSearchParams({ k: presentationKey });
            presentationLink.href = url.href;
        }
    }

    function render(phase, index, question) {
        get("classroomPresentationTools").hidden = phase === "ended" || !presentationLink.hasAttribute("href");
        get("classroomNotes").hidden = phase !== "active";
        get("endedClassroomNotes").hidden = phase !== "ended" || notes.size === 0;
        copyNotesButton.disabled = notes.size === 0;
        if (phase !== "active" || currentQuestion?.index === index) return;
        currentQuestion = { index, question };
        get("classroomNoteLabel").textContent = `問い ${index + 1} のメモ`;
        noteInput.value = notes.get(index)?.text ?? "";
        say("classroomNoteStatus", "");
    }

    noteInput.addEventListener("input", () => {
        if (!currentQuestion) return;
        const { index, question } = currentQuestion;
        if (noteInput.value.trim()) notes.set(index, { question, text: noteInput.value });
        else notes.delete(index);
        copyNotesButton.disabled = notes.size === 0;
        try {
            sessionStorage.setItem(storageKey, JSON.stringify([...notes]));
            say("classroomNoteStatus", "");
        } catch (error) {
            say("classroomNoteStatus", "タブに保存できませんでした。この画面からメモをコピーできます。");
        }
    });

    async function copyNotes(statusId) {
        if (!notes.size) return;
        const text = [...notes].sort(([a], [b]) => a - b)
            .map(([index, note]) => `問い ${index + 1}　${note.question}\n${note.text.trim()}`).join("\n\n");
        try {
            await navigator.clipboard.writeText(text);
            say(statusId, "授業メモをコピーしました。");
        } catch (error) {
            say(statusId, "授業メモをコピーできませんでした。");
        }
    }

    copyNotesButton.addEventListener("click", () => copyNotes("classroomNoteStatus"));
    get("copyEndedClassroomNotes").addEventListener("click", () => copyNotes("endedClassroomNoteStatus"));
    get("copyPresentationLink").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(presentationLink.href);
            presentationFallback.hidden = true;
            say("presentationLinkStatus", "投影用リンクをコピーしました。");
        } catch (error) {
            const input = get("presentationLinkInput");
            input.value = presentationLink.href;
            presentationFallback.hidden = false;
            input.focus();
            input.select();
            say("presentationLinkStatus", "投影に使う端末でこのリンクを開いてください。");
        }
    });

    return { connect, render };
}
