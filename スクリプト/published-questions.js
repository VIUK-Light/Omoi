// The versioned questions, reading assets and share indices stay usable on their own.
// A newer edit in levelN.json takes precedence over any patch based on older wording.
(function () {
    "use strict";
    const fields = ["id", "level", "category", "question", "scenario", "sensitivity", "topic", "labels", "perspective"];
    const fieldsMatch = (left, right) => fields.every(key =>
        JSON.stringify(left[key]) === JSON.stringify(right[key]));

    function validReadings(card) {
        const data = card.furigana;
        if (data === undefined) return true;
        if (!data || typeof data !== "object" || Array.isArray(data) || !Object.keys(data).length) return false;
        return Object.entries(data).every(([key, segments]) => {
            if (!["question", "scenario"].includes(key) || !Array.isArray(segments)) return false;
            const source = card[key]?.trim() ?? "";
            if (source.length > 3000 || !/\p{Script=Han}/u.test(source)) return false;
            const words = source.match(/\p{Script=Han}+|[^\p{Script=Han}]+/gu);
            return words.length === segments.length && words.every((word, i) => {
                const part = segments[i];
                if (!part || typeof part !== "object" || Array.isArray(part)) return false;
                if (!/\p{Script=Han}/u.test(word)) return Object.keys(part).length === 1 && part.text === word;
                return part.ruby === word && Object.keys(part).length === 2 &&
                    typeof part.reading === "string" && /^[ぁ-ゖゝゞー・]{1,128}$/u.test(part.reading);
            });
        });
    }

    function searchReading(old, base, card) {
        // buildQuestionReading joins the question, scenario and support material with
        // spaces. Count spaces inside each original field to keep the other tokens.
        const remaining = old?.reading?.split(" ") ?? [];
        const result = [];
        for (const key of ["question", "scenario"]) {
            const source = base?.[key];
            const previous = source ? remaining.splice(0, source.split(" ").length).join(" ") : "";
            const parts = card.furigana?.[key];
            if (parts) {
                result.push(parts.map(part => part.reading ?? part.text).join("")
                    .replace(/[ァ-ヶ]/gu, kana => String.fromCharCode(kana.charCodeAt(0) - 96)));
            } else if (previous && source === card[key]) result.push(previous);
        }
        return [...result, ...remaining].join(" ");
    }

    function valid(patch) {
        if (!patch || typeof patch.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(patch.id)) return false;
        if (patch.base === null && (!Number.isInteger(patch.index) || patch.index < 0 || patch.index >= 2048)) return false;
        if (patch.base !== null && (patch.base?.id !== patch.id || ![2, 3, 4].includes(patch.base.level))) return false;
        const q = patch.card;
        if (q === null) return true;
        return q?.id === patch.id && [2, 3, 4].includes(q.level) &&
            (!patch.base || q.level === patch.base.level) &&
            Object.keys(q).every(k => fields.includes(k) || k === "furigana") &&
            typeof q.category === "string" && typeof q.topic === "string" &&
            typeof q.question === "string" && q.question.trim() && q.question.length <= 600 &&
            (q.scenario === undefined || typeof q.scenario === "string") &&
            [1, 2, 3, 4].includes(q.sensitivity) &&
            validReadings(q) && Array.isArray(q.labels) && q.labels.length && q.labels.every(l => typeof l === "string" && l);
    }

    function changes(doc) {
        if (doc?.version !== 1 || !Array.isArray(doc.changes) || doc.changes.length > 2048 ||
            !doc.changes.every(valid) ||
            new Set(doc.changes.map(p => p.id)).size !== doc.changes.length) {
            throw new Error("Invalid published question data");
        }
        const additions = doc.changes.filter(change => change.base === null);
        if (new Set(additions.map(p => p.index)).size !== additions.length) {
            throw new Error("Duplicate published question index");
        }
        return doc.changes;
    }

    function applyLevel(questions, level, patches, readings = {}) {
        const cards = new Map(questions.map(q => [q.id, q]));
        const furigana = { ...readings };
        for (const { id, base, card } of patches) {
            if ((base ?? card)?.level !== Number(level)) continue;
            const original = cards.get(id);
            if (base ? !original || !fieldsMatch(original, base) : original) continue;
            if (!card) {
                cards.delete(id);
                delete furigana[id];
                continue;
            }
            const next = { ...original };
            // Keep the untouched explanations, hints and warnings from the original file.
            for (const key of fields) {
                if (Object.hasOwn(card, key)) next[key] = card[key];
                else delete next[key];
            }
            cards.set(id, next);
            if (Object.hasOwn(furigana, id) || card.furigana) {
                const copy = { ...furigana[id] };
                // A stale ruby segment would render the previous text in reading mode.
                for (const key of ["question", "scenario"]) {
                    if (card.furigana?.[key]) copy[key] = card.furigana[key];
                    else if (original?.[key] !== next[key]) delete copy[key];
                }
                furigana[id] = copy;
            }
        }
        return { questions: [...cards.values()], furigana };
    }

    function applyIndex(doc, patches, originals) {
        const records = new Map(doc.questions.map(q => [q.id, q]));
        const indices = new Set(doc.questions.map(q => q.index));
        for (const { id, card, base, index, addedDate } of patches) {
            const old = records.get(id);
            const original = originals.get(id);
            if (base ? !old || !original || !fieldsMatch(original, base) : old || indices.has(index)) continue;
            if (!card) {
                records.delete(id);
                continue;
            }
            const sameText = old?.question === card.question && base?.scenario === card.scenario;
            const scenario = card.scenario ?? "";
            const { furigana, ...indexed } = card;
            const record = {
                summary: "", hints: [], terms: [], addedDate, index, ...old, ...indexed, scenario,
                perspective: card.perspective ?? "",
                reading: sameText && !furigana ? old.reading : searchReading(old, base, card),
            };
            record.search = [card.category, card.topic, card.perspective, record.role,
                ...(record.content_warning ?? []), scenario, record.summary, ...record.hints, ...record.terms]
                .filter(Boolean).join("\n");
            records.set(id, record);
            indices.add(record.index);
        }
        return { ...doc, questions: [...records.values()] };
    }

    if (typeof module !== "undefined") {
        module.exports = { changes, applyLevel, applyIndex, fieldsMatch };
        return;
    }

    let pending;
    let originals;

    async function fetchPublication() {
        const response = await fetch("../../データ/質問/workspace.json", {
            cache: "no-cache", signal: globalThis.AbortSignal?.timeout?.(4000)
        });
        if (!response.ok) throw new Error("質問の最新の分類を確認できませんでした。");
        return changes(await response.json());
    }

    function published() {
        pending ??= fetchPublication().catch(() => []);
        return pending;
    }

    // 安全設定のある授業を開始する直前は、確認画面のキャッシュを使わない。
    // 最新の分類を確認できない場合は開始元でエラーを表示する。
    async function refresh() {
        const patches = await fetchPublication();
        pending = Promise.resolve(patches);
        originals = undefined;
    }
    async function index(doc) {
        const patches = await published();
        if (!patches.length || !Array.isArray(doc?.questions)) return doc;
        // The compact search index lacks some source fields. Read only the levels with overrides.
        const levels = [...new Set(patches.filter(p => p.base).map(p => p.base.level))];
        originals ??= Promise.all(levels.map(async level => {
            if (![2, 3, 4].includes(level)) return [];
            const res = await fetch("../../データ/質問/level" + level + ".json", { signal: globalThis.AbortSignal?.timeout?.(5000) });
            return res.ok ? res.json() : [];
        })).then(rows => new Map(rows.flat().map(q => [q.id, q]))).catch(() => new Map());
        return applyIndex(doc, patches, await originals);
    }
    window.OmoiPublished = {
        index, refresh,
        async level(rows, level, readings) {
            return applyLevel(rows, level, await published(), readings);
        }
    };
})();
