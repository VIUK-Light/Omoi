// Omoi Live: 対話モードの入口。
// - /api/rooms         ルーム作成（本流 Omoi から呼ばれる。CORS許可）
// - /api/rooms/:code/ws WebSocket 接続（RoomDO へ転送）
// - /r/:code /host/:code は public/room.html を返す。それ以外は静的アセット。
import { RoomDO } from "./room.js";
import {
    RateLimiterDO,
    ROOM_CREATE_LIMIT, ROOM_CREATE_CLIENT_LIMIT, ROOM_CREATE_IP_LIMIT, ROOM_CREATE_WINDOW_MS,
    REPORT_CLIENT_LIMIT, REPORT_IP_LIMIT, REPORT_LIMIT, REPORT_WINDOW_MS
} from "./rate-limit.js";
import { verifyTurnstile, isTestMode } from "./turnstile.js";
import { createPasswordVerifier, validClassroomPassword } from "./classroom-password.js";
import { CODE_LENGTH, randomToken } from "./room-code.js";

export { RoomDO, RateLimiterDO };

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
const SUMMARY_BLOCKS_MAX = 10;
const SUMMARY_TEXT_MAX = 1000;
const SUMMARY_ITEMS_MAX = 10;
const SUMMARY_ITEM_TEXT_MAX = 500;
const SUMMARY_LABEL_MAX = 60;
const SOURCES_MAX = 5;
const SOURCE_TITLE_MAX = 200;
const SOURCE_URL_MAX = 2048;
const NOTE_MAX = 500;
// ルームの状態は storage の1つの値にまとめて保存するため、問いの合計サイズにも上限を設ける
// （SQLite backed DO の1値あたりの上限は 8 MiB。回答の分の余裕を残す）
const MAX_QUESTIONS_BYTES = 2 * 1024 * 1024;

function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400"
    };
}

function json(data, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(), ...extraHeaders }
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
        let summary = [];
        if (q.summary !== undefined && q.summary !== null) {
            if (!Array.isArray(q.summary) || q.summary.length > SUMMARY_BLOCKS_MAX) throw new Error("invalid summary");
            summary = q.summary.map(block => {
                if (!block || typeof block !== "object") throw new Error("invalid summary");
                if (block.type === "text") {
                    if (typeof block.text !== "string" || !block.text.trim() || block.text.length > SUMMARY_TEXT_MAX) {
                        throw new Error("invalid summary");
                    }
                    return { type: "text", text: block.text.trim() };
                }
                if (block.type === "bullets") {
                    if (!Array.isArray(block.items) || block.items.length === 0 || block.items.length > SUMMARY_ITEMS_MAX) {
                        throw new Error("invalid summary");
                    }
                    const items = block.items.map(item => {
                        if (!item || typeof item.text !== "string" || !item.text.trim() ||
                            item.text.length > SUMMARY_ITEM_TEXT_MAX) {
                            throw new Error("invalid summary");
                        }
                        const label = typeof item.label === "string" ? item.label.trim() : "";
                        if (label.length > SUMMARY_LABEL_MAX) throw new Error("invalid summary");
                        return { label, text: item.text.trim() };
                    });
                    return { type: "bullets", items };
                }
                throw new Error("invalid summary");
            });
        }
        let sources = [];
        if (q.sources !== undefined && q.sources !== null) {
            if (!Array.isArray(q.sources) || q.sources.length > SOURCES_MAX) throw new Error("invalid sources");
            sources = q.sources.map(source => {
                if (!source || typeof source.title !== "string" || !source.title.trim() ||
                    source.title.length > SOURCE_TITLE_MAX ||
                    typeof source.url !== "string" || !source.url.trim() ||
                    source.url.length > SOURCE_URL_MAX) {
                    throw new Error("invalid sources");
                }
                let parsed;
                try { parsed = new URL(source.url); } catch (error) { throw new Error("invalid sources"); }
                if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("invalid sources");
                return { title: source.title.trim(), url: source.url.trim() };
            });
        }
        return { question: q.question.trim(), scenario, hints, summary, detail, sources, terms };
    });
    // ルームの状態は storage の1つの値にまとめて保存するので、合計サイズも制限する
    // （SQLite backed DO の1値の上限は 8MiB。回答や参加者のぶんの余裕を残して 2MiB）
    if (new TextEncoder().encode(JSON.stringify(normalized)).length > MAX_QUESTIONS_BYTES) {
        throw new Error("questions too large");
    }
    return normalized;
}

