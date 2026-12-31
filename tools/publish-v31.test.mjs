import test from "node:test";
import assert from "node:assert/strict";
import { payload, run } from "./publish-v31.mjs";

const at = Date.parse("2026-12-31T15:00:00Z");
const sha = "a".repeat(40);
const env = { GITHUB_SHA: sha, EXPECTED_SHA: sha, GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REPOSITORY: "VIUK-Light/Omoi", GITHUB_REF: "refs/heads/main", GH_TOKEN: "test-only" };

function fixture(start) {
    let time = start;
    let release = null, tag = null;
    const posts = [];
    async function api(path, data) {
        if (path === "/commits/main") return { sha };
        if (path === "/releases/tags/v3.1.0") return release;
        if (path === "/git/ref/tags/v3.1.0") return tag;
        assert.equal(path, "/releases");
        assert.ok(time >= at);
        assert.ok(!release);
        posts.push({ time, data });
        tag = { object: { type: "commit", sha: data.target_commitish } };
        release = { ...data, html_url: "https://github.com/VIUK-Light/Omoi/releases/tag/v3.1.0",
            published_at: new Date(time).toISOString() };
        return release;
    }
    return { posts, api, now: () => time, wait: async ms => { time += ms; } };
}

test("preflight never creates a tag; the midnight request publishes both for the exact commit", async () => {
    const { posts, api, now, wait } = fixture(at - 1200001);
    await run("--check", env, api, now, wait);
    assert.equal(posts.length, 0);
    await run("--publish", env, api, now, wait);
    assert.equal(posts.length, 1);
    const { data, time } = posts[0];
    assert.equal(time, at);
    assert.equal(data.target_commitish, sha);
    assert.equal(data.tag_name, "v3.1.0");
    assert.equal(data.name, "Omoi v3.1.0");
    assert.equal(data.draft, false);
    assert.equal(data.prerelease, false);
    assert.equal(data.make_latest, "true");
    assert.match(data.body, /Omoi Kids/);
    assert.match(data.body, /Omoi School/);
    await run("--publish", env, api, now, wait);
    assert.equal(posts.length, 1);
});

test("a lost response is verified before retrying, with no duplicate publish request", async () => {
    const { posts, api, now, wait } = fixture(at - 1);
    await run("--publish", env, async (path, data) => {
        const result = await api(path, data);
        if (data) throw new Error("simulated transport failure after publication");
        return result;
    }, now, wait);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].time, at);
});

test("wrong branch, a different tag target, premature execution and stale runs are blocked", async () => {
    for (const change of [{ GITHUB_REF: "refs/heads/v3.1" }, { EXPECTED_SHA: "f".repeat(40) },
        { GITHUB_REPOSITORY: "other/repo" }, { GITHUB_EVENT_NAME: "pull_request" }]) {
        assert.throws(() => payload({ ...env, ...change }));
    }
    const { posts, api, wait } = fixture(at);
    await assert.rejects(run("--publish", env, path => path.startsWith("/git/ref/") ?
        { object: { type: "commit", sha: "b".repeat(40) } } : api(path), () => at, wait), /別のコミット/);
    await assert.rejects(run("--publish", env, api, () => at - 3600000, wait), /待機時間/);
    await assert.rejects(run("--publish", env, api, () => at + 3600001, wait), /期間外/);
    assert.equal(posts.length, 0);
});

test("only the replacement workflow can start waiting at the 22:00 JST review", async () => {
    const finalEnv = { ...env, GITHUB_WORKFLOW_REF: "VIUK-Light/Omoi/.github/workflows/release-v31-final.yml@refs/heads/main" };
    const { posts, api, now, wait } = fixture(at - 120 * 60000);
    await run("--check", finalEnv, api, now, wait);
    assert.equal(posts.length, 0);
    await assert.rejects(run("--publish", env, api, now, wait), /待機時間/);
    await assert.rejects(run("--publish", finalEnv, api, () => at - 150 * 60000 - 1, wait), /待機時間/);
    await run("--publish", finalEnv, api, now, wait);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].time, at);
    assert.equal(posts[0].data.target_commitish, sha);
});
