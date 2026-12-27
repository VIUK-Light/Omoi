(() => {
    const displayStorageKey = "omoi-display";
    const legacyStorageKey = "omoi-theme";
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const themes = {
        auto: "自動",
        light: "ライト",
        dark: "ダーク",
        sepia: "セピア",
        night: "ナイト",
        viuk: "VIUK-Light",
        "viuk-dark": "VIUK-Light dark"
    };

    const backgrounds = {
        none: "なし",
        star: "星空",
        christmas: "クリスマス",
        sakura: "桜",
        momiji: "紅葉",
        hanabi: "花火"
    };

    const defaultDisplay = {
        theme: "auto",
        background: "none",
        scrim: 55
    };

    function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (error) {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, value);
        } catch (error) {
            // 保存できない環境でも、表示そのものは続けてよい。
        }
    }

    function removeStorage(key) {
        try {
            window.localStorage.removeItem(key);
        } catch (error) {
            // 保存できない環境では何もしない。
        }
    }

    let display = { ...defaultDisplay };

    const stored = readStorage(displayStorageKey);
    if (stored) {
        try {
            const parsed = JSON.parse(stored);
            if (Object.hasOwn(themes, parsed.theme)) {
                display.theme = parsed.theme;
            }
            if (Object.hasOwn(backgrounds, parsed.background)) {
                display.background = parsed.background;
            }
            const scrim = Number(parsed.scrim);
            if (Number.isFinite(scrim)) {
                display.scrim = Math.min(100, Math.max(0, Math.round(scrim)));
            }
        } catch (error) {
            // 壊れた値は無かったことにする。
        }
    } else {
        // 以前はテーマだけを omoi-theme に保存していた。読み替えて新しい設定へ移す。
        const legacy = readStorage(legacyStorageKey);
        if (legacy && Object.hasOwn(themes, legacy)) {
            display.theme = legacy;
        }
    }

    function resolveTheme() {
        if (display.theme === "auto") {
            return mediaQuery.matches ? "dark" : "light";
        }
        return display.theme;
    }

    function applyTheme() {
        const root = document.documentElement;
        root.dataset.theme = resolveTheme();
        root.dataset.selectedTheme = display.theme;
        root.dataset.background = display.background;
        // 濃さは「背景の濃さ」なので、100%なら水幕を消して背景をそのまま見せる。
        root.style.setProperty("--omoi-scrim-opacity", String((100 - display.scrim) / 100));
    }

    function saveDisplay() {
        const isDefault = display.theme === defaultDisplay.theme
            && display.background === defaultDisplay.background
            && display.scrim === defaultDisplay.scrim;
        if (isDefault) {
            removeStorage(displayStorageKey);
        } else {
            writeStorage(displayStorageKey, JSON.stringify(display));
        }
        removeStorage(legacyStorageKey);
    }

    function updateControl(control) {
        control.querySelectorAll("[data-theme-mode]").forEach((button) => {
            button.setAttribute("aria-pressed", String(button.dataset.themeMode === display.theme));
        });

        control.querySelectorAll("[data-theme-background]").forEach((button) => {
            button.setAttribute("aria-pressed", String(display.background === button.dataset.themeBackground));
        });

        const scrimControl = control.querySelector("#themeScrimControl");
        if (scrimControl) {
            scrimControl.hidden = display.background === "none";
        }

        const range = control.querySelector("#themeScrimRange");
        if (range) {
            range.value = String(display.scrim);
        }

        const output = control.querySelector("#themeScrimValue");
        if (output) {
            output.textContent = `${display.scrim}%`;
        }
    }

    function themeSwatch(mode, label) {
        return `
            <button type="button" class="theme-swatch" data-theme-mode="${mode}" aria-pressed="false">
                <span class="theme-swatch__preview theme-swatch__preview--${mode}" aria-hidden="true"></span>
                <span class="theme-swatch__label">${label}</span>
            </button>
        `;
    }

    function backgroundSwatch(id, label) {
        return `
            <button type="button" class="theme-swatch" data-theme-background="${id}" aria-pressed="false">
                <span class="theme-swatch__preview theme-swatch__preview--${id}" aria-hidden="true"></span>
                <span class="theme-swatch__label">${label}</span>
            </button>
        `;
    }

    function panelMarkup(kids, title) {
        const names = kids ? { auto: "おまかせ", star: "ほしぞら", sakura: "さくら", momiji: "もみじ", hanabi: "はなび" } : {};
        const themeSwatches = Object.entries(themes)
            .map(([mode, label]) => themeSwatch(mode, names[mode] || label))
            .join("");
        const backgroundSwatches = Object.entries(backgrounds)
            .map(([id, label]) => backgroundSwatch(id, names[id] || label))
            .join("");

        return `
            <p class="theme-panel__title">${title}</p>
            <fieldset class="theme-panel__group">
                <legend>${kids ? "いろ" : "テーマ"}</legend>
                <div class="theme-swatches">${themeSwatches}</div>
            </fieldset>
            <fieldset class="theme-panel__group">
                <legend>${kids ? "もよう" : "背景"}</legend>
                <div class="theme-swatches theme-swatches--backgrounds">${backgroundSwatches}</div>
                <div class="theme-panel__scrim" id="themeScrimControl">
                    <label for="themeScrimRange">${kids ? "もようの こさ" : "背景の濃さ"}</label>
                    <input type="range" id="themeScrimRange" min="0" max="100" step="5" value="${display.scrim}">
                    <output id="themeScrimValue" for="themeScrimRange">${display.scrim}%</output>
                </div>
            </fieldset>
            <button type="button" class="theme-panel__reset" data-theme-reset>${kids ? "いろや もようを もとにもどす" : "表示設定を初期化"}</button>
        `;
    }

    function panelIcon() {
        return `
            <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h8M16 17h4"></path>
                <circle cx="15" cy="7" r="2"></circle>
                <circle cx="9" cy="12" r="2"></circle>
                <circle cx="14" cy="17" r="2"></circle>
            </svg>
        `;
    }

    // 季節の絵は選択時にだけ作る。座標は各隅の 240 × 180 の枠内。
    function radial(count, part) {
        return Array.from({ length: count }, (_, i) =>
            `<g transform="rotate(${360 * i / count})">${part}</g>`).join("");
    }

    function seasonalArt(id) {
        const petal = '<path d="M0 -3 Q-14 -16 -3 -24 L0 -21 L3 -24 Q14 -16 0 -3Z"/>';
        const leaf = '<path d="M0 15 -15 19 -12 13 -25 8 -17 5 -22 -8 -9 -2 -13 -19 -4 -12 0 -29 5 -12 14 -19 10 -2 23 -9 18 5 25 8 12 13 15 19 2 15 4 28 2 28Z"/><path d="M2 15 0 -18 M1 11 -13 1 M1 11 14 1" stroke="var(--omoi-page)" stroke-width="1.1" fill="none"/>';
        switch (id) {
            case "sakura":
                return `<g transform="translate(170 83) rotate(18)">${radial(5, petal)}<circle r="2"/></g>
                    <g opacity=".55" transform="translate(212 60) rotate(-24) scale(1.4)">${radial(5, petal)}</g>
                    <g opacity=".7" transform="translate(221 110) rotate(32) scale(.6)">${radial(5, petal)}</g>
                    <g transform="translate(110 102) rotate(62) scale(.55)">${petal}</g>
                    <g transform="translate(198 156) rotate(-46) scale(.45)">${petal}</g>
                    <g opacity=".65" transform="translate(68 66) rotate(135) scale(.4)">${petal}</g>`;
            case "momiji":
                return `<g transform="translate(194 81) rotate(31) scale(1.2)">${leaf}</g>
                    <g transform="translate(128 62) rotate(-23) scale(.6)" opacity=".72">${leaf}</g>
                    <g transform="translate(218 142) rotate(70) scale(.48)" opacity=".65">${leaf}</g>
                    <g transform="translate(60 99) rotate(58) scale(.36)">${leaf}</g>`;
            case "christmas": {
                const flake = radial(6, '<path d="M0 0V-21 M-6 -16 0 -10 6 -16 M-4 -20 0 -16 4 -20"/>');
                return `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                    <g transform="translate(193 82) rotate(18) scale(1.3)">${flake}</g>
                    <g transform="translate(107 65) rotate(-10) scale(.68)">${flake}</g>
                    <g transform="translate(220 141) scale(.56)">${flake}</g></g>
                    <circle cx="63" cy="94" r="2"/><circle cx="149" cy="96" r="2.4"/>
                    <circle cx="145" cy="40" r="1.6"/><circle cx="229" cy="57" r="2"/>
                    <circle cx="175" cy="128" r="1.6"/>`;
            }
            case "hanabi": {
                const burst = radial(20, '<path d="M0 -15V-40" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cy="-48" r="1.7"/><circle cy="-54" r="1"/>');
                return `<g transform="translate(191 82) rotate(5)">${burst}</g>
                    <g opacity=".8" transform="translate(97 60) rotate(-4) scale(.55)">${burst}</g>
                    <g transform="translate(140 138) scale(.3)">${burst}</g>`;
            }
            default:
                return "";
        }
    }

    function updateBackgroundLayer() {
        let layer = document.querySelector(".page-background");
        if (display.background === "none") {
            layer?.remove();
            return;
        }
        if (!layer) {
            layer = document.createElement("div");
            layer.className = "page-background";
            layer.setAttribute("aria-hidden", "true");
            document.body.prepend(layer);
        }
        const art = seasonalArt(display.background);
        layer.innerHTML = art ? `
            <svg viewBox="0 0 240 180" focusable="false"><g id="omoi-season">${art}</g></svg>
            <svg viewBox="0 0 240 180" focusable="false"><use href="#omoi-season"/></svg>` : "";
    }

    function addControl() {
        const kids = document.body.classList.contains("kids-page");
        const title = kids ? "いろと もよう" : "表示設定";
        const control = document.createElement("details");
        control.className = "theme-control";
        control.innerHTML = `
            <summary aria-label="${title}" title="${title}">${panelIcon()}</summary>
            <div class="theme-menu theme-panel" role="group" aria-label="${title}">${panelMarkup(kids, title)}</div>
        `;

        updateBackgroundLayer();

        control.addEventListener("click", (event) => {
            const themeButton = event.target.closest("button[data-theme-mode]");
            if (themeButton) {
                display.theme = themeButton.dataset.themeMode;
                applyTheme();
                saveDisplay();
                updateControl(control);
                return;
            }

            const backgroundButton = event.target.closest("button[data-theme-background]");
            if (backgroundButton) {
                display.background = backgroundButton.dataset.themeBackground;
                updateBackgroundLayer();
                applyTheme();
                saveDisplay();
                updateControl(control);
                return;
            }

            if (event.target.closest("button[data-theme-reset]")) {
                display = { ...defaultDisplay };
                updateBackgroundLayer();
                applyTheme();
                saveDisplay();
                updateControl(control);
            }
        });

        control.addEventListener("input", (event) => {
            const range = event.target.closest("input#themeScrimRange");
            if (!range) {
                return;
            }
            display.scrim = Number(range.value);
            applyTheme();
            saveDisplay();
            updateControl(control);
        });

        control.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && control.open) {
                control.open = false;
                control.querySelector("summary").focus();
            }
        });

        control.addEventListener("toggle", () => {
            if (!control.open) {
                return;
            }
            document.querySelectorAll("details.furigana-settings[open]").forEach((panel) => {
                panel.open = false;
            });
        });

        document.addEventListener("click", (event) => {
            if (!control.contains(event.target)) {
                control.open = false;
            }
        });

        document.body.append(control);
        updateControl(control);

        document.querySelectorAll("details.furigana-settings").forEach((panel) => {
            panel.addEventListener("toggle", () => {
                if (panel.open) {
                    control.open = false;
                }
            });
        });
    }

    applyTheme();
    mediaQuery.addEventListener("change", () => {
        if (display.theme === "auto") {
            applyTheme();
        }
    });

    // 低スペ端末の救済: 背景アニメーション中のフレームレートが著しく低い場合、
    // 静止画に落としてページ全体の操作性を優先する。
    function degradeIfSlow() {
        if (display.background === "none") return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const start = performance.now();
        let frames = 0;
        const tick = () => {
            frames += 1;
            const elapsed = performance.now() - start;
            if (elapsed >= 2000) {
                if (frames / (elapsed / 1000) < 30) {
                    document.documentElement.dataset.lowPower = "true";
                }
                return;
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    if (document.readyState === "loading") {
        window.addEventListener("load", () => window.setTimeout(degradeIfSlow, 1000), { once: true });
    } else {
        window.setTimeout(degradeIfSlow, 1000);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", addControl, { once: true });
    } else {
        addControl();
    }
})();
