// カード番号での配布と Omoi Live の両方で、同じ授業画面を使う。
(() => {
    const $ = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const sharing = window.OmoiSharedLessons;
    const childLink = params.has("play");
    const teacher = (params.has("teacher") || params.has("s")) && !params.has("cards") && !childLink;
    let sharedLesson = null;
    let refreshCloud;
    const cards = new Map(kidsDecks.flat().map(card => [card.number, card]));
    const maxCards = 3;
    const view = createKidsCardView(() => live.active ? live.leave() : finishLesson(), $("stage-actions"));
    const cardText = $("play").querySelector(".trial-card");
    const hint = $("trial-hint");
    const more = $("more");
    let originalMoreLabel;
    if (teacher) hint.querySelector("p").setAttribute("data-phrases", "");
    const screens = ["class-home", "prepare", "join", "connecting", "play", "finish"];
    let lesson = [];
    let position = 0;
    let currentScreen;

    // 選んだカードと進み具合を、このタブの履歴に置く。再読み込みや「戻る」で
    // 続きに戻れる。Live の進行はサーバーから届くので、ここには残さない。
    function saveLesson(push = false) {
        if (params.has("live")) return;
        const kids = {
            screen: currentScreen, position, delivery: delivery(),
            groupCount: Number($("group-count").value),
            ...(teacher ? { ...lessonDeck(), name: $("cloudName").value } : { cards: lesson.map(card => card.number).join("") })
        };
        try {
            const url = teacher ? (sharedLesson ? "?s=" + sharedLesson.id : "?teacher") : location.href;
            if (push) history.pushState({ kids }, "", url);
            else history.replaceState({ kids }, "", url);
        } catch {
            // 履歴を使えない環境でも、授業はそのまま進められる。
        }
    }

    function restoreLesson(saved) {
        const selected = teacher && saved?.ids?.length ? resolveCards(saved.ids, saved.edits)
            : saved?.cards ? decodeLesson(saved.cards) : [];
        if (!selected || !(teacher ? ["prepare", "play", "finish"] : ["join", "play", "finish"]).includes(saved?.screen)) return false;
        if (!["prepare", "join"].includes(saved.screen) && !selected.length) return false;
        if (saved.screen === "play" && !(saved.position >= 0 && saved.position < selected.length * 3)) return false;
        lesson = selected;
        position = saved.position;
        showScreen(saved.screen);
        if (teacher) {
            if (saved.name) $("cloudName").value = saved.name;
            const choice = $("delivery").querySelector(`input[value="${saved.delivery}"]`);
            if (choice) choice.checked = true;
            const count = [...$("group-count").options].find(option => Number(option.value) === saved.groupCount);
            if (count) count.selected = true;
            showDelivery();
            listTheme();
        }
        if (saved.screen === "play") showStep();
        return true;
    }

    function showScreen(id) {
        currentScreen = id;
        for (const screen of screens) $(screen).hidden = screen !== id;
        $("stop").hidden = id !== "play";
        $("teacher-tools").hidden = !teacher || id !== "play";
        $("large-text").hidden = teacher || id !== "play";
        $("fullscreen").hidden = id !== "play";
        if (id !== "play") $("manage").hidden = true;
        $("back").hidden = id === "play";
        $("reading-setting").hidden = id === "prepare" || id === "connecting";
        if (id !== "class-home") {
            $("back").href = "./";
            $("back").querySelector("span").textContent = id === "prepare" ? "使う人を選び直す"
                : id === "connecting" ? "さいしょにもどる" : "もどる";
        }
        if (id === "join") $("code").focus();
        else if (id !== "play") $(id).querySelector("h1").focus();
    }

    function decodeLesson(code) {
        if (!/^\d+$/.test(code) || code.length % 2 || code.length > maxCards * 2) return null;
        const numbers = code.match(/../g);
        if (new Set(numbers).size !== numbers.length || numbers.some(n => !cards.has(n))) return null;
        return numbers.map(n => cards.get(n));
    }

    function normalizedCode(value) {
        return value.normalize("NFKC").replace(/[\s-]/g, "").toUpperCase();
    }

    function joinLesson(value) {
        const digits = normalizedCode(value);
        const selected = decodeLesson(digits);
        if (!selected) {
            showScreen("join");
            $("code").setAttribute("aria-invalid", "true");
            let message = "カードが見つからないよ。先生の数字をたしかめてね。";
            if (!digits) message = "先生の数字を入れてね。";
            else if (/^[A-Z0-9]{6}$/.test(digits) && /[A-Z]/.test(digits)) {
                message = "「ライブのコード」をえらんでみてね。";
            } else if (/\D/.test(digits)) message = "数字だけを入れてね。";
            else if (digits.length % 2) message = "数字を2つずつ入れてね。";
            setKidsText($("code-error"), message);
            return;
        }
        lesson = selected;
        startLesson();
    }

    const liveChoice = $("join-mode").querySelector('[value="live"]');
    function updateJoinMode() {
        const enteringLive = liveChoice.checked;
        $("code").inputMode = enteringLive ? "text" : "numeric";
        $("code").setAttribute("aria-labelledby", enteringLive ? "live-label" : "cards-label");
        $("code").removeAttribute("aria-invalid");
        $("code-error").textContent = "";
        $("code-note").textContent = enteringLive ? "6つの もじを いれてね。" : "「04 17」は「0417」でもいいよ。";
        $("join-action").textContent = enteringLive ? "Omoi Live にはいる" : "ひらく";
    }
    $("join-form").addEventListener("submit", event => {
        event.preventDefault();
        if (liveChoice.checked) {
            const code = normalizedCode($("code").value);
            if (/^[A-Z0-9]{6}$/.test(code)) location.href = "?live=" + code;
            else {
                $("code").setAttribute("aria-invalid", "true");
                $("code-error").textContent = "6つの もじを たしかめてね。";
            }
        } else joinLesson($("code").value);
    });
    $("join-mode").addEventListener("change", updateJoinMode);
    $("code").addEventListener("input", () => {
        $("code").removeAttribute("aria-invalid");
        $("code-error").textContent = "";
    });

    function textElement(tag, text) {
        const element = document.createElement(tag);
        element.textContent = text;
        return element;
    }

    function listTheme() {
        const theme = $("themes").querySelector(":checked").value;
        $("library-cards").replaceChildren();
        for (const card of kidsDecks[theme]) {
            const label = document.createElement("label");
            label.className = "label-card";
            const box = document.createElement("input");
            box.type = "checkbox";
            box.value = card.number;
            const words = document.createElement("span");
            words.className = "label-card-body";
            words.append(textElement("strong", card.topic), textElement("small", card.question));
            label.append(box, textElement("span", card.number), words);
            $("library-cards").append(label);
        }
        updateLesson();
    }

    function lessonDeck() {
        return {
            edition: "kids", heavy: false, ids: lesson.map(card => card.number),
            edits: lesson.filter(card => card.teacherText).map(card => ({
                id: card.number, question: card.question, scenario: card.scene
            }))
        };
    }

    function editedCard(number, question, scene) {
        return {
            number, topic: cards.get(number)?.topic || "先生のカード", question, scene,
            teacherText: true, more: "ほかの人なら、どう考えるかな？"
        };
    }

    // 保存済みの授業と Live で同じカードを復元する。本文が欠けた自作カードは開かない。
    function resolveCards(ids, edits = []) {
        if (!Array.isArray(ids) || !ids.length || ids.length > maxCards || new Set(ids).size !== ids.length) return null;
        if (!Array.isArray(edits) || edits.length > ids.length) return null;
        const map = new Map(cards);
        const remaining = new Set(ids);
        for (const edit of edits) {
            if (!remaining.delete(edit?.id) || (!cards.has(edit.id) && !/^own-[a-f0-9]{32}$/.test(edit.id)) ||
                typeof edit.question !== "string" || !edit.question.trim() || edit.question.length > 120 ||
                typeof edit.scenario !== "string" || edit.scenario.length > 200) return null;
            map.set(edit.id, editedCard(edit.id, edit.question, edit.scenario));
        }
        return ids.every(id => map.has(id)) ? ids.map(id => map.get(id)) : null;
    }

    let editing;
    function openEditor(index) {
        editing = index;
        const card = lesson[index];
        $("cardEditorTitle").textContent = card ? "カードを編集" : "自分でカードを作る";
        $("kidQuestion").value = card?.question || "";
        $("kidQuestion").setCustomValidity("");
        $("kidScene").value = card?.scene || "";
        $("kidReset").hidden = !card?.teacherText || !cards.has(card.number);
        $("cardEditor").showModal();
        $("kidQuestion").focus();
    }
    function applyEdit(card) {
        lesson[editing] = card;
        $("cardEditor").close();
        updateLesson();
        $("selection").children[editing].querySelector(".edit-card").focus();
    }
    $("newCard").onclick = () => openEditor(lesson.length);
    $("kidCancel").onclick = () => $("cardEditor").close();
    $("kidReset").onclick = () => applyEdit(cards.get(lesson[editing].number));
    $("kidQuestion").oninput = () => $("kidQuestion").setCustomValidity("");
    $("cardEditorForm").onsubmit = event => {
        event.preventDefault();
        const question = $("kidQuestion").value.trim();
        if (!question) {
            $("kidQuestion").setCustomValidity("問いを入力してください。");
            $("kidQuestion").reportValidity();
            return;
        }
        const scene = $("kidScene").value.trim();
        const number = lesson[editing]?.number || "own-" + window.OmoiLessonCards.token();
        const base = cards.get(number);
        applyEdit(base && question === base.question && scene === base.scene ? base : editedCard(number, question, scene));
    };

    function updateLesson() {
        for (const box of $("library-cards").querySelectorAll("input")) {
            box.checked = lesson.some(card => card.number === box.value);
            box.disabled = !box.checked && lesson.length === maxCards;
        }
        $("selection").replaceChildren();
        lesson.forEach((card, index) => {
            const row = document.createElement("li");
            const details = document.createElement("details");
            const title = !cards.has(card.number) ? "自作　" + card.question.slice(0, 16)
                : card.number + "　" + card.topic + (card.teacherText ? "（編集済み）" : "");
            details.append(textElement("summary", title), textElement("p", card.scene), textElement("strong", card.question));
            row.append(details);
            const actions = document.createElement("div");
            actions.className = "card-actions";
            function action(text, label, click) {
                const button = textElement("button", text);
                button.type = "button";
                button.setAttribute("aria-label", label);
                button.onclick = click;
                actions.append(button);
                return button;
            }
            const label = (index + 1) + "枚目を";
            action("編集", label + "編集", () => openEditor(index)).className = "edit-card";
            for (const offset of [-1, 1]) {
                const to = index + offset;
                if (!lesson[to]) continue;
                action(offset < 0 ? "↑" : "↓", label + (offset < 0 ? "上" : "下") + "へ移動", () => {
                    [lesson[index], lesson[to]] = [lesson[to], lesson[index]];
                    updateLesson();
                    $("selection").children[to].querySelector("summary").focus();
                });
            }
            action("×", cards.has(card.number) ? card.topic + "を外す" : label + "外す", () => {
                lesson.splice(index, 1);
                updateLesson();
                const rows = $("selection").children;
                ((rows[index] || rows[index - 1])?.querySelector("summary") || $("newCard")).focus();
            });
            row.append(actions);
            $("selection").append(row);
        });
        $("total").textContent = lesson.length + " / " + maxCards;
        $("empty").hidden = lesson.length > 0;
        $("limit").hidden = lesson.length < maxCards;
        $("newCard").disabled = lesson.length >= maxCards;
        $("project").disabled = $("distribute").disabled = !lesson.length;
        $("editedNote").hidden = !lesson.some(card => card.teacherText);
        refreshCloud?.();
    }

    $("themes").addEventListener("change", listTheme);
    $("library-cards").addEventListener("change", event => {
        const card = cards.get(event.target.value);
        if (event.target.checked) lesson.push(card);
        else lesson.splice(lesson.findIndex(selected => selected.number === card.number), 1);
        updateLesson();
    });

    function shareLesson() {
        const numbers = lesson.map(card => card.number);
        const link = new URL("./", location.href);
        const edited = !live.active && lesson.some(card => card.teacherText);
        if (edited && !sharedLesson) return;
        if (live.active) link.searchParams.set("live", live.code);
        else if (edited) link.searchParams.set("play", sharedLesson.playId);
        else link.searchParams.set("cards", numbers.join(""));
        const local = link.protocol === "file:" || ["localhost", "0.0.0.0", "[::1]"].includes(link.hostname)
            || /^127\./.test(link.hostname);
        $("local-link-note").hidden = !local;
        $("share-note").textContent = live.active ? "「子ども」→「ライブのコード」で入れる6文字"
            : edited ? "先生が作ったカードです。QRコードかURLでひらいてね。" : "「子ども」で入れる数字";
        $("share-code").textContent = live.active ? live.code : edited ? "" : numbers.join(" ");
        $("share-link").value = link.href;
        $("copy-state").textContent = "";
        $("qr").replaceChildren();
        if (window.qrcode) {
            const qr = window.qrcode(0, "M");
            qr.addData(link.href);
            qr.make();
            $("qr").innerHTML = qr.createSvgTag({ scalable: true, title: "子ども用のQRコード" });
        }
        $("share").showModal();
    }

    $("copy").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText($("share-link").value);
            $("copy-state").textContent = "リンクをコピーしました。";
        } catch {
            $("share-link").select();
            $("copy-state").textContent = "選択したリンクをコピーしてください。";
        }
    });
    $("distribute").addEventListener("click", shareLesson);
    $("share-again").addEventListener("click", shareLesson);

    function startLesson() {
        position = 0;
        // 準備や入力の画面から始めたときは、「戻る」でその画面に戻れるようにする。
        const push = ["prepare", "join"].includes(currentScreen);
        showScreen("play");
        if (push) saveLesson(true);
        showStep();
    }

    // 挿絵の枠は保ち、ふりがなを含む本文があふれたときだけ余白や改行を調整する。
    // 子どもが拡大を選んだ場合は文字の大きさを保ち、縦に読めるようにする。
    function fitLesson() {
        const play = $("play");
        if (play.hidden) return;
        delete play.dataset.fit;
        for (const size of ["compact", "short"]) {
            if (document.documentElement.scrollHeight <= window.innerHeight + 1) break;
            play.dataset.fit = size;
        }
    }
    window.addEventListener("resize", fitLesson);
    document.fonts.ready.then(fitLesson);

    // 投影中だけ本文と追加の問いを切り替える。授業の進み具合は変えない。
    function focusHint(active) {
        if (cardText.hidden === active) return;
        cardText.hidden = active;
        $("speaker").setAttribute("aria-describedby", active ? "count topic trial-hint" : "count topic scene question");
        if (active) originalMoreLabel = more.getAttribute("aria-label");
        setKidsText(more.querySelector("span"), active ? "もとのカードへ" : originalMoreLabel);
    }

    function showStep() {
        focusHint(false);
        const index = Math.floor(position / 3);
        const step = position % 3;
        const card = lesson[index];
        const count = (index + 1) + " / " + lesson.length;
        $("play").dataset.step = ["think", "talk", "reflect"][step];
        // 二文の場面と前の問いを再掲するときは、句読点での改行を優先する。
        $("scene").toggleAttribute("data-phrases", step !== 0 || /。./u.test(card.scene));
        const art = "illustrations/" + card.number + ".webp";
        $("picture").hidden = !!card.teacherText;
        if (!card.teacherText && $("picture").getAttribute("src") !== art) $("picture").src = art;
        $("count").hidden = lesson.length === 1;
        $("previous").disabled = position === 0;
        if (step === 0) {
            view.show({ title: "一人で考えよう", card, count, action: "話し合う", moreLabel: "もっと考える" });
        } else if (step === 1) {
            view.show({
                title: "みんなで話そう", count, action: "ふりかえる",
                card: { ...card, scene: card.question, question: "どう考えた？ そのわけも話してみよう。" }
            });
        } else {
            view.show({
                title: "ふりかえり", card: kidsReflection(card), count,
                action: index === lesson.length - 1 ? "おわる" : "つぎのカードへ"
            });
        }
        fitLesson();
        saveLesson();
    }

    function finishLesson() {
        leaveWideView();
        showScreen("finish");
        saveLesson();
    }

    $("next").addEventListener("click", () => {
        if (live.active) return live.move(1);
        position++;
        if (position === lesson.length * 3) finishLesson();
        else showStep();
    });
    $("previous").addEventListener("click", () => {
        if (live.active) return live.move(-1);
        position--;
        showStep();
    });
    const delivery = () => $("delivery").querySelector("input:checked").value;
    function showDelivery() {
        const mode = delivery();
        const local = mode === "local";
        $("group-count-field").hidden = mode !== "groups";
        $("distribute").hidden = !local;
        $("project").querySelector("span").textContent = local ? "投影を始める" : "Liveを始める";
        $("delivery-note").textContent = {
            local: "配ったカードは手元の端末で進められます。",
            class: "先生が全員の画面を進めます。名前・回答の入力はありません。",
            groups: "班に1台なら一緒に入力します。1人1台なら班内で投票し、代表が意見をまとめます。"
        }[mode];
        $("delivery-error").textContent = "";
        $("delivery-name").textContent = mode === "groups"
            ? `Omoi Live（${$("group-count").value}班）`
            : $("delivery").querySelector("input:checked").parentElement.textContent.trim();
    }
    $("delivery").addEventListener("change", () => {
        showDelivery();
        saveLesson();
    });
    $("change-delivery").addEventListener("click", () => {
        $("delivery").querySelector("input:checked").focus({ preventScroll: true });
        $("delivery").scrollIntoView({ block: "center" });
    });
    $("project").addEventListener("click", () => {
        const mode = delivery();
        if (mode === "local") return startLesson();
        const groupCount = mode === "groups" ? Number($("group-count").value) : 0;
        const { ids, edits } = lessonDeck();
        live.create(ids, groupCount, edits.length ? edits : undefined);
    });
    $("again").addEventListener("click", startLesson);
    $("change").addEventListener("click", event => {
        ignoreSecondPress(event);
        if (params.has("live")) {
            location.href = teacher ? "?teacher" : "?join";
            return;
        }
        if (teacher) {
            // 授業は準備の画面から始まるので、履歴を重ねずに元の準備へ戻る。
            // 続けて押しても二つ戻らないよう、先に画面を切り替える。
            showScreen("prepare");
            if (history.state?.kids) history.back();
        } else location.href = "?join";
    });
    more.addEventListener("click", () => {
        focusHint(teacher && document.body.classList.contains("lesson-wide") && !hint.hidden);
        fitLesson();
        if (hint.hidden) return;
        // 画面が小さいときは追加の問いを優先して、入る範囲で操作まで見せる。
        $("stage-actions").scrollIntoView({ block: "nearest" });
        hint.scrollIntoView({ block: "nearest" });
    });
    $("large-text").addEventListener("click", () => {
        const large = $("play").classList.toggle("large-text");
        $("large-text").setAttribute("aria-pressed", String(large));
        fitLesson();
    });

    // 全画面にできない端末でも、授業に必要な操作だけを残して表示する。
    const fullscreen = $("fullscreen");
    function setWideView(wide) {
        document.body.classList.toggle("lesson-wide", wide);
        focusHint(teacher && wide && !hint.hidden);
        const native = Boolean(document.fullscreenElement);
        const label = teacher && (wide ? native : document.fullscreenEnabled)
            ? (wide ? "全画面を終了" : "全画面")
            : (wide ? "もどす" : "ひろげる");
        fullscreen.querySelector("span").textContent = label;
        fullscreen.setAttribute("aria-label", label);
        fitLesson();
        window.scrollTo(0, 0);
    }

    function leaveWideView() {
        setWideView(false);
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => setWideView(!$("play").hidden));
        }
    }

    fullscreen.addEventListener("click", async () => {
        if (document.body.classList.contains("lesson-wide")) {
            leaveWideView();
            return;
        }
        if (document.fullscreenEnabled) {
            try {
                await document.documentElement.requestFullscreen();
                return;
            } catch {
                // ブラウザーが要求を拒否したときも、同じボタンで元に戻せる。
            }
        }
        setWideView(true);
    });
    document.addEventListener("fullscreenchange", () => {
        setWideView(Boolean(document.fullscreenElement) && !$("play").hidden);
    });
    document.addEventListener("keydown", event => {
        if (!document.body.classList.contains("lesson-wide") || document.querySelector("dialog[open]")) return;
        if (event.key === "Escape" && !document.fullscreenElement) leaveWideView();
        if (!teacher || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === "ArrowRight") $("next").click();
        if (event.key === "ArrowLeft") $("previous").click();
    });

    setWideView(false);
    const live = createKidsLive({
        teacher, cards, resolveCards, shareLesson, finishLesson,
        connecting: () => showScreen("connecting"),
        display(state) {
            const changed = $("play").hidden || position !== state.position;
            lesson = state.cards.map(number => cards.get(number));
            position = state.position;
            if ($("play").hidden) showScreen("play");
            if (changed) showStep();
            const canMove = teacher || state.representative;
            $("previous").hidden = !canMove;
            $("next").hidden = !canMove || (!teacher && position === lesson.length * 3 - 1);
            $("next").parentElement.hidden = $("previous").hidden && $("next").hidden;
            fitLesson();
        }
    });
    if (!teacher) $("stop").textContent = "やめる";
    setKidsText($("change").querySelector("span"), teacher ? "カードをえらびなおす" : "数字を入れなおす");
    if (params.has("live")) {
        document.body.classList.toggle("presenter", teacher);
        $("again").hidden = true;
        $("stop-title").textContent = teacher ? "全員の授業を終了しますか？" : "ここで やめますか？";
        $("stop-note").textContent = teacher
            ? "終了すると全員の接続が切れ、班の意見や投票は消えます。"
            : "この がめんだけ とじるよ。";
        if (teacher) $("leave").textContent = "授業を終了";
        setKidsText($("change").querySelector("span"), teacher ? "授業の準備にもどる" : "もどる");
        live.connect(params.get("live"));
    } else {
        document.body.classList.toggle("presenter", teacher);
        if (params.has("join") && params.has("code")) {
            liveChoice.checked = true;
            $("code").value = params.get("code").slice(0, 6);
            updateJoinMode();
        }
        if (teacher || childLink) {
            prepareLesson();
        } else if (!restoreLesson(history.state?.kids)) {
            if (params.has("cards")) joinLesson(params.get("cards"));
            else if (params.has("join")) {
                showScreen("join");
                saveLesson();
            }
        }
        window.addEventListener("popstate", event => {
            if (!event.state?.kids) return;
            leaveWideView();
            for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
            restoreLesson(event.state.kids);
        });
    }

    function lockPreparation(busy) {
        for (const area of document.querySelectorAll("#prepare .library, #prepare .lesson")) area.inert = busy;
    }

    async function prepareLesson() {
        const saved = history.state?.kids;
        if (teacher) document.title = "授業の準備 - Omoi Kids for school";
        const fromUrl = childLink || params.has("s");
        if (fromUrl) {
            showScreen(teacher ? "prepare" : "connecting");
            lockPreparation(true);
            if (teacher) $("lessonLoad").textContent = "授業を読み込んでいます…";
            try {
                const data = childLink ? await sharing.loadCards(params.get("play")) : await sharing.load(params.get("s"));
                const selected = resolveCards(data.ids, data.edits);
                if (!selected) throw new Error("カードが見つかりません。");
                lesson = selected;
                $("lessonLoad").textContent = "";
                if (childLink) {
                    if (saved?.screen === "finish") showScreen("finish");
                    else if (saved?.screen === "play" && saved.position >= 0 && saved.position < lesson.length * 3) {
                        position = saved.position;
                        showScreen("play");
                        showStep();
                    } else startLesson();
                    return;
                }
            } catch (error) {
                if (teacher) {
                    $("prepare").querySelector(".library").hidden = true;
                    $("prepare").querySelector(".lesson").hidden = true;
                    $("lessonLoad").textContent = error.message;
                    $("lessonLoad").scrollIntoView({ block: "center" });
                } else {
                    showScreen("join");
                    setKidsText($("code-error"), "カードがひらけないよ。先生にきいてね。");
                }
                return;
            } finally { lockPreparation(false); }
        }
        if (fromUrl || !restoreLesson(saved)) {
            listTheme();
            showScreen("prepare");
            if (fromUrl && saved?.ids && JSON.stringify(saved.ids) === JSON.stringify(lessonDeck().ids)) {
                restoreLesson({ ...saved, ...lessonDeck() });
            }
        }
        $("jumpToLesson").hidden = false;
        refreshCloud = sharing.init(lessonDeck, {
            lock: lockPreparation,
            onReady(version) {
                sharedLesson = version;
                const unfinished = !version && lesson.some(card => card.teacherText);
                $("distribute").disabled = !lesson.length || unfinished;
                $("share-again").hidden = unfinished;
                // 本文と授業名のどちらの変更でも、共有URLと下書きの履歴を一致させる。
                saveLesson();
            }
        });
    }
})();
