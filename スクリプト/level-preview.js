// 選択前後で問題集全体を取得せずに済むよう、場面を含めた短い紹介文を用意する。
// キーは元の質問ID。ピックアップには今月のセットにあるものだけを使う。
(() => {
    const examples = {
        2: {
            "bridge-012": {
                scene: "友達がみんなの前で漫画を紹介中、主人公の名前を間違えた。",
                question: "その場で直す？ あとで伝える？"
            },
            "bridge-019": {
                scene: "集合写真をSNSに載せたい。写っている一人だけ、まだ返事がない。",
                question: "全員の返事がそろうまで待つ？"
            },
            "bridge-064": {
                scene: "親友から「一番の友達は誰？」と聞かれた。",
                question: "友情に順位をつけるのはあり？"
            },
            "bridge-032": {
                scene: "友達がいつもより元気がない。何があったかは聞いていない。",
                question: "理由を聞かずにそばにいるのは助けになる？"
            },
            "bridge-024": {
                scene: "友達に交通費を三千円貸してと頼まれた。いつ返せるかは分からない。",
                question: "あなたなら貸す？"
            },
            "bridge-001": {
                scene: "楽しみにしていた催しは今月まで。仲のいい四人がそろうのは来月だ。",
                question: "三人で行く？ 別の予定を立てる？"
            },
            "bridge-033": {
                scene: "友達が赤信号で渡ろうとしている。前に止めたときは嫌がられた。",
                question: "それでも、もう一度呼び止める？"
            },
            "bridge-009": {
                scene: "けんかした二人から別々に相談された。一人が「私の味方だよね？」と聞く。",
                question: "あなたなら、どう答える？"
            },
            "bridge-018": {
                scene: "部活の休憩中、みんなで話していると、新入部員が一人で座っていた。",
                question: "最初に声をかけるのは誰の役目？"
            },
            "bridge-021": {
                scene: "嫌だと伝えたあだ名で、友達が今もみんなの前で呼んでくる。",
                question: "また遊びに誘われたらどうする？"
            },
            "bridge-023": {
                scene: "ごみを減らしたいあなたに、友達が「マイバッグは荷物になる」と言った。",
                question: "次は持ってきてと頼む？"
            },
            "bridge-035": {
                scene: "合唱を提案した友達が、準備が始まってから「劇にしない？」と言い出した。",
                question: "意見が変わったことをどう思う？"
            }
        },
        3: {
            "education-003": {
                scene: "授業中にスマホを見る生徒がいる。昼休みには迎えの時間を家族に伝えたい生徒もいる。",
                question: "休み時間もスマホを禁止していい？"
            },
            "politics-001": {
                scene: "町の投票率は半分だった。次の選挙では、候補者の名前を書かない白票も認める。",
                question: "投票を義務にすることに賛成？"
            },
            "r6-09-04-l3": {
                scene: "未成年を有害な投稿から守るため、匿名のSNSが全員に身分証を求める。",
                question: "大人も本名を運営に伝えるべき？"
            },
            "caregiving-001": {
                scene: "共働きで勤務時間は同じ。生活費を多く払う側が、送迎を減らしたいと言う。",
                question: "家事の分担に収入の差を考慮する？"
            },
            "r6-06-01-l3": {
                scene: "温暖化対策でガソリンにかかる負担を増やす案が出た。バスのない地区もある。",
                question: "車を使う人ほど負担が重いのは公平？"
            },
            "r6-11-01-l3": {
                scene: "上司はハラスメントを心配し、二人での出張には同性の部下しか選ばない。",
                question: "商談の機会に差が出てもいい？"
            },
            "r6-13-04-l3": {
                scene: "市の窓口に孤独の相談をする男性が少ない。窓口が使いづらいのかは不明だ。",
                question: "男性専用の相談窓口をつくるべき？"
            },
            "r6-15-01-l3": {
                scene: "管理職への応募条件を男女で同じにした。数年たっても収入に差がある。",
                question: "機会と結果、どちらの平等を優先する？"
            },
            "r6-10-01-l3": {
                scene: "銀行が二度警告したあとも送金し、詐欺に遭った人が補償を求めている。",
                question: "警告を無視したら補償を減らす？"
            },
            "r6-17-01-l3": {
                scene: "夫婦別姓を選べるようになった。以前は名義変更に費用を払った人もいる。",
                question: "過去の改姓費用を国が補償すべき？"
            },
            "r6-20-04-l3": {
                scene: "ずっと課金して応援してきた番組が、好きだった企画をやめてしまった。",
                question: "課金を理由に元に戻すよう求める？"
            },
            "education-004": {
                scene: "制服なら毎朝の服に迷わない。一方で、購入費が負担になる家庭もある。",
                question: "毎日、制服を着る決まりは必要？"
            }
        },
        4: {
            "caregiving-006": {
                scene: "親の通院に付き添うために仕事を休む日が増えた。食事の手助けも必要だ。",
                question: "仕事を辞める？ 介護の分担を変える？"
            },
            "disaster-010": {
                scene: "避難所が停電した。残る燃料は数人の医療機器か、数百人の暖房にしか使えない。",
                question: "今夜、どちらに電気を回す？"
            },
            "relationship-162": {
                scene: "親友の恋人が別の人とも付き合っている。知っているのは自分だけだ。",
                question: "二人の関係が壊れても親友に伝える？"
            },
            "education-l4-001": {
                scene: "自分で書いたレポートをAIで校正した。提出前に利用の決まりはなかった。",
                question: "AIの使用を理由に減点されてもいい？"
            },
            "r6-09-01-l4": {
                scene: "捜査機関がSNSの通信記録を二年残すよう求めた。漏れれば交友関係が分かる。",
                question: "運営者なら全員分の記録を残す？"
            },
            "r6-20-04-l4": {
                scene: "推しが大きな会場での公演に集中する。長年通った小さな会場で会えなくなる。",
                question: "支えてきたことを理由に継続を求める？"
            },
            "dna-testing-001": {
                scene: "出生時の親子鑑定を全家庭に義務づける案に、パートナーは「家族で選びたい」と言う。",
                question: "あなたは義務化に賛成する？"
            },
            "attraction-to-other-001": {
                scene: "恋人との関係に物足りなさを感じている。惹かれている別の人に誘われた。",
                question: "二人きりで会う？ どう返事をする？"
            },
            "dating-app-001": {
                scene: "月三千円払って出会いのアプリを使った。今月マッチしたのは一人だった。",
                question: "今夜、自動更新を止める？"
            },
            "repeated-infidelity-001": {
                scene: "前に「もうしない」と約束した恋人から、また浮気したと打ち明けられた。",
                question: "関係を続けるか、何で決める？"
            },
            "oshi-katsu-001": {
                scene: "推しに「好き」と直接メッセージを送っている。恋人から「つらい」と言われた。",
                question: "これからも同じ言葉を送る？"
            },
            "sexless-marriage-001": {
                scene: "夫婦の触れ合いが減り、寂しさを感じている。相手は今、触れてほしくないと言う。",
                question: "相手の意思を尊重しつつ、どう伝える？"
            }
        }
    };

    const byId = new Map(Object.values(examples).flatMap(Object.entries));
    const panel = document.getElementById("levelPreview");
    const wheel = panel.querySelector(".preview-wheel");
    const position = document.getElementById("previewPosition");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cards = [];
    let index = 0;
    let timer;
    const entrance = { duration: 360, easing: "cubic-bezier(.22,1,.36,1)" };

    function schedule() {
        clearTimeout(timer);
        const auto = !motion.matches && document.activeElement !== panel && !document.hidden;
        wheel.setAttribute("aria-live", auto ? "off" : "polite");
        if (auto && cards.length > 1) timer = setTimeout(() => step(1), 7000);
    }

    function show(indexToShow, direction) {
        const previous = wheel.children[index];
        const current = wheel.children[indexToShow];
        index = indexToShow;
        position.textContent = (index + 1) + " / " + cards.length;
        previous.setAttribute("aria-hidden", "true");
        current.removeAttribute("aria-hidden");
        if (direction && !motion.matches) {
            const slide = { duration: 500, easing: "cubic-bezier(.22,.76,.28,1)" };
            previous.animate([
                { transform: "none", visibility: "visible", opacity: 1 },
                { transform: `translateY(${-100 * direction}%)`, visibility: "visible", opacity: 0 }
            ], slide);
            current.animate([
                { transform: `translateY(${100 * direction}%)`, opacity: 0 },
                { transform: "none", opacity: 1 }
            ], slide);
        }
        schedule();
    }

    function step(direction) {
        if (cards.length < 2) return;
        for (const animation of wheel.getAnimations({ subtree: true })) animation.cancel();
        show((index + direction + cards.length) % cards.length, direction);
    }

    // 読んでいる間はフォーカスを置くだけで止まる。離れると自動送りに戻る。
    panel.addEventListener("focus", schedule);
    panel.addEventListener("blur", schedule);
    panel.addEventListener("click", () => {
        panel.focus({ preventScroll: true });
        step(1);
    });
    panel.addEventListener("keydown", event => {
        const back = ["ArrowUp", "ArrowLeft"].includes(event.key);
        if (!back && !["ArrowDown", "ArrowRight", "Enter", " "].includes(event.key)) return;
        event.preventDefault();
        step(back ? -1 : 1);
    });
    motion.addEventListener("change", schedule);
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
        if (panel.hidden) {
            clearTimeout(timer);
            return;
        }
        index = 0;
        // 全例を同じグリッドに重ね、文章量が変わっても「次へ」の位置を保つ。
        wheel.replaceChildren(...cards.map(([id, example]) => {
            const card = document.createElement("div");
            card.dataset.id = id;
            card.setAttribute("aria-hidden", "true");
            const scene = document.createElement("p");
            scene.textContent = example.scene;
            const question = document.createElement("strong");
            question.textContent = example.question;
            card.append(scene, question);
            return card;
        }));
        show(0, 0);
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
