// 選択前後で問題集全体を取得せずに済むよう、場面を含めた短い紹介文を用意する。
// キーは元の質問ID。ピックアップには今月のセットにあるものだけを使う。
(() => {
    const examples = {
        2: {
            "bridge-012": "友達の言い間違い、その場で直す？",
            "bridge-019": "集合写真の投稿、全員の返事を待つ？",
            "bridge-064": "友情に順位をつけるのはあり？",
            "friendship-017": "冗談でも言われたくないことは？",
            "bridge-024": "返す日が未定でも友達にお金を貸す？",
            "bridge-001": "全員が集まれる日まで遊ぶのを待つ？",
            "bridge-033": "赤信号で渡る友達をまた止める？",
            "bridge-009": "「私の味方だよね？」と聞かれたら？",
            "bridge-018": "一人でいる新入部員に誰が声をかける？",
            "bridge-021": "嫌なあだ名で呼ぶ友達と距離を置く？",
            "bridge-023": "友達にもマイバッグを勧める？",
            "bridge-035": "準備中に友達の意見が変わったら？"
        },
        3: {
            "education-003": "休み時間もスマホを禁止していい？",
            "politics-001": "選挙の投票を義務にするのはあり？",
            "r6-09-04-l3": "SNSの年齢確認に身分証は必要？",
            "caregiving-001": "家事の分担に収入の差を考慮する？",
            "r6-06-01-l3": "車を使う人ほど負担が重いのは公平？",
            "r6-11-01-l3": "出張に同性の部下だけを選んでいい？",
            "r6-13-04-l3": "男性専用の相談窓口をつくるべき？",
            "r6-15-01-l3": "機会と結果、どちらの平等を優先する？",
            "r6-10-01-l3": "警告を無視したら詐欺の補償を減らす？",
            "r6-17-01-l3": "改姓にかかった費用を国が補償すべき？",
            "r6-20-04-l3": "課金したら番組内容に口を出していい？",
            "education-004": "毎日、制服を着る決まりは必要？"
        },
        4: {
            "caregiving-006": "家族の介護のために仕事を辞める？",
            "disaster-010": "停電で医療機器と暖房、どちらを優先？",
            "relationship-162": "親友の恋人の浮気を知ったら伝える？",
            "education-l4-001": "AIで文章を整えたら減点でもいい？",
            "r6-09-01-l4": "捜査のために全員の通信記録を残す？",
            "r6-20-04-l4": "推しに小さな会場での公演を求める？",
            "dna-testing-001": "出生時のDNA鑑定を義務にしていい？",
            "attraction-to-other-001": "恋人がいても惹かれる人と二人で会う？",
            "dating-app-001": "出会えなくてもアプリに課金する？",
            "repeated-infidelity-001": "浮気を繰り返した恋人と関係を続ける？",
            "oshi-katsu-001": "恋人が嫌がっても推しに好きと伝える？",
            "sexless-marriage-001": "夫婦の触れ合いが減り、どう伝える？"
        }
    };

    const byId = new Map(Object.values(examples).flatMap(Object.entries));
    const panel = document.getElementById("levelPreview");
    const wheel = panel.querySelector(".preview-wheel");
    const toggle = document.getElementById("previewToggle");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia("(min-width: 60rem)");
    let cards = [];
    let index = 0;
    let playing = !motion.matches;
    let timer;
    const entrance = { duration: 360, easing: "cubic-bezier(.22,1,.36,1)" };

    function schedule() {
        clearTimeout(timer);
        toggle.setAttribute("aria-label", playing ? "プレビューを一時停止" : "プレビューを再生");
        toggle.classList.toggle("playing", playing);
        if (playing && cards.length > 1 && !panel.hidden && !document.hidden) {
            timer = setTimeout(() => step(1), 3500);
        }
    }

    function render(direction) {
        const moving = direction && !motion.matches;
        const radius = wide.matches && cards.length >= 5 ? 2 : 1;
        const frame = n => ({
            transform: `translateY(${n * 100}%) scale(${n ? .89 : 1})`,
            opacity: Math.abs(n) > radius ? 0 : [1, .73, .65][Math.abs(n)]
        });
        const rows = [];
        // 上下の薄い行も同じ速度で送る。アニメーション中だけ外側にもう一行用意する。
        const first = moving && direction > 0 ? -radius - 1 : -radius;
        const last = moving && direction < 0 ? radius + 1 : radius;
        for (let offset = first; offset <= last; offset++) {
            if (cards.length < 2 && offset) continue;
            const row = document.createElement("span");
            const [id, text] = cards[(index + offset + cards.length) % cards.length];
            row.textContent = text;
            row.dataset.id = id;
            if (offset) row.setAttribute("aria-hidden", "true");
            Object.assign(row.style, frame(offset));
            if (moving) {
                const animation = row.animate([frame(offset + direction), frame(offset)], {
                    duration: 530, easing: "cubic-bezier(.22,.76,.28,1)"
                });
                if (Math.abs(offset) > radius) animation.onfinish = () => row.remove();
            }
            rows.push(row);
        }
        wheel.setAttribute("aria-live", playing ? "off" : "polite");
        wheel.replaceChildren(...rows);
        schedule();
    }

    function step(direction) {
        index = (index + direction + cards.length) % cards.length;
        render(direction);
    }

    function setPlaying(value) {
        playing = value;
        wheel.setAttribute("aria-live", playing ? "off" : "polite");
        schedule();
    }

    for (const button of panel.querySelectorAll("[data-step]")) {
        button.addEventListener("click", () => {
            setPlaying(false);
            step(Number(button.dataset.step));
        });
    }
    toggle.addEventListener("click", () => setPlaying(!playing));
    wide.addEventListener("change", () => {
        if (cards.length) render(0);
    });
    motion.addEventListener("change", () => setPlaying(!motion.matches));
    document.addEventListener("visibilitychange", schedule);
    window.OmoiLevelPreview = (level, ids) => {
        cards = level === "pickup"
            ? ids.filter(id => byId.has(id)).map(id => [id, byId.get(id)])
            : Object.entries(examples[level] || {});
        // 初回に欄が開くときだけ、周りの項目を元の位置から滑らかに移動する。
        const items = panel.hidden && !motion.matches
            ? [...panel.parentElement.querySelectorAll("header, .depth-option, .depth-live, #nextButton")]
            : [];
        const positions = items.map(item => item.getBoundingClientRect());
        panel.hidden = !cards.length;
        for (const button of panel.querySelectorAll("button")) button.hidden = cards.length < 2;
        if (panel.hidden) {
            clearTimeout(timer);
            return;
        }
        index = 0;
        render(0);
        if (!motion.matches) {
            items.forEach((item, i) => {
                const end = item.getBoundingClientRect();
                const x = positions[i].left - end.left;
                const y = positions[i].top - end.top;
                item.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], entrance);
            });
            panel.animate([{ transform: "translateY(36px)", opacity: 0 }, { transform: "none", opacity: 1 }],
                { ...entrance, delay: items.length ? 120 : 0, fill: "backwards" });
            wheel.animate([{ transform: "translateY(50%)" }, { transform: "translateY(0)" }],
                { duration: 620, easing: "cubic-bezier(.22,1,.36,1)" });
        }
    };
})();
