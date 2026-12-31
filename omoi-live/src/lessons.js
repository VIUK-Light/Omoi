// 授業セットはルームと独立した非公開 R2 に保存する。閲覧用 ID と管理キーは別々に発行。
const lifetime = 365 * 24 * 60 * 60 * 1000;
const prefix = "lessons/v1/";
const idPattern = /^[A-Za-z0-9_-]{22}$/;
// 旧形式のURLも、個別の閲覧と削除には使える。
const legacyId = /^p-\d{13}-[A-Za-z0-9_-]{22}$/;
const legacyPrefix = prefix + "public/";
const kidsId = /^k-[A-Za-z0-9_-]{22}$/;
const childId = /^c-[A-Za-z0-9_-]{22}$/;
const maxBytes = 192 * 1024;

function token(length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function digest(secret) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
    return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

// 子ども用URLから先生用URLを復元できないようにする。どちらも同じオブジェクトを参照する。
async function distributionId(id) {
    const hash = await digest(id);
    return "c-" + hash.slice(0, 22).replaceAll("+", "-").replaceAll("/", "_");
}

function reply(status, data) {
    return Response.json(data, { status, headers: {
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff"
    } });
}

function publicLesson({ edition, playId, id, name, ids, heavy, edits = [], revision, updatedAt, expiresAt }) {
    return { edition, playId, id, name, ids, heavy, edits, revision, updatedAt, expiresAt };
}

function validDeck(body) {
    return typeof body?.name === "string" && body.name.trim().length > 0 && body.name.length <= 60 &&
        !/[\u0000-\u001f\u007f]/.test(body.name) && typeof body.heavy === "boolean" &&
        Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= 2048 &&
        body.ids.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id)) &&
        new Set(body.ids).size === body.ids.length &&
        (body.publish === undefined || body.publish === false) &&
        (body.edition === "kids" ? validKidsCards(body.ids, body.edits)
            : body.edition === undefined && validEdits(body.ids, body.edits));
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

// 保存時とLive開始時に同じ制限を適用し、公式カードと先生が書いた文だけを渡す。
export function validKidsCards(ids, edits = []) {
    return Array.isArray(ids) && ids.length >= 1 && ids.length <= 3 && new Set(ids).size === ids.length &&
        ids.every(id => typeof id === "string" && /^(?:0[1-9]|1[0-8]|own-[a-f0-9]{32})$/.test(id)) &&
        validEdits(ids, edits) && edits.every(edit => edit.question.length <= 120 && edit.scenario.length <= 200);
}

export function lessonEdits(edits = []) {
    return edits.map(({ id, question, scenario }) => ({ id, question: question.trim(), scenario: scenario.trim() }));
}

export async function lessonRequest(request, bucket, id, authorize) {
    const { method } = request;
    const child = childId.test(id);
    if (id !== null && !child && !kidsId.test(id) && !legacyId.test(id) && !idPattern.test(id)) return reply(404, { error: "not found" });
    if (!(id === null ? method === "POST" : method === "GET" || (!child && method === "DELETE"))) {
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
        if (id !== null) {
            const storageId = kidsId.test(id) ? await distributionId(id) : id;
            const key = (legacyId.test(id) ? legacyPrefix : prefix) + storageId;
            const object = await bucket.get(key);
            if (!object || !object.size) return reply(404, { error: "not found" });
            const lesson = await object.json();
            if (lesson.expiresAt <= now) return reply(404, { error: "not found" });
            if (child) return reply(200, { ids: lesson.ids, edits: lesson.edits });
            if (lesson.id !== id) return reply(404, { error: "not found" });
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
        const kids = body.edition === "kids";
        const newId = (kids ? "k-" : "") + token(16);
        const playId = kids ? await distributionId(newId) : undefined;
        const key = prefix + (playId || newId);
        const ownerKey = token(32);
        const lesson = {
            id: newId, name: body.name.trim(), ids: body.ids, heavy: body.heavy,
            edition: body.edition, playId, edits: lessonEdits(body.edits),
            revision: token(16), ownerHash: await digest(ownerKey), updatedAt: now, expiresAt: now + lifetime
        };
        const written = await bucket.put(key, JSON.stringify(lesson), {
            onlyIf: new Headers({ "If-None-Match": "*" })
        });
        if (!written) return reply(409, { error: "already exists" });
        return reply(201, { ...publicLesson(lesson), ownerKey });
    } catch {
        return reply(503, { error: "lessons unavailable" });
    }
}
