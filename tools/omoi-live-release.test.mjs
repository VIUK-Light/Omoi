import test from "node:test";
import assert from "node:assert/strict";
import worker from "../omoi-live/src/index.js";

const midnight = Date.parse("2026-12-31T15:00:00Z");
const request = (path, options) => new Request("https://live.example" + path, options);
const env = {
    ASSETS: { fetch: async request => new Response(new URL(request.url).pathname) }
};

test("Live reports the server clock and serves one version on both sides of midnight JST", async t => {
    const clock = t.mock.method(Date, "now", () => midnight - 1);
    for (const [time, version, prefix] of [[midnight - 1, "3", "/reading-assets/previous/"], [midnight, "3.1", "/"]]) {
        clock.mock.mockImplementation(() => time);
        const release = await worker.fetch(request("/api/release?now=0&version=3.1"), env);
        assert.equal(release.status, 200);
        assert.equal(release.headers.get("Cache-Control"), "no-store");
        assert.equal(release.headers.get("Access-Control-Allow-Origin"), "*");
        assert.deepEqual(await release.json(), { now: time, releaseAt: midnight, version });
        for (const [url, file] of [
            ["/", "index.html"], ["/host/ABC234", "room.html"], ["/r/ABC234", "room.html"],
            ["/present/ABC234", "presentation.html"], ["/room.js?v=3.1", "room.js"],
            ["/style.css", "style.css"], ["/theme.js", "theme.js"], ["/theme.css", "theme.css"]
        ]) {
            const response = await worker.fetch(request(url), env);
            assert.equal(response.headers.get("Cache-Control"), "no-store");
            assert.equal(await response.text(), prefix + file);
        }
        assert.equal((await worker.fetch(request("/reading-assets/previous/room.html"), env)).status, 404);
        assert.equal(await (await worker.fetch(request("/reading-assets/abcd1234.json"), env)).text(), "/reading-assets/abcd1234.json");
    }
    // 直前に届いたHTMLに限り、付随するJSを引き続き旧版から取得できる。
    assert.equal(await (await worker.fetch(request("/room.js?v=3"), env)).text(), "/reading-assets/previous/room.js");
    assert.equal(await (await worker.fetch(request("/room.html?v=3"), env)).text(), "/room.html");
});

test("Kids admission is held until launch and local rooms still work", async t => {
    const clock = t.mock.method(Date, "now", () => midnight - 1);
    const create = mode => request("/api/rooms", { method: "POST", body: JSON.stringify({ mode, cards: ["01"], groupCount: 0 }) });
    let checks = 0;
    const bindings = {
        RATE_LIMITER: { idFromName: () => "test", get: () => ({ fetch: async () => { checks++; return new Response(); } }) },
        ROOM: { idFromName: () => "test", get: () => ({ fetch: async () => new Response() }) }
    };
    assert.equal((await worker.fetch(create("kids"), bindings)).status, 400);
    assert.equal(checks, 0);
    for (const mode of ["standard", "classroom"]) {
        assert.equal((await worker.fetch(create(mode), bindings)).status, 403);
    }
    assert.equal(checks, 2);
    const local = { ...env, ...bindings, OMOI_LIVE_LOCAL_TEST_BYPASS: "1" };
    assert.equal(await (await worker.fetch(request("/r/ABC234"), local)).text(), "/room.html");
    assert.equal((await worker.fetch(create("kids"), local)).status, 200);
    clock.mock.mockImplementation(() => midnight);
    // 時刻以降は通常ルームと同じく本番の認証が必須。
    assert.equal((await worker.fetch(create("kids"), bindings)).status, 403);
    assert.equal(checks, 3);
});
