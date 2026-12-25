import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("初回案内の配信用 CSS が Astryx Neutral の値と一致する", () => {
    const generate = fileURLToPath(new URL("./generate-welcome-theme.mjs", import.meta.url));
    execFileSync(process.execPath, [generate, "--check"]);
});
