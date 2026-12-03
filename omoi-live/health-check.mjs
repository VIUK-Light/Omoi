// 本番のヘルスチェック。Turnstile secret / ローカルバイパス / レート制限DO を確認する。
// 使い方: BASE=https://omoi-live.omoi-live.workers.dev node omoi-live/health-check.mjs
const BASE = (process.env.BASE ?? "https://omoi-live.omoi-live.workers.dev").replace(/\/+$/, "");

const response = await fetch(`${BASE}/api/health`);
let data;
try {
    data = await response.json();
} catch (error) {
    console.error(`health endpoint returned non-JSON (status ${response.status})`);
    process.exit(1);
}
console.log(JSON.stringify({ status: response.status, ...data }));
if (!response.ok || data?.ok !== true) {
    console.error("HEALTH CHECK FAILED");
    process.exit(1);
}
console.log("HEALTH OK");