function clientKey(request) {
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) return "ip:" + ip.trim();
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) return "ip:" + forwarded.split(",")[0].trim();
    // IP が取れない場合も制限を外さず、共通バケットで fail-closed にする
    return "ip:unknown";
}

function validClientId(clientId) {
    return typeof clientId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(clientId);
}

async function checkRateLimit(env, checks, fallbackWindowMs) {
    try {
        const id = env.RATE_LIMITER.idFromName("global");
        const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limiter/check", {
            method: "POST",
            body: JSON.stringify({ checks })
        });
        if (response.status === 429) {
            let retryAfterMs = fallbackWindowMs;
            try {
                const data = await response.json();
                if (Number.isFinite(data?.retryAfterMs)) retryAfterMs = data.retryAfterMs;
            } catch (error) { /* 既定値を使う */ }
            return { ok: false, status: 429, retryAfterMs };
        }
        if (!response.ok) return { ok: false, status: 503 };
        return { ok: true };
    } catch (error) {
        return { ok: false, status: 503 };
    }
}

async function checkRoomCreateLimit(env, request, clientId) {
    // 端末ごとの枠 + IP 全体の安全網。端末IDが無い古いクライアントは IP のみの従来の枠。
    const ipKey = clientKey(request);
    const checks = validClientId(clientId)
        ? [
            { key: "room-device:" + clientId, limit: ROOM_CREATE_CLIENT_LIMIT, windowMs: ROOM_CREATE_WINDOW_MS },
            { key: "room-" + ipKey, limit: ROOM_CREATE_IP_LIMIT, windowMs: ROOM_CREATE_WINDOW_MS }
        ]
        : [{ key: "room-" + ipKey, limit: ROOM_CREATE_LIMIT, windowMs: ROOM_CREATE_WINDOW_MS }];
    return checkRateLimit(env, checks, ROOM_CREATE_WINDOW_MS);
}

async function checkReportLimit(env, request, clientId) {
    const ipKey = clientKey(request);
    const checks = validClientId(clientId)
        ? [
            { key: "report-device:" + clientId, limit: REPORT_CLIENT_LIMIT, windowMs: REPORT_WINDOW_MS },
            { key: "report-" + ipKey, limit: REPORT_IP_LIMIT, windowMs: REPORT_WINDOW_MS }
        ]
        : [{ key: "report-" + ipKey, limit: REPORT_LIMIT, windowMs: REPORT_WINDOW_MS }];
    return checkRateLimit(env, checks, REPORT_WINDOW_MS);
}



