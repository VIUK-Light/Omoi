// GitHub Pages にアップロードする静的ファイルのみを組み立てる。作業ツリーや .dev.vars はコピーしない。
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RELEASE_AT, PREVIOUS_RELEASE } from "./omoi-release.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const runtime = readFileSync(new URL("./release-page.js", import.meta.url), "utf8");
const previousDir = "omoi-2026";
const oldAssets = ["スクリプト", "スタイル", "データ", "画像"];
const pages = [":(top,glob)*.html", "education", "topics", "kids", "school", "画面", ...oldAssets,
    "CNAME", "LICENSE", "LICENSE-MIT", "NOTICE", "robots.txt", "sitemap.xml", "og-image.png",
    "omoi-live/public/qrcode.js", "research", "staging-r6", "資料"];

function git(...args) {
    return execFileSync("git", args, { cwd: root, maxBuffer: 100 * 1024 * 1024 });
}

function extract(ref, paths, destination) {
    const tar = git("archive", "--format=tar", ref, "--", ...paths);
    mkdirSync(destination, { recursive: true });
    execFileSync("tar", ["-xf", "-", "-C", destination], { input: tar });
}

// 旧版は専用のデータ・CSS・JSを読む。通常のリンクや共有URLは両方とも従来どおり。
function previousPaths(html) {
    return html.replace(/((?:src|href|srcset|data-src)=["'])(?:\.\.\/|\.\/|\/)*(スクリプト|スタイル|画像|データ)\//g, "$1/" + previousDir + "/$2/");
}

function literal(html) {
    return JSON.stringify(html).replaceAll("<", "\\u003c");
}

export function timedPage(previous, next, home) {
    // HTML はビルドで固定した文字列のみ。URL・APIの応答テキストは文書に挿入しない。
    const old = previousPaths(previous || "");
    const css = old.match(/<link rel="stylesheet"[^>]*>/gi) || [];
    const before = "document.write(" + literal(old) + ");";
    const meta = (previous || "").match(/<(?:meta\b[^>]*|title>[^<]*<\/title|link rel="canonical"[^>]*)>/gi) || [];
    // JS 無効時には、固定した旧版の本文をそのまま使う。ブラウザの noscript の扱いに従う。
    // 旧版に入れ子が生じる場合はフィルターで書き換えず、配信物の生成を止める。
    const noScript = previous ? old.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] : '<a href="/">Omoi</a>';
    if (!noScript || noScript.toLowerCase().includes("noscript")) {
        throw new Error("旧版の本文を noscript 内にそのまま配置できません");
    }
    return [
        '<!doctype html><html lang="ja"><head><meta charset="utf-8">',
        ...meta.filter(line => !/charset=/i.test(line)),
        previous ? '' : '<title>Omoi</title><meta name="robots" content="noindex">',
        '<noscript>', ...css, '</noscript></head><body><noscript>', noScript, '</noscript>',
        '<script type="module">', runtime,
        'function show(ready) {',
        previous ? '' : 'if (!ready) { location.replace("/"); return; }',
        'document.open();',
        'if (ready) { document.write(' + literal(next) + '); }',
        previous ? 'else { ' + before + ' }' : '',
        'document.close();',
        '}',
        'startOmoi(' + RELEASE_AT + ', show, ' + home + ');',
        '</script></body></html>'
    ].join("\n");
}

export function buildPages(destination, now = Date.now()) {
    if (existsSync(destination)) throw new Error("出力先が既に存在します: " + destination);
    extract("HEAD", pages, destination);
    if (now >= RELEASE_AT) return "3.1";
    // 新入口を検索結果に載せるのは通常配信に切り替えてから。
    writeFileSync(join(destination, "sitemap.xml"), git("show", PREVIOUS_RELEASE + ":sitemap.xml"));
    const archive = join(destination, previousDir);
    extract(PREVIOUS_RELEASE, oldAssets, archive);
    const list = (ref, glob) => git("ls-tree", "-r", "--name-only", "-z", ref, "--", glob).toString().split("\0").filter(Boolean);
    for (const file of list(PREVIOUS_RELEASE, "スクリプト")) {
        if (!file.endsWith(".js")) continue;
        const path = join(archive, file);
        // 配備直後、キャッシュに旧 HTML が残っていても削除済みのファイルを解決できるようにする。
        if (!existsSync(join(destination, file))) writeFileSync(join(destination, file), readFileSync(path));
        const js = readFileSync(path, "utf8");
        writeFileSync(path, js.replace(/\.\.\/\.\.\/(データ|画像)\//g, "/" + previousDir + "/$1/"));
    }
    const entries = ref => list(ref, ".").filter(f => f.endsWith(".html") && !f.startsWith("omoi-live/") && !f.startsWith("google"));
    const previous = new Set(entries(PREVIOUS_RELEASE));
    for (const name of entries("HEAD")) {
        const path = join(destination, name);
        const old = previous.has(name) ? git("show", PREVIOUS_RELEASE + ":" + name).toString() : null;
        const next = readFileSync(path, "utf8");
        if (old === next && (!/(スクリプト|スタイル|データ|画像)\//.test(next) || next.includes('id="legacy-target"'))) continue;
        writeFileSync(path, timedPage(old, next, name === "index.html"));
    }
    return "3 → 3.1";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const output = resolve(process.argv[2] || "dist");
    console.log("Omoi Pages", buildPages(output), output);
}
