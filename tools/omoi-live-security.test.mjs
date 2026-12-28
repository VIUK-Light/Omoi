import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker from "../omoi-live/src/index.js";
import { safeReturnUrl } from "../omoi-live/public/return-url.js";

test("the deploy job pins actions and installs the locked CLI outside the secrets step", () => {
    const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
    const workflow = read(".github/workflows/deploy-live.yml");
    const actions = Array.from(workflow.matchAll(/\buses:\s*(\S+)/g), match => match[1]);
    assert.ok(actions.length >= 2);
    for (const action of actions) assert.match(action, /@[0-9a-f]{40}$/);
    const [before, deploy, after] = workflow.split(/- name: (?:Deploy Worker|Health check)\s*\n/);
    assert.match(before, /persist-credentials: false/);
    assert.match(before, /node-version: '\d+\.\d+\.\d+'/);
    assert.match(before, /npm ci --ignore-scripts/);
    assert.doesNotMatch(before + after, /secrets\.CLOUDFLARE/);
    assert.match(deploy, /secrets\.CLOUDFLARE_API_TOKEN/);
    assert.match(deploy, /run: \.\/node_modules\/\.bin\/wrangler deploy$/m);
    assert.doesNotMatch(deploy, /\b(?:npx|npm|uses:)/);
    const manifest = JSON.parse(read("omoi-live/package.json"));
    const lock = JSON.parse(read("omoi-live/package-lock.json"));
    const version = manifest.devDependencies.wrangler;
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.equal(lock.packages["node_modules/wrangler"].version, version);
    for (const [name, pkg] of Object.entries(lock.packages)) {
        if (name) assert.match(pkg.integrity, /^sha512-/);
    }
});

test("production return links keep lesson parameters and exclude LAN, credentials, extra ports and unknown paths", () => {
    const live = new URL("https://live.omoi.viuk-light.org/host/ABC234");
    for (const page of ["対話/warning", "対話/warning3", "選択/level-select", "選択/custom-confirm",
        "選択/student-select", "選択/student-preview", "選択/teacher-dashboard"]) {
        const target = new URL("https://omoi.viuk-light.org/画面/" + page + ".html?deckReturn=test#settings");
        assert.equal(safeReturnUrl(target.href, live), target.href);
    }
    assert.equal(safeReturnUrl(live.origin + "/?mode=classroom", live), live.origin + "/?mode=classroom");
    for (const value of [
        "http://localhost:4173/", "https://127.0.0.1/", "http://[::1]/", "http://127.1/",
        "https://10.2.3.4/", "https://192.168.0.1/", "https://172.16.2.7/",
        "http://omoi.viuk-light.org/", "https://omoi.viuk-light.org:444/",
        "https://user@omoi.viuk-light.org/", "https://omoi.viuk-light.org.invalid/",
        live.origin + ":8443/", live.origin + "/api/rooms", "//omoi.viuk-light.org/", "javascript:void(0)", null
    ]) assert.equal(safeReturnUrl(value, live), null, value);
    const local = new URL("http://127.0.0.1:8787/");
    assert.equal(safeReturnUrl("http://localhost:4173/", local), "http://localhost:4173/");
    assert.equal(safeReturnUrl("http://192.168.1.7:4173/", local), "http://192.168.1.7:4173/");
    assert.equal(safeReturnUrl("http://10.example.com/", local), null);
});

test("WebSocket upgrades require both room and IP capacity, and fail closed when quota checks fail", async () => {
    const request = new Request("https://live.example/api/rooms/ABC234/ws", {
        headers: { Upgrade: "websocket", "CF-Connecting-IP": "192.0.2.1" }
    });
    const sizes = [];
    let calls = 0;
    const env = {
        ROOM: {
            idFromName: name => name,
            get: () => ({ fetch() { calls++; return new Response("ok"); } })
        },
        RATE_LIMITER: {
            idFromName: name => ({ "ws-ip:192.0.2.1": "client-id", "ws-room:ABC234": "room-id", global: "global" })[name],
            get: () => ({ fetch(url, init) {
                sizes.push(JSON.parse(init.body).checks);
                return Response.json({ retryAfterMs: 1501 }, { status: sizes.length === 1 ? 429 : 200 });
            } })
        }
    };
    const blocked = await worker.fetch(request, env);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("Retry-After"), "2");
    assert.deepEqual(sizes[0], [
        { key: "ws-ip:client-id", limit: 240, windowMs: 60_000 },
        { key: "ws-room:room-id", limit: 120, windowMs: 60_000 }
    ]);
    assert.equal((await worker.fetch(request, { ROOM: env.ROOM })).status, 503);
    assert.equal(calls, 0);
    assert.equal((await worker.fetch(request, env)).status, 200);
    assert.equal(calls, 1);
});
