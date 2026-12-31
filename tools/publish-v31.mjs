// v3.1.0 限定。配備済みの main の SHA を固定し、タグと正式リリースを一度の API 呼び出しで作る。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { RELEASE_AT } from "./omoi-release.mjs";

const repo = "VIUK-Light/Omoi";
const tag = "v3.1.0";
const name = "Omoi v3.1.0";
const notes = readFileSync(new URL("../.github/omoi-v3.1.0.md", import.meta.url), "utf8");
const deadline = RELEASE_AT + 60 * 60 * 1000;

export function payload(env) {
    if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== "refs/heads/main" ||
        env.GITHUB_EVENT_NAME !== "workflow_dispatch" || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) ||
        env.GITHUB_SHA !== env.EXPECTED_SHA) throw new Error("公開を指定した main のコミットが一致しません。");
    return {
        tag_name: tag, name, body: notes, target_commitish: env.GITHUB_SHA,
        draft: false, prerelease: false, make_latest: "true"
    };
}

async function github(path, data) {
    const response = await fetch("https://api.github.com/repos/" + repo + path, {
        method: data ? "POST" : "GET",
        headers: {
            Authorization: "Bearer " + process.env.GH_TOKEN,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "Omoi-Release"
        },
        redirect: "error", signal: AbortSignal.timeout(15000),
        body: data ? JSON.stringify(data) : undefined
    });
    if (!data && response.status === 404) return null;
    if (!response.ok) throw new Error("GitHub " + path + " HTTP " + response.status + " " + (await response.text()).slice(0, 500));
    return response.json();
}

async function state(api, sha) {
    const [release, ref] = await Promise.all([api("/releases/tags/" + tag), api("/git/ref/tags/" + tag)]);
    if (ref && (ref.object.type !== "commit" || ref.object.sha !== sha)) {
        throw new Error("既存タグが別のコミットを指しています。タグは変更しません。");
    }
    if (!release) return false;
    if (!ref || release.draft || release.prerelease || release.name !== name || release.tag_name !== tag) {
        throw new Error("既存のリリースまたはタグが公開予定と一致しません。");
    }
    console.log("正式リリースとタグを確認しました", release.html_url, ref.object.sha);
    return true;
}

export async function run(mode, env, api = github, now = Date.now, wait = sleep) {
    const data = payload(env);
    if (!["--check", "--publish"].includes(mode) || !env.GH_TOKEN) throw new Error("実行方法または認証情報を確認してください。");
    const sha = data.target_commitish;
    console.log(name, sha, new Date(RELEASE_AT).toISOString());
    if (await state(api, sha)) return;
    if (mode === "--check") {
        const main = await api("/commits/main");
        if (main?.sha !== sha) throw new Error("準備中に main が更新されました。");
        if (now() >= deadline) throw new Error("公開期間を過ぎています。");
        console.log("公開前の確認が完了しました。タグとリリースは未作成です。");
        return;
    }
    // 22時の再検査版だけは環境タイマーを使わず、独立したジョブで元日まで待つ。
    const replacement = env.GITHUB_WORKFLOW_REF === repo + "/.github/workflows/release-v31-final.yml@refs/heads/main";
    const maxWaitMinutes = replacement ? 150 : 50;
    if (RELEASE_AT - now() > maxWaitMinutes * 60 * 1000) throw new Error("公開までの待機時間が長すぎます。");
    while (now() < RELEASE_AT - 5000) await wait(RELEASE_AT - 5000 - now());
    if (await state(api, sha)) return;
    while (now() < RELEASE_AT) await wait(RELEASE_AT - now());
    for (let attempt = 0; attempt < 5; attempt++) {
        if (now() < RELEASE_AT || now() > deadline) throw new Error("指定の公開期間外です。");
        try {
            if (attempt > 0 && await state(api, sha)) return;
            const release = await api("/releases", data);
            console.log("GitHub がリリース作成を受け付けました", release.html_url, release.published_at);
            if (await state(api, sha)) return;
            throw new Error("作成直後のリリースをまだ確認できません。");
        } catch (error) {
            console.error("公開または確認に失敗しました", attempt + 1, error.message);
            if (attempt === 4) throw error;
            await wait(2000 * (attempt + 1));
        }
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await run(process.argv[2], process.env);
