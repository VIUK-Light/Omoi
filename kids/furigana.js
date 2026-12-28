// Kids の本文で使う読み。本文はそのまま読み上げに渡し、画面にだけルビを付ける。
const kidsReadings = {
    "1人": "ひとり", "2人": "ふたり", "3人": "さんにん", "4人": "よにん", 一人: "ひとり",
    一: "ひと", 一回: "いっかい", 上: "あ", 下: "した", 中: "なか", 人: "ひと",
    人数: "にんずう", 今: "いま", 今日: "きょう", 何: "なに", 何人: "なんにん",
    何回: "なんかい", 作: "つく", 公園: "こうえん", 出: "で", 分: "わ", 切: "き",
    前: "まえ", 半分: "はんぶん", 友: "とも", 同: "おな", 図書室: "としょしつ",
    場: "ば", 声: "こえ", 売: "う", 夏: "なつ", 夜: "よる", 大: "おお", 女: "おんな",
    子: "こ", 学校: "がっこう", 家: "いえ", 少: "すこ", 川: "かわ", 帰: "かえ",
    広: "ひろ", 店: "みせ", 引: "ひ", 形: "かたち", 思: "おも", 手: "て", 多: "おお",
    方: "ほう", 日: "ひ", 日本語: "にほんご", 明: "あ", 時間: "じかん", 木: "き",
    本: "ほん", 来: "き", 来年: "らいねん", 止: "と", 歩: "ある", 毎回: "まいかい",
    毎日: "まいにち", 気: "き", 水: "みず", 王: "おう", 町: "まち", 男: "おとこ",
    番: "ばん", 知: "し", 秋: "あき", 紙: "かみ", 絵: "え", 絵本: "えほん", 考: "かんが",
    自分: "じぶん", 聞: "き", 花: "はな", 草: "くさ", 虫: "むし", 行: "い", 見: "み",
    言: "い", 話: "はな", 読: "よ", 買: "か", 赤: "あか", 走: "はし", 足: "た",
    車: "くるま", 近: "ちか", 道: "みち", 金: "かね", 雨: "あめ", 音: "おと",
    食: "た", 休: "やす", 先生: "せんせい", 教室: "きょうしつ", 数字: "すうじ",
    入: "い", 合: "あ", 合図: "あいず", 字: "じ", 意見: "いけん", 例: "れい"
};

const kidsReadingPattern = /[1-4]人|\p{Script=Han}+/gu;

function setKidsText(element, text) {
    // ルビの境目でボタン名や見出しが「話 し 合 う」と分かれないようにする。
    const control = element.closest("button, h1") || element.closest("label")?.control;
    control?.setAttribute("aria-label", text);
    element.replaceChildren();
    if (!element.hasAttribute("data-phrases")) {
        appendKidsText(element, text);
        return;
    }
    // 大きな文字でも文の切れ目で折り返せるよう、画面上だけ句ごとにまとめる。
    for (const [part] of text.matchAll(/.+?(?:[、。？」]|$)/gsu)) {
        const phrase = document.createElement("span");
        appendKidsText(phrase, part);
        element.append(phrase);
    }
}

function appendKidsText(element, text) {
    let offset = 0;
    for (const match of text.matchAll(kidsReadingPattern)) {
        const word = match[0];
        const reading = kidsReadings[word];
        if (!reading) continue;
        const ruby = document.createElement("ruby");
        const rt = document.createElement("rt");
        rt.setAttribute("aria-hidden", "true");
        rt.textContent = reading;
        ruby.append(word, rt);
        element.append(text.slice(offset, match.index), ruby);
        offset = match.index + word.length;
    }
    element.append(text.slice(offset));
}
