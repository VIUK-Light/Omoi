// Live の開始元と、長い授業セットを復元できない場合の戻り先。
const entryPaths = new Set([
    "/", "/index.html", "/画面/対話/warning.html", "/画面/対話/warning3.html",
    "/画面/選択/level-select.html", "/画面/選択/custom-confirm.html",
    "/画面/選択/student-preview.html", "/画面/選択/student-select.html",
    "/画面/選択/teacher-dashboard.html"
].map(path => encodeURI(path)));

export function isLocalHost(hostname) {
    // URL が正規化したホスト名を使い、プライベート IPv4 とループバックだけを許す。
    return /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})$/.test(hostname);
}

export function safeReturnUrl(value, current) {
    if (!value) return null;
    try {
        const url = new URL(value);
        if (url.username || url.password || !entryPaths.has(url.pathname)) return null;
        if (url.origin === "https://omoi.viuk-light.org" ||
            (url.protocol === "https:" && url.origin === current.origin)) return url.href;
        // 本番の Live からは開発用のポートや LAN に戻さない。
        if (isLocalHost(current.hostname) && isLocalHost(url.hostname) &&
            (url.protocol === "http:" || url.protocol === "https:")) return url.href;
    } catch { /* 不正な戻り先には既定のリンクを使う */ }
    return null;
}
