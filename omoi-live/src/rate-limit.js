// /api/rooms の作成レート制限。1 つの DO に IP ごとの固定窓カウンタを保持する。
export const ROOM_CREATE_LIMIT = 30;        // clientId が取れない古いクライアント用の IP 制限
export const ROOM_CREATE_CLIENT_LIMIT = 20; // 端末ごと（学校などの共有IPでも誤制限しない）
export const ROOM_CREATE_IP_LIMIT = 120;    // IP 全体の安全網
export const ROOM_CREATE_WINDOW_MS = 10 * 60 * 1000;

// 問い報告のレート制限。報告は GitHub Issue を作るため、ルーム作成より厳しめにする
export const REPORT_CLIENT_LIMIT = 10;
export const REPORT_IP_LIMIT = 60;
export const REPORT_LIMIT = 30;
export const REPORT_WINDOW_MS = 10 * 60 * 1000;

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

        const toCheck = entry => {
            if (!entry || typeof entry !== "object") return null;
            if (typeof entry.key !== "string" || entry.key.length === 0 || entry.key.length > 128) return null;
            return {
                key: entry.key,
                limit: clampInt(entry.limit, ROOM_CREATE_IP_LIMIT, 1, 1000),
                windowMs: clampInt(entry.windowMs, ROOM_CREATE_WINDOW_MS, 60_000, 3_600_000)
            };
        };
        const checks = Array.isArray(body.checks)
            ? body.checks.map(toCheck).filter(Boolean)
            : [toCheck(body)].filter(Boolean);
        if (checks.length === 0) return json({ error: "invalid key" }, 400);

        const sql = this.state.storage.sql;
        sql.exec("CREATE TABLE IF NOT EXISTS hits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)");
        const now = Date.now();
        sql.exec("DELETE FROM hits WHERE window_start <= ?", now - 3_600_000);

        // 先に全キーを評価し、1つでも超過していればどのキーも消費しない
        const evaluated = checks.map(check => {
            const row = sql.exec("SELECT window_start, count FROM hits WHERE key = ?", check.key).toArray()[0];
            const active = row && Number(row.window_start) > now - check.windowMs;
            const count = active ? Number(row.count) : 0;
            return {
                ...check,
                active: Boolean(active),
                windowStart: active ? Number(row.window_start) : now,
                count,
                ok: count < check.limit,
                remaining: Math.max(0, check.limit - count - 1),
                retryAfterMs: active ? Math.max(1000, Number(row.window_start) + check.windowMs - now) : check.windowMs
            };
        });
        const blocked = evaluated.find(entry => !entry.ok);
        const results = evaluated.map(entry => ({
            key: entry.key,
            ok: entry.ok,
            remaining: entry.ok ? entry.remaining : 0,
            retryAfterMs: entry.ok ? undefined : entry.retryAfterMs
        }));
        if (blocked) return json({ ok: false, results, retryAfterMs: blocked.retryAfterMs }, 429);
        for (const entry of evaluated) {
            if (entry.active) {
                // 固定窓: 最初のアクセス時刻を保ったまま回数のみ増やす
                sql.exec("UPDATE hits SET count = count + 1 WHERE key = ?", entry.key);
            } else {
                // 窓が切れている（または初回）ので、このアクセスから新しい窓を始める
                sql.exec(
                    "INSERT INTO hits (key, window_start, count) VALUES (?, ?, 1) " +
                    "ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = excluded.count",
                    entry.key, now
                );
            }
        }
        return json({ ok: true, results });
    }
}
