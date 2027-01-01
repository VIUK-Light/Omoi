import level2 from "../../データ/質問/level2.json" with { type: "json" };
import level3 from "../../データ/質問/level3.json" with { type: "json" };
import level4 from "../../データ/質問/level4.json" with { type: "json" };
import workspace from "../../データ/質問/workspace.json" with { type: "json" };
import published from "../../スクリプト/published-questions.js";

// Only the public catalog is indexed. Don't trust or store a client-supplied ID.
// Compare the full prompt and scenario locally, excluding ambiguous matches.
const key = card => JSON.stringify([card.question.trim(), (card.scenario ?? "").trim()]);
let catalog;
export function publishedCode(card) {
    if (!card || typeof card.question !== "string" ||
        (card.scenario != null && typeof card.scenario !== "string")) return null;
    if (!catalog) {
        const ids = new Map();
        const patches = published.changes(workspace);
        for (const [level, cards] of [[2, level2], [3, level3], [4, level4]]) {
            for (const question of published.applyLevel(cards, level, patches).questions) {
                const label = key(question);
                ids.set(label, ids.has(label) ? null : question.id);
            }
        }
        catalog = ids;
    }
    return catalog.get(key(card)) ?? null;
}

// The one-way increment is optional. Never send room state, names, answers,
// timestamps or private lesson content. Retrying a failed RPC could double-count.
export async function recordPublishedUse(binding, card) {
    try {
        const code = publishedCode(card);
        if (code) await binding.useQuestion({ productId: 1, code, skipped: false });
    } catch {
        // An unavailable dashboard must not interrupt the room.
    }
}
