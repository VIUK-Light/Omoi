// Turnstile 検証。シークレット未設定は fail-closed。
// ローカル開発・結合テストだけ OMOI_LIVE_LOCAL_TEST_BYPASS=1 で明示的にスキップする。
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function isTestMode(env) {
    return Boolean(env && env.OMOI_LIVE_LOCAL_TEST_BYPASS === "1");
}

export async function verifyTurnstile(env, token, remoteIp) {
    if (isTestMode(env)) return { ok: true, skipped: true, reason: "test-mode" };
    if (!env || !env.TURNSTILE_SECRET) return { ok: false, reason: "turnstile-not-configured" };
    if (typeof token !== "string" || !token) return { ok: false, reason: "missing-token" };
    try {
        const body = new URLSearchParams();
        body.set("secret", env.TURNSTILE_SECRET);
        body.set("response", token);
        if (remoteIp) body.set("remoteip", remoteIp);
        const res = await fetch(SITEVERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(8000) });
        const data = await res.json();
        if (data && data.success === true) return { ok: true };
        return { ok: false, reason: (data && data["error-codes"]) || "verification-failed" };
    } catch (error) {
        return { ok: false, reason: "verification-error" };
    }
}
