import { RELEASE_AT } from "../../tools/omoi-release.mjs";

// 年越し直前に取得した旧HTMLの部品だけ、切り替え後も同じ版で読めるようにする。
export const previousDirectory = "/reading-assets/previous/";
export const previousUntil = RELEASE_AT + 60 * 60 * 1000;
export const pageFiles = ["index.html", "room.html", "presentation.html"];
export const versionedFiles = ["room.js", "style.css", "theme.js", "theme.css"];

export function liveAssetUrl(url, now) {
    const path = url.pathname;
    // Liveの静的ファイル名はASCII。内部用ディレクトリや別表記での直接参照は受け付けない。
    if (path.startsWith(previousDirectory) || path.includes("%") || path.includes("//")) return null;
    const name = path.slice(1);
    const legacy = now < RELEASE_AT;
    const inFlight = now < previousUntil && url.searchParams.get("v") === "3";
    if ((legacy && pageFiles.includes(name)) || ((legacy || inFlight) && versionedFiles.includes(name))) {
        return new URL(previousDirectory + name, url.origin);
    }
    return url;
}
