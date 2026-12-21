import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readingAssetKey } from "../omoi-live/public/reading-text.js";

test("Live builds separate readings for existing rooms, edited cards and corrections", async t => {
    const root = await mkdtemp(join(tmpdir(), "omoi-room-assets-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const name of [
        "omoi-live/package.json", "omoi-live/public/reading-text.js", "omoi-live/build-reading-assets.mjs",
        "tools/furigana-schema.mjs", "スクリプト/published-questions.js", "スクリプト/vendor/budoux"
    ]) {
        const path = join(root, name);
        await mkdir(dirname(path), { recursive: true });
        await cp(new URL("../" + name, import.meta.url), path, { recursive: true });
    }
    const data = join(root, "データ/質問");
    await mkdir(data, { recursive: true });
    const save = (file, content) => writeFile(join(data, file + ".json"), JSON.stringify(content));
    const common = { level: 3, category: "school_and_youth", topic: "support", labels: ["student", "school"], sensitivity: 1 };
    const first = { ...common, id: "first", question: "今日どうする？", scenario: "学校にいる。" };
    const second = { ...common, id: "second", question: "明日どうする？", scenario: "学校にいる。" };
    const question = (ruby, reading) => [{ ruby, reading }, { text: "どうする？" }];
    const scenario = [{ ruby: "学校", reading: "がっこう" }, { text: "にいる。" }];
    const hints = [{ ruby: "友達", reading: "ともだち" }];
    const original = { question: question("今日", "きょう"), scenario, "hints.0": hints };
    for (const level of [2, 4]) {
        await save("level" + level, []);
        await save("level" + level + "-furigana", {});
    }
    await save("level3", [{ ...first, hints: ["友達"] }, second]);
    await save("level3-furigana", { first: original, second: { question: question("明日", "あした"), scenario } });
    const corrected = { ...second, furigana: { question: question("明日", "あす") } };
    const changed = { ...first, question: "今度どうする？", scenario: "教室にいる。", furigana: {
        question: question("今度", "こんど"), scenario: [{ ruby: "教室", reading: "きょうしつ" }, { text: "にいる。" }]
    } };
    await save("workspace", { version: 1, changes: [
        { id: first.id, base: first, card: changed }, { id: second.id, base: second, card: corrected }
    ] });
    execFileSync(process.execPath, ["omoi-live/build-reading-assets.mjs"], { cwd: root });
    for (const [card, readings] of [
        [first, original],
        [changed, { ...changed.furigana, "hints.0": hints }],
        [corrected, { ...corrected.furigana, scenario }]
    ]) {
        const { question, scenario } = card;
        const key = readingAssetKey(question, scenario);
        const file = join(root, "omoi-live/public/reading-assets", key + ".json");
        assert.deepEqual(JSON.parse(await readFile(file, "utf8")), [{ question, scenario, readings }]);
    }
});
