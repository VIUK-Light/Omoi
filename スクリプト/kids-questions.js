// 検索・印刷では授業と同じ固定番号を使い、通常版の出題用索引には混ぜない。
const kidsThemes = ["町のくらし", "しぜんとごみ", "みんなの声"];
const kidsQuestions = kidsDecks.flatMap((deck, index) => deck.map(card => {
    const theme = kidsThemes[index];
    const id = `kids-${card.number}`;
    const search = ["Omoi Kids", "キッズ", id, theme, card.topic, card.scene, card.question, card.more, card.example].join(" ");
    return {
        id,
        kids: card,
        labels: [theme],
        question: card.question,
        scenario: card.scene,
        kidsDetails: [["もっと考える", card.more], ["意見の例", card.example]],
        search,
        reading: search.replace(kidsReadingPattern, word => kidsReadings[word] ?? word)
            .replace(/[ァ-ヶ]/gu, kana => String.fromCharCode(kana.charCodeAt(0) - 96))
    };
}));