async function createGitHubIssue(env, payload) {
    const token = env && env.GITHUB_TOKEN;
    if (!token) return { ok: false, reason: "missing-github-token" };
    const repo = (env && env.GITHUB_REPO) || "VIUK-Light/Omoi";
    const reasonLabels = {
        "inappropriate": "question-report:inappropriate",
        "typo": "question-report:typo",
        "factual": "question-report:factual",
        "other": "question-report:other"
    };
    const label = reasonLabels[payload.reason] || "question-report:other";
    const title = "[問い報告] " + payload.questionId + " - " + payload.reason;
    const body = [
        "## 報告された問い",
        "",
        "- ID: " + payload.questionId,
        "- レベル: " + payload.level,
        "- 理由: " + payload.reason,
        "",
        "### 問い",
        payload.question,
        "",
        "### 補足",
        payload.note || "（なし）",
        "",
        "### メタ情報",
        "- 報告時刻: " + new Date().toISOString(),
        "- 報告元: " + (payload.sourceUrl || "")
    ].join("\n");
    try {
        const res = await fetch("https://api.github.com/repos/" + repo + "/issues", {
            method: "POST",
            headers: {
                "Authorization": "Bearer " + token,
                "Accept": "application/vnd.github+json",
                "Content-Type": "application/json",
                "User-Agent": "Omoi-Live"
            },
            body: JSON.stringify({ title, body, labels: ["question-report", label] })
        });
        if (!res.ok) {
            const text = await res.text();
            return { ok: false, reason: "github-" + res.status, detail: text.slice(0, 300) };
        }
        const data = await res.json();
        return { ok: true, issueUrl: data.html_url, issueNumber: data.number };
    } catch (error) {
        return { ok: false, reason: "github-error" };
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname;

        // CORS プリフライト
        if (request.method === "OPTIONS" && path.startsWith("/api/")) {
            return new Response(null, { status: 204, headers: corsHeaders() });
        }

        // ヘルスチェック（監視用。値そのものは出さない）
        if (request.method === "GET" && path === "/api/health") {
            const turnstileConfigured = Boolean(env && env.TURNSTILE_SECRET);
            const testMode = isTestMode(env);
            let rateLimiterOk = false;
            try {
                const id = env.RATE_LIMITER.idFromName("health");
                const res = await env.RATE_LIMITER.get(id).fetch("https://rate-limiter/ping");
                rateLimiterOk = res.ok;
            } catch (error) { /* healthy 判定で false 扱い */ }
            const healthy = turnstileConfigured && !testMode && rateLimiterOk;
            return json({ ok: healthy, turnstileConfigured, testMode, rateLimiterOk }, healthy ? 200 : 503);
        }

        // ルーム作成
        if (request.method === "POST" && path === "/api/rooms") {
            let body;
            try {
                body = await request.json();
            } catch (error) {
                return json({ error: "invalid json" }, 400);
            }
            // レート制限（端末ごと + IP 安全網）を Bot 検証より先に掛ける
            if (!isTestMode(env)) {
                const rate = await checkRoomCreateLimit(env, request, body && body.clientId);
                if (!rate.ok) {
                    if (rate.status === 429) {
                        return json({ error: "too many room creations", retryAfterMs: rate.retryAfterMs }, 429, {
                            "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000))
                        });
                    }
                    return json({ error: "rate limiter unavailable" }, 503);
                }
            }
            const turnstile = await verifyTurnstile(env, body && body.turnstileToken, request.headers.get("CF-Connecting-IP"));
            if (!turnstile.ok) {
                return json({ error: "turnstile verification failed", reason: turnstile.reason }, 403);
            }
            const mode = body?.mode ?? "standard";
            if (mode !== "standard" && mode !== "classroom") {
                return json({ error: "invalid room mode" }, 400);
            }
            const password = body?.password;
            const passwordRequired = password !== undefined && password !== "";
            if (passwordRequired && (mode !== "classroom" || !validClassroomPassword(password))) {
                return json({ error: "invalid classroom password" }, 400);
            }
            const rosterNumberSetting = body?.rosterNumberRequired;
            if (mode === "classroom" && rosterNumberSetting !== undefined && typeof rosterNumberSetting !== "boolean") {
                return json({ error: "invalid classroom roster number setting" }, 400);
            }
            const rosterNumberRequired = mode === "classroom" && rosterNumberSetting === true;
            let questions;
            try {
                questions = normalizeQuestions(body);
            } catch (error) {
                return json({ error: error.message }, 400);
            }
            const passwordVerifier = passwordRequired ? await createPasswordVerifier(password) : null;
            const hostKey = randomToken(16);
            for (let attempt = 0; attempt < 5; attempt++) {
                const code = randomToken(CODE_LENGTH);
                const id = env.ROOM.idFromName(code);
                const stub = env.ROOM.get(id);
                const setup = await stub.fetch("https://room/setup", {
                    method: "POST",
                    body: JSON.stringify({ questions, hostKey, mode, passwordVerifier, rosterNumberRequired })
                });
                if (setup.status === 409) continue; // コード重複。付け直す
                if (!setup.ok) return json({ error: "room setup failed" }, 500);
                return json({
                    code,
                    hostKey,
                    hostUrl: `/host/${code}${mode === "classroom" ? "#" : "?"}k=${encodeURIComponent(hostKey)}`,
                    joinUrl: `/r/${code}`,
                    ...(mode === "classroom" ? { mode, passwordRequired } : {}),
                    ...(rosterNumberRequired ? { rosterNumberRequired } : {})
                });
            }
            return json({ error: "could not allocate room code" }, 500);
        }

        // 問いの報告（GitHub Issue を作成）
        if (request.method === "POST" && path === "/api/report-question") {
            let body;
            try { body = await request.json(); }
            catch (error) { return json({ error: "invalid json" }, 400); }
            // ルーム作成と同じく、Turnstile より先にレート制限を掛ける
            if (!isTestMode(env)) {
                const rate = await checkReportLimit(env, request, body && body.clientId);
                if (!rate.ok) {
                    if (rate.status === 429) {
                        return json({ error: "too many reports", retryAfterMs: rate.retryAfterMs }, 429, {
                            "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000))
                        });
                    }
                    return json({ error: "rate limiter unavailable" }, 503);
                }
            }
            const turnstile = await verifyTurnstile(env, body && body.turnstileToken, request.headers.get("CF-Connecting-IP"));
            if (!turnstile.ok) {
                return json({ error: "turnstile verification failed", reason: turnstile.reason }, 403);
            }
            const questionId = typeof body.questionId === "string" ? body.questionId.trim() : "";
            const level = Number(body.level);
            const question = typeof body.question === "string" ? body.question.trim() : "";
            const reason = typeof body.reason === "string" ? body.reason.trim() : "";
            const note = typeof body.note === "string" ? body.note.trim() : "";
            const sourceUrl = typeof body.sourceUrl === "string" ? body.sourceUrl.trim() : "";
            if (!/^[A-Za-z0-9_-]{1,80}$/.test(questionId) || !question || question.length > QUESTION_MAX ||
                ![2,3,4].includes(level) || !reason || note.length > NOTE_MAX) {
                return json({ error: "invalid report" }, 400);
            }
            const allowedReasons = new Set(["inappropriate", "typo", "factual", "other"]);
            if (!allowedReasons.has(reason)) return json({ error: "invalid reason" }, 400);
            if (sourceUrl) {
                if (sourceUrl.length > 2048) return json({ error: "invalid sourceUrl" }, 400);
                try {
                    const parsed = new URL(sourceUrl);
                    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
                        return json({ error: "invalid sourceUrl" }, 400);
                    }
                } catch (error) {
                    return json({ error: "invalid sourceUrl" }, 400);
                }
            }
            const result = await createGitHubIssue(env, { questionId, level, question, reason, note, sourceUrl });
            if (!result.ok) return json({ error: "report failed", reason: result.reason, detail: result.detail }, 502);
            return json({ ok: true, issueUrl: result.issueUrl, issueNumber: result.issueNumber });
        }

        // 入室前に、入力が必要な項目を返す。
        const accessMatch = /^\/api\/rooms\/([A-Z0-9]{6})\/access$/.exec(path);
        if (accessMatch && request.method === "GET") {
            const id = env.ROOM.idFromName(accessMatch[1]);
            return env.ROOM.get(id).fetch("https://room/access");
        }

        // WebSocket 接続は RoomDO へ転送
        const wsMatch = /^\/api\/rooms\/([A-Z0-9]{6})\/ws$/.exec(path);
        if (wsMatch && request.headers.get("Upgrade") === "websocket") {
            const id = env.ROOM.idFromName(wsMatch[1]);
            const stub = env.ROOM.get(id);
            return stub.fetch(request);
        }

        // 教師・生徒の画面と投影画面は別の HTML を返す。
        const roomMatch = /^\/(r|host|present)\/([A-Za-z0-9]+)$/.exec(path);
        if (roomMatch) {
            const assetUrl = new URL(roomMatch[1] === "present" ? "/presentation.html" : "/room.html", url.origin);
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
