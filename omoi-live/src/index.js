// Omoi Live: 対話モードの入口。
// - /api/rooms         ルーム作成（本流 Omoi から呼ばれる。CORS許可）
// - /api/rooms/:code/ws WebSocket 接続（RoomDO へ転送）
// - /r/:code /host/:code は public/room.html を返す。それ以外は静的アセット。
import { RoomDO } from "./room.js";

export { RoomDO };

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // 0/O/1/I を除く
const CODE_LENGTH = 6;
const MAX_QUESTIONS = 1000; // 本流の全問（level2〜4 の合計 749問）より大きく保つ
const QUESTION_MAX = 600;
const SCENARIO_MAX = 3000;
// 助け舟(会話のヒント/問いの背景/用語)。本流の実データ(ヒント3本×38字、用語3件、
// 背景約900字)より十分大きな余裕にしておく
const HINTS_MAX = 5;
const HINT_MAX = 200;
const DETAIL_MAX = 2000;
const TERMS_MAX = 5;
const TERM_MAX = 100;
const DEFINITION_MAX = 300;
// ルームの状態は storage の1つの値にまとめて保存するため、問いの合計サイズにも上限を設ける
// （SQLite backed DO の1値あたりの上限は 8 MiB。回答の分の余裕を残す）
const MAX_QUESTIONS_BYTES = 2 * 1024 * 1024;

function randomToken(length) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    let out = "";
    for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
    return out;
}

function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400"
    };
}

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders() }
    });
}

// ホストが投入する問いの配列を検証して整形する
function normalizeQuestions(body) {
    if (!body || !Array.isArray(body.questions) || body.questions.length === 0) {
        throw new Error("questions must be a non-empty array");
    }
    if (body.questions.length > MAX_QUESTIONS) {
        throw new Error(`too many questions (max ${MAX_QUESTIONS})`);
    }
    const normalized = body.questions.map(q => {
        if (!q || typeof q.question !== "string" || !q.question.trim() || q.question.length > QUESTION_MAX) {
            throw new Error("invalid question");
        }
        let scenario = "";
        if (q.scenario !== undefined && q.scenario !== null) {
            if (typeof q.scenario !== "string" || q.scenario.length > SCENARIO_MAX) {
                throw new Error("invalid scenario");
            }
            scenario = q.scenario;
        }
        let hints = [];
        if (q.hints !== undefined && q.hints !== null) {
            if (!Array.isArray(q.hints)) throw new Error("invalid hints");
            hints = q.hints.map(hint => (typeof hint === "string" ? hint.trim() : "")).filter(hint => hint);
            if (hints.length > HINTS_MAX) throw new Error("too many hints");
            if (hints.some(hint => hint.length > HINT_MAX)) throw new Error("invalid hints");
        }
        let detail = "";
        if (q.detail !== undefined && q.detail !== null) {
            if (typeof q.detail !== "string" || q.detail.length > DETAIL_MAX) throw new Error("invalid detail");
            detail = q.detail;
        }
        let terms = [];
        if (q.terms !== undefined && q.terms !== null) {
            if (!Array.isArray(q.terms) || q.terms.length > TERMS_MAX) throw new Error("invalid terms");
            terms = q.terms.map(term => {
                if (!term || typeof term.term !== "string" || !term.term.trim() || term.term.length > TERM_MAX ||
                    typeof term.definition !== "string" || term.definition.length > DEFINITION_MAX) {
                    throw new Error("invalid terms");
                }
                return { term: term.term.trim(), definition: term.definition.trim() };
            });
        }
        return { question: q.question.trim(), scenario, hints, detail, terms };
    });
    // ルームの状態は storage の1つの値にまとめて保存するので、合計サイズも制限する
    // （SQLite backed DO の1値の上限は 8MiB。回答や参加者のぶんの余裕を残して 2MiB）
    if (new TextEncoder().encode(JSON.stringify(normalized)).length > MAX_QUESTIONS_BYTES) {
        throw new Error("questions too large");
    }
    return normalized;
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname;

        // CORS プリフライト
        if (request.method === "OPTIONS" && path.startsWith("/api/")) {
            return new Response(null, { status: 204, headers: corsHeaders() });
        }

        // ルーム作成
        if (request.method === "POST" && path === "/api/rooms") {
            let questions;
            try {
                questions = normalizeQuestions(await request.json());
            } catch (error) {
                return json({ error: error.message }, 400);
            }
            const hostKey = randomToken(16);
            for (let attempt = 0; attempt < 5; attempt++) {
                const code = randomToken(CODE_LENGTH);
                const id = env.ROOM.idFromName(code);
                const stub = env.ROOM.get(id);
                const setup = await stub.fetch("https://room/setup", {
                    method: "POST",
                    body: JSON.stringify({ questions, hostKey })
                });
                if (setup.status === 409) continue; // コード重複。付け直す
                if (!setup.ok) return json({ error: "room setup failed" }, 500);
                return json({
                    code,
                    hostKey,
                    hostUrl: `/host/${code}?k=${encodeURIComponent(hostKey)}`,
                    joinUrl: `/r/${code}`
                });
            }
            return json({ error: "could not allocate room code" }, 500);
        }

        // WebSocket 接続は RoomDO へ転送
        const wsMatch = /^\/api\/rooms\/([A-Z0-9]{6})\/ws$/.exec(path);
        if (wsMatch && request.headers.get("Upgrade") === "websocket") {
            const id = env.ROOM.idFromName(wsMatch[1]);
            const stub = env.ROOM.get(id);
            return stub.fetch(request);
        }

        // /r/:code と /host/:code は room.html を返す
        const roomMatch = /^\/(r|host)\/([A-Za-z0-9]+)$/.exec(path);
        if (roomMatch) {
            const assetUrl = new URL("/room.html", url.origin);
            return await serveAsset(env, new Request(assetUrl, request));
        }

        // html_handling: none のため / は手動で index.html へ
        if (path === "/") {
            return await serveAsset(env, new Request(new URL("/index.html", url.origin), request));
        }

        // それ以外は静的アセット
        return await serveAsset(env, request);
    }
};

// 静的アセットは no-store で配る。デプロイや更新の直後に古いHTML/JSが
// 使われるのを防ぐ（ルームページは利用時間が短く、転送量も小さい）
async function serveAsset(env, request) {
    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(asset.body, { status: asset.status, headers });
}
