import test from "node:test";
import assert from "node:assert/strict";
import { RateLimiterDO } from "../omoi-live/src/rate-limit.js";

// RateLimiterDO が使う SQL だけを再現する最小のインメモリ実装。
// 固定窓の開始時刻がアクセスのたびにずれないことを確認する。
function fakeState() {
    const rows = new Map();
    const sql = {
        exec(query, ...params) {
            if (query.startsWith("CREATE TABLE")) return;
            if (query.startsWith("DELETE FROM hits")) {
                for (const [key, row] of rows) {
                    if (row.window_start <= params[0]) rows.delete(key);
                }
                return;
            }
            if (query.startsWith("SELECT")) {
                const row = rows.get(params[0]);
                return { toArray: () => (row ? [{ ...row }] : []) };
            }
            if (query.startsWith("UPDATE hits")) {
                const row = rows.get(params[0]);
                if (row) row.count += 1;
                return;
            }
            if (query.startsWith("INSERT INTO hits")) {
                rows.set(params[0], { window_start: params[1], count: 1 });
                return;
            }
            throw new Error(`unexpected SQL: ${query}`);
        }
    };
    return { storage: { sql }, rows };
}

async function check(limiter, checks) {
    const response = await limiter.fetch(new Request("https://rate-limiter/check", {
        method: "POST",
        body: JSON.stringify({ checks })
    }));
    return { status: response.status, body: await response.json() };
}

test("fixed window keeps the first access time and resets after it expires", async () => {
    const state = fakeState();
    const limiter = new RateLimiterDO(state);
    const originalNow = Date.now;
    let now = 1_000_000;
    Date.now = () => now;
    try {
        const limit = { key: "test", limit: 2, windowMs: 60_000 };
        assert.equal((await check(limiter, [limit])).status, 200);
        assert.equal((await check(limiter, [limit])).status, 200);
        assert.equal((await check(limiter, [limit])).status, 429);
        assert.equal(state.rows.get("test").window_start, 1_000_000);

        // 窓の途中でアクセスしても開始時刻は動かない
        now += 30_000;
        assert.equal((await check(limiter, [limit])).status, 429);
        assert.equal(state.rows.get("test").window_start, 1_000_000);

        // 窓が切れたら新しい開始時刻で数え直す
        now += 31_000;
        assert.equal((await check(limiter, [limit])).status, 200);
        assert.equal(state.rows.get("test").window_start, 1_061_000);
        assert.equal(state.rows.get("test").count, 1);
    } finally {
        Date.now = originalNow;
    }
});

test("a blocked request does not consume any of the other keys", async () => {
    const state = fakeState();
    const limiter = new RateLimiterDO(state);
    const checks = [
        { key: "device", limit: 1, windowMs: 60_000 },
        { key: "ip", limit: 5, windowMs: 60_000 }
    ];
    assert.equal((await check(limiter, checks)).status, 200);
    assert.equal(state.rows.get("device").count, 1);
    assert.equal(state.rows.get("ip").count, 1);

    assert.equal((await check(limiter, checks)).status, 429);
    assert.equal(state.rows.get("device").count, 1);
    assert.equal(state.rows.get("ip").count, 1);
});
