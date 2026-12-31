// v3.1を先に配置しても切替時刻まで現在のLiveを表示する。公開版が取得できなければ配備しない。
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { PREVIOUS_RELEASE } from "../tools/omoi-release.mjs";
import { previousDirectory, previousUntil, pageFiles, versionedFiles } from "./src/release.js";

if (Date.now() < previousUntil) {
    const dir = new URL("./public" + previousDirectory, import.meta.url);
    await mkdir(dir, { recursive: true });
    for (const name of [...pageFiles, ...versionedFiles]) {
        let content = execFileSync("git", ["show", PREVIOUS_RELEASE + ":omoi-live/public/" + name],
            { cwd: new URL("../", import.meta.url), encoding: "utf8" });
        if (pageFiles.includes(name)) {
            for (const file of versionedFiles) {
                content = content.replaceAll('"/' + file + '"', '"/' + file + '?v=3"');
            }
        }
        await writeFile(new URL(name, dir), content);
    }
}
