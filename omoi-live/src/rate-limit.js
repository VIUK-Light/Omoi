// /api/rooms の作成レート制限。1 つの DO に IP ごとの固定窓カウンタを保持する。
export const ROOM_CREATE_LIMIT = 30;
export const ROOM_CREATE_WINDOW_MS = 10 * 60 * 1000;

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" }
    });
}

function clampInt(value, fallback, min, max) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}

export class RateLimiterDO {
    constructor(state) {
        this.state = state;
    }

    async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/ping" && request.method === "GET") return json({ ok: true });
        if (url.pathname !== "/check" || request.method !== "POST") {
            return new Response("not found", { status: 404 });
        }
        let body;
        try { body = await request.json(); }
        catch (error) { return json({ error: "invalid json" }, 400); }

        const key = typeof body.key === "string" && body.key.length > 0 && body.key.length <= 128
            ? body.key : null;
        if (!key) return json({ error: "invalid key" }, 400);
        const limit = clampInt(body.limit, ROOM_CREATE_LIMIT, 1, 1000);
        const windowMs = clampInt(body.windowMs, ROOM_CREATE_WINDOW_MS, 60_000, 3_600_000);

        const sql = this.state.storage.sql;
        sql.exec("CREATE TABLE IF NOT EXISTS hits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)");
        const now = Date.now();
        sql.exec("DELETE FROM hits WHERE window_start <= ?", now - windowMs);
        const row = sql.exec("SELECT window_start, count FROM hits WHERE key = ?", key).toArray()[0];
        const count = row ? Number(row.count) : 0;
        if (count >= limit) {
            const retryAfterMs = Math.max(1000, Number(row.window_start) + windowMs - now);
            return json({ ok: false, retryAfterMs }, 429);
        }
        sql.exec(
            "INSERT INTO hits (key, window_start, count) VALUES (?, ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = excluded.count",
            key, now, count + 1
        );
        return json({ ok: true, remaining: limit - count - 1 });
    }
}
