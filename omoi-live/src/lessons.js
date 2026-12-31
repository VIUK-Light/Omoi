// 授業セットはルームと独立した非公開 R2 に保存する。閲覧用 ID と管理キーは別々に発行。
const lifetime = 365 * 24 * 60 * 60 * 1000;
const prefix = "lessons/v1/";
const idPattern = /^[A-Za-z0-9_-]{22}$/;
const publicId = /^p-\d{13}-[A-Za-z0-9_-]{22}$/;
const publicPrefix = prefix + "public/";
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

function publicLesson({ id, name, ids, heavy, edits = [], published = false, revision, updatedAt, expiresAt }) {
    return { id, name, ids, heavy, edits, published, revision, updatedAt, expiresAt };
}

function validDeck(body) {
    return typeof body?.name === "string" && body.name.trim().length > 0 && body.name.length <= 60 &&
        !/[\u0000-\u001f\u007f]/.test(body.name) && typeof body.heavy === "boolean" &&
        Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= 2048 &&
        body.ids.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id)) &&
        new Set(body.ids).size === body.ids.length &&
        (body.publish === undefined || typeof body.publish === "boolean") &&
        validEdits(body.ids, body.edits);
}

function validEdits(ids, edits = []) {
    if (!Array.isArray(edits) || edits.length > ids.length) return false;
    const remaining = new Set(ids);
    for (const edit of edits) {
        if (!remaining.delete(edit?.id) || typeof edit.question !== "string" ||
            !edit.question.trim() || edit.question.length > 600 ||
            typeof edit.scenario !== "string" || edit.scenario.length > 3000) return false;
    }
    return ids.every(id => !id.startsWith("own-") || (/^own-[a-f0-9]{32}$/.test(id) && !remaining.has(id)));
}

async function library(request, bucket, now) {
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor?.length > 2048) return reply(400, { error: "invalid cursor" });
    const page = await bucket.list({
        prefix: publicPrefix, limit: 24, include: ["customMetadata"], ...(cursor ? { cursor } : {})
    });
    const items = [];
    for (const { key, size, customMetadata: meta } of page.objects) {
        const id = key.slice(publicPrefix.length);
        if (!size || !key.startsWith(publicPrefix) || !publicId.test(id) || !(Number(meta?.expiresAt) > now)) continue;
        items.push({ id, name: decodeURIComponent(meta.name), count: Number(meta.count), edited: meta.edited === "1" });
    }
    return reply(200, { items, cursor: page.truncated ? page.cursor : null });
}

export async function lessonRequest(request, bucket, id, authorize) {
    const { method } = request;
    const listing = id === "public";
    if (id !== null && !listing && !publicId.test(id) && !idPattern.test(id)) return reply(404, { error: "not found" });
    if (!(id === null ? method === "POST" : method === "GET" || (!listing && method === "DELETE"))) {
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
        if (listing) return await library(request, bucket, now);
        if (id !== null) {
            const key = (publicId.test(id) ? publicPrefix : prefix) + id;
            const object = await bucket.get(key);
            if (!object || !object.size) return reply(404, { error: "not found" });
            const lesson = await object.json();
            if (lesson.expiresAt <= now) return reply(404, { error: "not found" });
            if (method === "GET") return reply(200, publicLesson(lesson));

            const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("Authorization") || "");
            if (!bearer || await digest(bearer[1]) !== lesson.ownerHash) return reply(403, { error: "forbidden" });
            if (body.revision !== lesson.revision) return reply(409, { error: "stale version" });
            const cleared = await bucket.put(key, "", { onlyIf: { etagMatches: object.etag } });
            if (!cleared) return reply(409, { error: "stale version" });
            await bucket.delete(key);
            return reply(200, { deleted: true });
        }

        // 作成元にも上書きを許可しない。毎回独立した ID と管理キーを発行する。
        const published = body.publish === true;
        const newId = published ? "p-" + (9999999999999 - now) + "-" + token(16) : token(16);
        const key = (published ? publicPrefix : prefix) + newId;
        const ownerKey = token(32);
        const lesson = {
            id: newId, name: body.name.trim(), ids: body.ids, heavy: body.heavy, published,
            edits: (body.edits || []).map(({ id, question, scenario }) => ({ id, question: question.trim(), scenario: scenario.trim() })),
            revision: token(16), ownerHash: await digest(ownerKey), updatedAt: now, expiresAt: now + lifetime
        };
        // 一覧は公開版のメタデータだけで作る。本文と見出しは同時に保存・削除される。
        const options = { onlyIf: new Headers({ "If-None-Match": "*" }) };
        if (published) options.customMetadata = {
            name: encodeURIComponent(lesson.name.toWellFormed()), count: String(lesson.ids.length),
            edited: lesson.edits.length ? "1" : "0", expiresAt: String(lesson.expiresAt)
        };
        const written = await bucket.put(key, JSON.stringify(lesson), options);
        if (!written) return reply(409, { error: "already exists" });
        return reply(201, { ...publicLesson(lesson), ownerKey });
    } catch {
        return reply(503, { error: "lessons unavailable" });
    }
}
