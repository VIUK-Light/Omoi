// 授業セットはルームと独立した非公開 R2 に保存する。閲覧用 ID と管理キーは別々に発行。
const lifetime = 365 * 24 * 60 * 60 * 1000;
const prefix = "lessons/v1/";
const idPattern = /^[A-Za-z0-9_-]{22}$/;
const maxBytes = 192 * 1024;

function token(length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function digest(secret) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
    return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

function reply(status, data) {
    return Response.json(data, { status, headers: {
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff"
    } });
}

function publicLesson({ id, name, ids, heavy, revision, updatedAt, expiresAt }) {
    return { id, name, ids, heavy, revision, updatedAt, expiresAt };
}

function validDeck(body) {
    return typeof body?.name === "string" && body.name.trim().length > 0 && body.name.length <= 60 &&
        !/[\u0000-\u001f\u007f]/.test(body.name) && typeof body.heavy === "boolean" &&
        Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= 2048 &&
        body.ids.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id)) &&
        new Set(body.ids).size === body.ids.length;
}

export async function lessonRequest(request, bucket, id, authorize) {
    const { method } = request;
    if (id !== null && !idPattern.test(id)) return reply(404, { error: "not found" });
    if (!(id === null ? method === "POST" : ["GET", "PUT", "DELETE"].includes(method))) {
        return reply(405, { error: "method not allowed" });
    }
    if (!bucket) return reply(503, { error: "lessons unavailable" });
    let body;
    if (method !== "GET") {
        const length = request.headers.get("Content-Length");
        if (length === null || Number(length) > maxBytes) return reply(413, { error: "invalid size" });
        try { body = await request.json(); }
        catch { return reply(400, { error: "invalid json" }); }
        if (!body || (method !== "DELETE" && !validDeck(body))) return reply(400, { error: "invalid lesson" });
    }
    const blocked = await authorize(body);
    if (blocked) return blocked;

    try {
        const now = Date.now();
        const key = prefix + (id ?? token(16));
        let ownerHash, ownerKey, condition;
        if (id !== null) {
            const object = await bucket.get(key);
            if (!object || !object.size) return reply(404, { error: "not found" });
            const lesson = await object.json();
            if (lesson.expiresAt <= now) return reply(404, { error: "not found" });
            if (method === "GET") return reply(200, publicLesson(lesson));

            const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("Authorization") || "");
            if (!bearer || await digest(bearer[1]) !== lesson.ownerHash) return reply(403, { error: "forbidden" });
            if (body.revision !== lesson.revision) return reply(409, { error: "stale version" });
            ownerHash = lesson.ownerHash;
            condition = { etagMatches: object.etag };
            if (method === "DELETE") {
                // R2.delete に条件指定はない。先に内容を空にして読み取りと並行更新を止める。
                const cleared = await bucket.put(key, "", { onlyIf: condition });
                if (!cleared) return reply(409, { error: "stale version" });
                await bucket.delete(key);
                return reply(200, { deleted: true });
            }
        } else {
            ownerKey = token(32);
            ownerHash = await digest(ownerKey);
            condition = new Headers({ "If-None-Match": "*" });
        }

        // 許可したフィールドだけを保存。ルーム情報や認証トークンはコピーしない。
        const lesson = {
            id: key.slice(prefix.length), name: body.name.trim(), ids: body.ids, heavy: body.heavy,
            revision: token(16), ownerHash, updatedAt: now, expiresAt: now + lifetime
        };
        const written = await bucket.put(key, JSON.stringify(lesson), { onlyIf: condition });
        if (!written) return reply(409, { error: "stale version" });
        return reply(id === null ? 201 : 200, { ...publicLesson(lesson), ownerKey });
    } catch {
        return reply(503, { error: "lessons unavailable" });
    }
}
