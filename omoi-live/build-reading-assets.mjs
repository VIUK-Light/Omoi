import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { validateFuriganaSidecar } from "../tools/furigana-schema.mjs";
import published from "../スクリプト/published-questions.js";
import { readingAssetKey } from "./public/reading-text.js";

const dataDir = new URL("../データ/質問/", import.meta.url);
const outputDir = new URL("./public/reading-assets/", import.meta.url);
const budouXDir = new URL("../スクリプト/vendor/budoux/", import.meta.url);
const readData = async name => JSON.parse(await readFile(new URL(name, dataDir), "utf8"));

// ルームの作成時期にかかわらず、問いと場面が一致するカードの読みを探せるようにする。
const patches = published.changes(await readData("workspace.json"));
const cards = new Map();
const catalogSourceUrls = new Map();
for (const level of [2, 3, 4]) {
    const [questions, readings] = await Promise.all([
        readData(`level${level}.json`),
        readData(`level${level}-furigana.json`)
    ]);
    validateFuriganaSidecar(questions, readings);
    const current = published.applyLevel(questions, level, patches, readings);
    // Include the source wording for rooms opened before the edit or from the fallback deck.
    // Put the published readings first so a reading-only correction wins on identical text.
    const variants = [
        ...current.questions.map(card => [card, current.furigana[card.id]]),
        ...questions.map(card => [card, readings[card.id]])
    ];
    for (const [card, parts] of variants) {
        const question = card.question.trim();
        const scenario = card.scenario?.trim() ?? "";
        const key = readingAssetKey(question, scenario);
        const matches = cards.get(key) ?? [];
        if (!matches.some(match => match.question === question && match.scenario === scenario)) {
            matches.push({ question, scenario, readings: parts ?? {} });
            cards.set(key, matches);
        }
        for (const source of card.detail?.sources ?? []) {
            const original = source.url.trim();
            const url = new URL(original);
            if (url.protocol === "https:" || url.protocol === "http:") {
                catalogSourceUrls.set(original, url.href);
                catalogSourceUrls.set(url.href, url.href);
            }
        }
    }
}

await mkdir(outputDir, { recursive: true });
for (const [key, matches] of cards) {
    await writeFile(new URL(`${key}.json`, outputDir), JSON.stringify(matches));
}
await Promise.all([
    copyFile(new URL("budoux-ja.js", budouXDir), new URL("budoux-ja.js", outputDir)),
    copyFile(new URL("LICENSE", budouXDir), new URL("LICENSE", outputDir)),
    writeFile(new URL("source-links.js", outputDir), `export default new Map(${JSON.stringify([...catalogSourceUrls])});\n`)
]);
