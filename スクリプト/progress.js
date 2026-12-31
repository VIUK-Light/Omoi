// 途中までの質問の進み具合を端末に保存し、選択画面で「前回の続き」を案内する。
(() => {
    const storageKey = "omoi-progress";
    const selectionKey = "omoi-selection";
    const dismissedKey = "omoi-progress-resume-dismissed";
    const maxAge = 7 * 24 * 60 * 60 * 1000;
    const selectionMaxAge = 60 * 60 * 1000;
    const tokenPattern = /^[A-Za-z0-9_-]{6,64}$/;
    const modes = new Set(["student", "all", "custom"]);
    const levelNames = {
        2: "低",
        3: "中",
        4: "高"
    };
    const levelLabels = {
        2: "意見が分かれる身近な話",
        3: "社会や価値観について",
        4: "人生に関わる難しい選択"
    };
    const modeLabels = {
        student: "学校・若者向け",
        all: "すべてから選ぶ",
        custom: "自分で選ぶ"
    };

    function readStorage(key, area = "localStorage") {
        try {
            return window[area].getItem(key);
        } catch (error) {
            return null;
        }
    }

    function writeStorage(key, value, area = "localStorage") {
        try {
            window[area].setItem(key, value);
        } catch (error) {
            // 保存できない環境でも、質問はそのまま続けられる。
        }
    }

    function removeStorage(key, area = "localStorage") {
        try {
            window[area].removeItem(key);
        } catch (error) {
            // 保存できない環境では何もしない。
        }
    }

    function createToken() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return window.crypto.randomUUID().replace(/-/g, "");
        }
        const bytes = new Uint8Array(16);
        if (window.crypto && typeof window.crypto.getRandomValues === "function") {
            window.crypto.getRandomValues(bytes);
        } else {
            for (let index = 0; index < bytes.length; index++) {
                bytes[index] = Math.floor(Math.random() * 256);
            }
        }
        return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    }

    function isStringArray(value) {
        return Array.isArray(value) &&
            value.every(item => typeof item === "string" && item.trim() !== "");
    }

    function isMode(value) {
        return modes.has(value);
    }

    function isStudentSettings(value) {
        if (!value || typeof value !== "object" || Array.isArray(value)) return false;
        if (!isStringArray(value.themes ?? [])) return false;
        if (!value.themes.every(theme => /^[a-z][a-z_]{0,30}$/.test(theme))) return false;
        if (!Array.isArray(value.levels ?? [])) return false;
        if (!value.levels.every(level => [2, 3, 4].includes(level))) return false;
        if (!(value.count === "all" ||
            (Number.isInteger(value.count) && value.count >= 1 && value.count <= 200))) {
            return false;
        }
        if (typeof value.heavy !== "boolean") return false;
        if (typeof value.classroom !== "boolean") return false;
        if (!["default", "themes", "selection"].includes(value.source)) return false;
        return true;
    }

    function isValid(data) {
        if (!data || ![1, 2, 3].includes(data.version) || !tokenPattern.test(data.token)) return false;
        if (!Array.isArray(data.ids) || data.ids.length === 0) return false;
        if (!data.ids.every(id => typeof id === "string" && id.trim() !== "")) return false;
        if (!Number.isInteger(data.index) || data.index < 0 || data.index >= data.ids.length) return false;
        if (typeof data.updatedAt !== "number") return false;
        if (data.version === 1) {
            if (!Number.isInteger(data.level) || !levelLabels[data.level]) return false;
        } else {
            if (!isMode(data.mode)) return false;
            if (data.mode === "all") {
                if (data.pickup === true) {
                    if (data.level !== undefined) return false;
                } else if (!Number.isInteger(data.level) || !levelLabels[data.level]) {
                    return false;
                }
            }
            if (data.mode === "custom" && (!isStringArray(data.labels) || !isStringArray(data.selectedIds) ||
                (data.excludedIds !== undefined && !isStringArray(data.excludedIds)))) return false;
            if (data.classroom !== undefined && typeof data.classroom !== "boolean") return false;
            if (data.version === 3 && data.mode === "student" &&
                !isStudentSettings(data.student)) {
                return false;
            }
        }
        return Date.now() - data.updatedAt <= maxAge;
    }

    function isValidSelection(data) {
        return Boolean(data) &&
            data.version === 1 &&
            tokenPattern.test(data.token) &&
            (data.mode === "student" || data.mode === "custom") &&
            isStringArray(data.labels) &&
            isStringArray(data.ids) &&
            (data.excludedIds === undefined || isStringArray(data.excludedIds)) &&
            typeof data.createdAt === "number" &&
            Date.now() - data.createdAt <= selectionMaxAge;
    }

    function read() {
        const raw = readStorage(storageKey);
        if (!raw) return null;
        let data;
        try {
            data = JSON.parse(raw);
        } catch (error) {
            removeStorage(storageKey);
            return null;
        }
        if (!isValid(data)) {
            removeStorage(storageKey);
            return null;
        }
        // 旧版は個別選択と除外が重なった問いを出題順にも保存していた。
        if (data.version >= 2 && data.mode === "custom" && data.excludedIds?.length) {
            const excluded = new Set(data.excludedIds);
            const keep = id => !excluded.has(id);
            const before = data.ids.slice(0, data.index).filter(keep).length;
            data.ids = data.ids.filter(keep);
            if (!data.ids.length) return null;
            data.index = Math.min(before, data.ids.length - 1);
            data.selectedIds = data.selectedIds.filter(keep);
        }
        return data;
    }

    function write(data) {
        writeStorage(storageKey, JSON.stringify(data));
    }

    // 受け取ったカスタム共有URLはそのまま渡せるようにし、進捗はこの履歴項目
    // だけに置く。「前回の続き」用の共有ストレージとは別に保持する。
    function readSharedProgress(key) {
        try {
            const saved = window.history?.state?.omoiSharedProgress;
            if (saved?.key !== key || saved.data?.mode !== "custom" || !isValid(saved.data)) return null;
            return saved.data;
        } catch (error) {
            return null;
        }
    }

    function writeSharedProgress(key, data) {
        if (data.mode !== "custom" || !isValid(data)) return;
        try {
            window.history.replaceState({
                ...window.history.state,
                omoiSharedProgress: { key, data }
            }, "", window.location.href);
        } catch (error) {
            // 履歴APIを使えない環境では「前回の続き」から再開できる。
        }
    }

    function clearSharedProgress(key, token) {
        try {
            const saved = window.history?.state?.omoiSharedProgress;
            if (!token || saved?.key !== key || saved.data?.token !== token) return;
            const state = { ...window.history.state };
            delete state.omoiSharedProgress;
            window.history.replaceState(state, "", window.location.href);
        } catch (error) {}
    }

    function clear(token) {
        if (!token || read()?.token !== token) return;
        removeStorage(storageKey);
        if (readStorage(dismissedKey) === token) removeStorage(dismissedKey);
    }

    // 確認中の選択はタブごとに保持する。以前の版の保存分も読み取れるようにする。
    const selectionAreas = ["sessionStorage", "localStorage"];

    function writeSelection(data) {
        if (!isValidSelection(data)) return false;
        const text = JSON.stringify(data);
        for (const area of selectionAreas) {
            writeStorage(selectionKey, text, area);
            if (readStorage(selectionKey, area) === text) return true;
        }
        return false;
    }

    function selectionIn(area) {
        const raw = readStorage(selectionKey, area);
        if (!raw) return null;
        let data;
        try {
            data = JSON.parse(raw);
        } catch (error) {
            removeStorage(selectionKey, area);
            return null;
        }
        if (!isValidSelection(data)) {
            removeStorage(selectionKey, area);
            return null;
        }
        if (data.mode === "custom" && data.excludedIds?.length) {
            const excluded = new Set(data.excludedIds);
            data.ids = data.ids.filter(id => !excluded.has(id));
        }
        return data;
    }

    function readSelection(token) {
        for (const area of selectionAreas) {
            const data = selectionIn(area);
            if (data?.token === token) return data;
        }
        return null;
    }

    function clearSelection(token) {
        if (!token) return;
        for (const area of selectionAreas) {
            if (selectionIn(area)?.token === token) removeStorage(selectionKey, area);
        }
    }

    function buildQuestionUrl(data) {
        const url = new URL("../対話/question.html", window.location.href);
        url.search = "";
        const mode = data.version === 1 ? "all" : data.mode;
        url.searchParams.set("mode", mode);
        if (mode === "all") {
            if (data.pickup === true) {
                url.searchParams.set("pickup", "1");
            } else {
                url.searchParams.set("level", String(data.level));
            }
            url.searchParams.set("id", data.ids[data.index]);
        }
        if (mode === "student" && data.version === 3 && data.student) {
            const settings = data.student;
            if (settings.source === "selection") {
                // 別タブで進捗が変わっても、再開リンクはこのセットを指し続ける。
                window.OmoiShare.setOrderedDeckIds(url, data.ids);
            }
            if (settings.themes.length > 0) {
                url.searchParams.set("themes", settings.themes.join(","));
            }
            if (settings.levels.length > 0) {
                url.searchParams.set("levels", settings.levels.join(","));
            }
            if (settings.count !== "all") {
                url.searchParams.set("count", String(settings.count));
            }
            if (settings.heavy) {
                url.searchParams.set("heavy", "1");
            }
            if (data.classroom === true || settings.classroom) {
                url.searchParams.set("classroom", "1");
            }
        }
        url.searchParams.set("session", data.token);
        return url.href;
    }

    function resumeDetail(data) {
        const position = `${data.index + 1}問目から`;
        if (data.version === 1) {
            return `${levelNames[data.level]}｜${levelLabels[data.level]}・${position}`;
        }
        if (data.mode === "all") {
            if (data.pickup === true) {
                return `今月のピックアップ質問｜${data.ids.length}問・${position}`;
            }
            return `${levelNames[data.level]}｜${levelLabels[data.level]}・${position}`;
        }
        if (data.mode === "student") {
            const settings = data.version === 3 ? data.student : null;
            const parts = [];
            if (settings?.source === "selection") {
                parts.push(`選んだ${data.ids.length}問`);
            } else if (settings) {
                if (settings.themes.length > 0) {
                    parts.push(`${settings.themes.length}テーマ`);
                }
                if (settings.levels.length > 0) {
                    parts.push(`${[...settings.levels]
                        .sort((left, right) => left - right)
                        .map(value => levelNames[value])
                        .join("・")}`);
                }
                if (settings.count !== "all") {
                    parts.push(`${settings.count}問`);
                }
            }
            if (data.classroom === true || settings?.classroom === true) {
                parts.push("授業モード");
            }
            return `${modeLabels.student}${parts.length > 0 ? `｜${parts.join("・")}` : ""}・${position}`;
        }
        const labels = typeof data.labels?.length === "number" ? data.labels.length : 0;
        const selected = typeof data.selectedIds?.length === "number" ? data.selectedIds.length : 0;
        const summary = labels > 0
            ? `${labels}カテゴリー${selected > 0 ? `＋${selected}問` : ""}`
            : `${selected}問`;
        return `${modeLabels.custom}｜${summary}・${position}`;
    }

    function hydrateResumeNotice() {
        const notice = document.getElementById("resumeNotice");
        if (!notice) return;
        const data = read();
        const dismissed = readStorage(dismissedKey);
        if (!data || dismissed === data.token) {
            notice.hidden = true;
            return;
        }
        const detail = document.getElementById("resumeNoticeDetail");
        if (detail) {
            detail.textContent = resumeDetail(data);
        }
        const link = document.getElementById("resumeNoticeLink");
        if (link) {
            link.href = buildQuestionUrl(data);
        }
        const close = document.getElementById("resumeNoticeClose");
        if (close) {
            close.addEventListener("click", function () {
                writeStorage(dismissedKey, data.token);
                notice.hidden = true;
                const firstMode = document.querySelector(".mode-link");
                const firstLevel = document.querySelector('input[name="level"]');
                const target = firstMode ?? firstLevel;
                if (target && typeof target.focus === "function") {
                    target.focus();
                }
            });
        }
        notice.hidden = false;
    }

    window.OmoiProgress = {
        createToken,
        read,
        write,
        readSharedProgress,
        writeSharedProgress,
        clearSharedProgress,
        clear,
        writeSelection,
        readSelection,
        clearSelection,
        buildQuestionUrl
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", hydrateResumeNotice, { once: true });
    } else {
        hydrateResumeNotice();
    }
})();
