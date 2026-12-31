// 1つの Live ルームを先生と子どもで共有する。配布リンクにはルームコードだけを載せる。
function createKidsLive({ teacher, cards, resolveCards, connecting, display, finishLesson, shareLesson }) {
    const $ = id => document.getElementById(id);
    const steps = ["一人で考える", "話し合う", "ふりかえる"];
    const groupName = n => n + ([1, 3, 6, 8, 10].includes(n) ? "ぱん" : "はん");
    const cardAt = position => state.cards[Math.floor(position / steps.length)];
    const field = () => "omoi-kids-" + (teacher ? "teacher-" : "child-") + code;
    let code, credential, state, socket, timer;
    let attempt = 0;
    let active = false;
    let group = 0;
    let pendingOpinion = null;
    let autoShare = false;
    // 書きかけの文はこのページのメモリだけに置き、送信済みの文とは分ける。
    const drafts = { idea: new Map(), opinion: new Map() };
    const ownIdea = () => state.ideas.find(idea => idea.number === state.number);
    const submitted = kind => kind === "idea" ? ownIdea()?.text ?? "" : state.opinion;

    function clearWriting() {
        drafts.idea.clear();
        drafts.opinion.clear();
        pendingOpinion = null;
        $("ideas").replaceChildren();
        $("idea-text").value = $("opinion-text").value = "";
        $("use-idea").onclick = null;
    }

    function showDraft(kind) {
        const editable = kind === "idea" ? state.groupSize > 1 : state.representative;
        const unsent = editable && drafts[kind].has(cardAt(state.position));
        $(kind + "-draft").hidden = !unsent;
        const hints = editable ? [kind + "-note"] : [];
        if (kind === "idea" && !$("idea-warning").hidden) hints.push("idea-warning");
        if (unsent) hints.push(kind + "-draft");
        $(kind + "-text").setAttribute("aria-describedby", hints.join(" "));
    }

    function edit(kind) {
        const card = cardAt(state.position);
        const value = $(kind + "-text").value;
        if (value === submitted(kind)) drafts[kind].delete(card);
        else drafts[kind].set(card, value);
        showDraft(kind);
        if (kind === "opinion") $("use-idea").disabled = !!value.trim();
    }

    function notice(text) {
        $("live-notice").hidden = !text;
        $("live-notice").textContent = text;
        if ($("progress").open) $("progress-status").textContent = text;
        if ($("write").open) $("opinion-status").textContent = text;
    }

    async function create(numbers, groupCount, edits) {
        const button = $("project");
        if (button.disabled) return;
        const controls = [$("themes"), $("library-cards"), $("delivery"), $("change-delivery"), button,
            $("newCard"), $("cloudCreate"), ...$("selection").querySelectorAll("button")];
        const previous = controls.map(control => control.disabled);
        for (const control of controls) control.disabled = true;
        button.setAttribute("aria-busy", "true");
        $("delivery-error").textContent = "Omoi Live に接続しています…";
        try {
            const info = await OmoiLive.createRoom(numbers, { mode: "kids", groupCount, edits });
            // 先生の鍵は作成したタブだけで使う。URL、QRコード、子ども用の状態には含めない。
            code = info.code;
            sessionStorage.setItem(field(), info.hostKey);
            sessionStorage.setItem(field() + "-invite", "yes");
            location.href = "?teacher&live=" + code;
        } catch (error) {
            $("delivery-error").textContent = "Live を始められませんでした。接続を確認して、もう一度お試しください。";
            controls.forEach((control, i) => { control.disabled = previous[i]; });
            button.removeAttribute("aria-busy");
        }
    }

    function failed(text) {
        active = false;
        clearWriting();
        clearTimeout(timer);
        socket?.close();
        if (teacher) $("live-title").textContent = text;
        else setKidsText($("live-title"), text);
        $("group-choices").hidden = true;
        $("confirm-group").hidden = true;
        $("retry").hidden = false;
        const back = $("connection-back");
        if (teacher) {
            back.href = "?teacher";
            back.textContent = "授業の準備にもどる";
        } else {
            back.href = "?join&code=" + encodeURIComponent(code);
            back.classList.add("start-button");
            setKidsText(back, "コードを入れなおす");
        }
        for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
        connecting();
    }

    async function connect(roomCode) {
        code = roomCode;
        connecting();
        if (!/^[A-Z0-9]{6}$/.test(code)) return failed("コードをたしかめてね。");
        try {
            credential = sessionStorage.getItem(field());
            autoShare = teacher && !!sessionStorage.getItem(field() + "-invite");
            if (teacher && !credential) return failed("授業を作ったタブから開いてください。");
            active = true;
            if (!teacher && !credential) {
                const res = await fetch(OmoiLive.origin() + "/api/rooms/" + code + "/access",
                    { cache: "no-store", signal: AbortSignal.timeout(10000) });
                if (!res.ok) return failed("教室が見つからないよ。");
                const access = await res.json();
                if (access.mode !== "kids") return failed("コードをたしかめてね。");
                if (access.groupCount) {
                    function chooseGroup() {
                        $("live-title").textContent = "じぶんの はんを えらんでね";
                        $("group-choices").hidden = false;
                        $("confirm-group").hidden = true;
                        $("live-title").focus();
                    }
                    $("choose-other").onclick = chooseGroup;
                    $("enter-group").onclick = () => {
                        $("confirm-group").hidden = true;
                        $("live-title").textContent = "つないでいるよ";
                        openSocket();
                    };
                    for (let n = 1; n <= access.groupCount; n++) {
                        const choice = document.createElement("button");
                        choice.type = "button";
                        choice.className = "secondary";
                        choice.textContent = groupName(n);
                        choice.onclick = event => {
                            ignoreSecondPress(event);
                            group = n;
                            $("group-choices").hidden = true;
                            $("live-title").textContent = groupName(n) + "でいい？";
                            $("confirm-group").hidden = false;
                            $("live-title").focus();
                        };
                        $("group-choices").append(choice);
                    }
                    chooseGroup();
                    return;
                }
            }
            openSocket();
        } catch { failed("教室につながりません。"); }
    }

    async function openSocket() {
        if (!active) return;
        const auth = teacher ? { hostKey: credential } : { ticket: credential, group };
        try {
            if (!credential) auth.turnstileToken = await OmoiLive.joinToken();
            if (!active) return;
            const url = OmoiLive.origin().replace(/^http/, "ws") + "/api/rooms/" + code + "/ws";
            const ws = socket = new WebSocket(url);
            timer = setTimeout(() => ws.close(), 15000);
            ws.onopen = () => ws.send(JSON.stringify({ t: "kids-join", ...auth }));
            ws.onmessage = event => {
                if (socket !== ws || !active) return;
                const message = JSON.parse(event.data);
                if (message.t === "kids-ticket") {
                    credential = message.ticket;
                    sessionStorage.setItem(field(), credential);
                } else if (message.t === "error") {
                    pendingOpinion = null;
                    $("send-opinion").disabled = false;
                    if (message.code === "invalid-ticket") sessionStorage.removeItem(field());
                    if (state && !message.code) return end();
                    if (!state || ["invalid-host", "invalid-ticket"].includes(message.code)) failed(message.message);
                    else notice(message.message);
                } else if (message.t === "state") {
                    clearTimeout(timer);
                    attempt = 0;
                    if (message.state.phase === "ended") return end();
                    notice("");
                    render(message.state);
                }
            };
            ws.onclose = event => {
                if (socket !== ws || !active) return;
                clearTimeout(timer);
                if (event.code === 1008) return failed("教室に入れませんでした。");
                notice("つなぎなおしています…");
                timer = setTimeout(openSocket, Math.min(10000, 650 * 2 ** attempt++) + Math.random() * 300);
            };
        } catch { failed("教室につながりません。"); }
    }

    function send(data) {
        if (active && socket?.readyState === WebSocket.OPEN && state) {
            socket.send(JSON.stringify(data));
            return true;
        }
        notice("つなぎなおしています。少しまってね。");
        return false;
    }

    function move(delta) {
        if (!(teacher || state.representative) || state.spotlight) return;
        const to = state.position + delta;
        if (to === state.cards.length * steps.length && teacher) return $("stop").click();
        if (to < 0 || to >= state.cards.length * steps.length) return;
        send({ t: "kids-move", group: state.group || 0, from: state.position, to });
    }

    function leave() {
        if (teacher) send({ t: "end" });
        else end(true);
    }

    function end(leaving = false) {
        active = false;
        clearTimeout(timer);
        socket?.close();
        if (!leaving) sessionStorage.removeItem(field());
        for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
        clearWriting();
        $("groups").replaceChildren();
        $("spotlight-text").textContent = "";
        state = null;
        notice("");
        finishLesson();
    }

    function render(next) {
        const prev = state;
        state = next;
        const moved = prev && (state.group !== prev.group || state.number !== prev.number);
        const isNew = !prev || moved || state.position !== prev.position;
        if (!prev && state.edits?.length) {
            const selected = resolveCards(state.cards, state.edits);
            if (!selected) return failed("カードが見つかりません。");
            for (const card of selected) cards.set(card.number, card);
        }
        if (!state.cards.every(n => cards.has(n))) return failed("カードが見つかりません。");
        if (moved) {
            clearWriting();
            notice(groupName(state.group) + "に かわったよ。");
        }
        if (isNew || state.spotlight || state.representative !== prev?.representative) $("write").close();
        $("live-role").hidden = !state.group;
        if (state.group) {
            $("live-role").textContent = groupName(state.group) + "・" + state.number + "ばん" + (state.representative ? "（だいひょう）" : "");
            const card = cardAt(state.position);
            for (const kind of ["idea", "opinion"]) {
                if (drafts[kind].get(card)?.trim() === submitted(kind)) drafts[kind].delete(card);
            }
            if (state.revote && state.groupSize > 1 && !$("write").open && !state.spotlight) {
                notice("いけんがかわったよ。もういっかいえらんでね。");
            }
        }
        $("manage").hidden = !teacher;
        $("opinion").hidden = !state.group;
        $("opinion").textContent = state.groupSize > 1 ? "いけんと とうひょう" : state.opinion ? "はんの いけん" : "いけんを かく";
        if ($("write").open) renderBallot();
        if (isNew || !state.representative) pendingOpinion = null;
        if (pendingOpinion && state.opinion === pendingOpinion) {
            $("write").close();
            pendingOpinion = null;
            notice("おくったよ。");
        }
        $("send-opinion").disabled = !!pendingOpinion;
        display(state);
        if (teacher && $("progress").open) renderProgress(isNew);
        if (state.spotlight) showOpinion(state.spotlight);
        else {
            $("spotlight").close();
            $("spotlight-text").textContent = "";
        }
        if (autoShare) {
            autoShare = false;
            sessionStorage.removeItem(field() + "-invite");
            shareLesson();
        }
    }

    function showOpinion({ group, card, text }) {
        $("spotlight-title").textContent = groupName(group) + "の いけん";
        setKidsText($("spotlight-question"), cards.get(card).question);
        $("spotlight-text").textContent = text;
        if ($("spotlight").open) return;
        $("transfer-dialog").close();
        $("progress").close();
        $("share").close();
        $("hide-opinion").textContent = teacher ? "共有を終える" : "とじる";
        $("spotlight").showModal();
        $("spotlight-title").focus();
    }

    function stepOptions(select) {
        select.replaceChildren();
        state.cards.forEach((n, i) => {
            steps.forEach((label, j) => select.add(new Option((i + 1) + "枚目・" + label, i * steps.length + j)));
        });
    }

    function renderProgress(reset) {
        const card = cardAt(state.position);
        $("attendance").textContent = state.count + "台が参加中　" + cards.get(card).topic;
        $("progress-help").hidden = !state.groups.length;
        $("transfer").hidden = !state.groups.length;
        $("transfer").disabled = !state.groups.some(g => g.members.length);
        const cardNumber = (Math.floor(state.position / steps.length) + 1) + "枚目";
        if (reset) {
            stepOptions($("class-step"));
            $("class-step").value = state.position;
        }
        // 接続台数が変わっても、先生のフォーカスと開いている意見を保つ。
        state.groups.forEach((g, i) => {
            const n = i + 1;
            let row = $("groups").children[i];
            if (!row) {
                row = $("group-template").content.firstElementChild.cloneNode(true);
                row.querySelector("h3").textContent = n + "班";
                const position = row.querySelector(".group-step");
                stepOptions(position);
                position.onchange = () => send({ t: "kids-move", group: n,
                    from: state.groups[i].position, to: Number(position.value) });
                const representative = row.querySelector(".representative");
                representative.onchange = () => send({ t: "kids-representative", group: n, number: Number(representative.value) });
                $("groups").append(row);
            }
            const connected = g.members.filter(m => m.connected);
            row.querySelector("small").textContent = connected.length + "台";
            row.querySelector(".group-step").value = g.position;
            const rep = row.querySelector(".representative");
            rep.replaceChildren();
            if (!g.members.length) rep.add(new Option("未参加", ""));
            for (const m of g.members) {
                const option = new Option(m.number + "番" + (m.connected ? "" : "（不在）"), m.number);
                option.disabled = !m.connected;
                rep.add(option);
            }
            rep.disabled = !connected.length;
            rep.value = g.representative || "";
            const preview = row.querySelector("details");
            const body = row.querySelector("p");
            if (reset || body.textContent !== g.opinion) preview.open = false;
            preview.hidden = !g.opinion;
            preview.querySelector("summary span").textContent = cardNumber + "「" + cards.get(card).topic + "」の意見を見る";
            row.querySelector(".waiting").textContent = cardNumber + " 未提出";
            row.querySelector(".waiting").hidden = !!g.opinion;
            body.textContent = g.opinion;
            row.querySelector("button").onclick = () => send({ t: "kids-share", group: n, card, text: g.opinion });
        });
    }

    $("manage").onclick = () => {
        $("progress-status").textContent = "";
        renderProgress(true);
        $("progress").showModal();
    };
    $("align").onclick = () => {
        if (send({ t: "kids-move", group: 0, from: state.position, to: Number($("class-step").value) })) $("progress").close();
    };
    $("invite").onclick = () => { $("progress").close(); shareLesson(); };
    $("transfer").onclick = () => {
        const members = $("transfer-member");
        members.replaceChildren(new Option("端末を選択", ""));
        state.groups.forEach((g, i) => {
            for (const m of g.members) {
                const label = (i + 1) + "班・" + m.number + "番" + (m.connected ? "" : "（不在）");
                members.add(new Option(label, (i + 1) + ":" + m.number));
            }
        });
        $("transfer-group").replaceChildren(new Option("班を選択", ""));
        state.groups.forEach((_, i) => $("transfer-group").add(new Option((i + 1) + "班", i + 1)));
        $("transfer-dialog").showModal();
    };
    $("transfer-member").onchange = () => {
        const source = $("transfer-member").value.split(":")[0];
        const target = $("transfer-group");
        for (const option of target.options) option.disabled = option.value === source;
        if (target.value === source) target.value = "";
    };
    $("cancel-transfer").onclick = () => $("transfer-dialog").close();
    $("transfer-form").onsubmit = event => {
        event.preventDefault();
        const [group, number] = $("transfer-member").value.split(":").map(Number);
        const toGroup = Number($("transfer-group").value);
        if (send({ t: "kids-transfer", group, number, toGroup })) $("transfer-dialog").close();
    };
    $("hide-opinion").onclick = () => teacher ? send({ t: "kids-hide" }) : $("spotlight").close();
    $("spotlight").oncancel = event => {
        if (teacher) { event.preventDefault(); send({ t: "kids-hide" }); }
    };
    function renderBallot() {
        const shared = state.groupSize > 1;
        $("ballot").hidden = !shared;
        $("write-form").hidden = !state.representative && !state.opinion;
        $("opinion-text").readOnly = !state.representative;
        $("opinion-note").hidden = !state.representative;
        if (!state.representative) $("opinion-text").value = state.opinion;
        $("send-opinion").hidden = !state.representative;
        $("use-idea").hidden = true;
        setKidsText($("send-opinion"), state.opinion ? "先生に おくりなおす" : "先生に おくる");
        showDraft("opinion");
        const list = $("ideas");
        while (list.children.length > state.ideas.length) list.lastChild.remove();
        if (!shared) return;
        $("idea-warning").hidden = !ownIdea()?.count;
        $("revote-note").hidden = !state.revote;
        showDraft("idea");
        let count = 0;
        state.ideas.forEach((idea, i) => {
            let button = list.children[i];
            if (!button) {
                button = document.createElement("button");
                button.type = "button";
                button.className = "secondary";
                button.append(document.createElement("span"), document.createElement("strong"));
                list.append(button);
            }
            button.firstChild.textContent = idea.number + "ばん　" + idea.text;
            button.lastChild.textContent = idea.count + "ひょう";
            button.setAttribute("aria-pressed", String(state.vote === idea.number));
            button.onclick = () => send({ t: "kids-vote", group: state.group, card: cardAt(state.position),
                number: idea.number, text: idea.text });
            count += idea.count;
        });
        $("vote-help").hidden = !state.ideas.length;
        const most = Math.max(0, ...state.ideas.map(idea => idea.count));
        const top = state.ideas.filter(idea => most > 0 && idea.count === most);
        const result = count < state.groupSize ? "\nいま、みんながえらんでいるよ。"
            : "\n" + top.map(idea => idea.number + "ばん").join("と") + "が いちばん。";
        $("tally").textContent = state.ideas.length ? "とうひょう　" + count + " / " + state.groupSize + result : "";
        if (state.representative && top.length === 1) {
            const use = $("use-idea");
            use.textContent = top[0].number + "ばんの いけんを つかう";
            use.hidden = false;
            // 入力中のまとめを、投票の更新で上書きしない。
            use.disabled = !!$("opinion-text").value.trim();
            use.onclick = () => {
                $("opinion-text").value = top[0].text;
                edit("opinion");
                $("opinion-text").focus();
            };
        }
    }
    $("idea-text").oninput = () => edit("idea");
    $("opinion-text").oninput = () => edit("opinion");
    $("idea-form").onsubmit = event => {
        event.preventDefault();
        const text = $("idea-text").value.trim();
        if (text) send({ t: "kids-idea", group: state.group, card: cardAt(state.position), text });
    };
    $("opinion").onclick = () => {
        $("write-title").textContent = groupName(state.group) + "の いけん";
        const card = cardAt(state.position);
        setKidsText($("write-question"), cards.get(card).question);
        $("idea-text").value = drafts.idea.get(card) ?? submitted("idea");
        $("ideas").replaceChildren();
        $("opinion-text").value = drafts.opinion.get(card) ?? state.opinion;
        renderBallot();
        $("opinion-status").textContent = "";
        $("write").showModal();
    };
    $("cancel-write").onclick = () => $("write").close();
    $("write-form").onsubmit = event => {
        event.preventDefault();
        const text = $("opinion-text").value.trim();
        if (!state.representative || !text || pendingOpinion) return;
        if (send({ t: "kids-opinion", group: state.group, card: cardAt(state.position), text })) {
            pendingOpinion = text;
            $("send-opinion").disabled = true;
        }
    };
    $("retry").onclick = () => location.reload();
    window.addEventListener("pagehide", () => {
        active = false;
        clearWriting();
        clearTimeout(timer);
        socket?.close();
    });
    window.addEventListener("pageshow", event => {
        if (event.persisted && code) location.reload();
    });
    return { create, connect, move, leave, get active() { return active; }, get code() { return code; } };
}
