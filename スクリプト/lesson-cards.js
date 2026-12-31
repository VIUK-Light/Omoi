// 先生が書いた本文はURLに含めず、確認・設定・授業・印刷の間はタブ内で渡す。
(() => {
    const prefix = "omoi-lesson-text:";
    const own = id => /^own-[a-f0-9]{32}$/.test(id);
    function token() {
        return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    }
    function normalize(edits) {
        if (!Array.isArray(edits) || edits.length > 2048) throw new Error("編集した問いを読み込めませんでした。");
        return edits.map(({ id, question, scenario }) => {
            if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
                typeof question !== "string" || !question.trim() || question.length > 600 ||
                typeof scenario !== "string" || scenario.length > 3000) throw new Error("編集した問いの形式が正しくありません。");
            return { id, question: question.trim(), scenario: scenario.trim() };
        });
    }
    function read(params) {
        if (!params.has("draft")) return [];
        const key = params.get("draft");
        if (!/^[a-f0-9]{32}$/.test(key)) throw new Error("下書きが見つかりません。");
        return normalize(JSON.parse(sessionStorage.getItem(prefix + key)));
    }
    function save(edits, key = token()) {
        sessionStorage.setItem(prefix + key, JSON.stringify(normalize(edits)));
        return key;
    }
    function apply(questions, edits) {
        if (!edits.length) return questions;
        const map = new Map(questions.map(q => [q.id, q]));
        for (const { id, question, scenario } of normalize(edits)) {
            const base = map.get(id);
            if (!base && !own(id)) continue; // 非公開になった原本の編集版も除外する。
            // 元の安全判定は維持。本文に対応しなくなった読み、要点、ヒント等は渡さない。
            map.set(id, {
                id, question, scenario, teacherText: true,
                sensitivity: base?.sensitivity, level: base?.level, labels: base?.labels || []
            });
        }
        return [...map.values()];
    }
    function collect(deck) {
        return deck.filter(q => q.teacherText).map(({ id, question, scenario }) => ({ id, question, scenario }));
    }
    window.OmoiLessonCards = { own, token, normalize, read, save, apply, collect };
})();
