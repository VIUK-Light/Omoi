function csvCell(value) {
    const text = String(value ?? "");
    // 表計算ソフトが名前や回答を数式として実行しないようにする。
    const leadingText = text.normalize("NFKC").trimStart();
    const literal = /^[=+@-]/.test(leadingText) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${literal.replaceAll('"', '""')}"`;
}

function publicationStatus(answer, question) {
    const { visibility, publishedTo, group } = answer;
    if (publishedTo === "class") return "クラスに公開済み";
    if (publishedTo === "group") return `グループ ${group} に共有済み`;
    // 過去の問いはすべて締め切り済み。公開予定は受付中の問いだけに付ける。
    const pending = question?.revealed === false;
    if (visibility === "class") return pending ? "クラスに公開予定" : "クラスに公開済み";
    if (visibility === "group") return `グループ ${group} に共有${pending ? "予定" : "済み"}`;
    return "未公開";
}

export function downloadClassroomAnswers(answers, questions, roomCode) {
    const questionByIndex = new Map(questions.map(question => [question.qIndex, question]));
    const rows = [["問い番号", "問い", "名簿番号", "名前", "提出内容", "回答", "公開範囲", "退出状況", "公開状況"]];
    for (const answer of answers) {
        const { qIndex, name, rosterNumber, text, visibility, group, removed } = answer;
        const question = questionByIndex.get(qIndex);
        const audience = visibility === "class" ? "クラス全員" : visibility === "group" ? `グループ ${group}` : "教師のみ";
        rows.push([
            qIndex + 1, question?.question, rosterNumber, name,
            text ? "記述あり" : "空欄で提出", text, audience, removed ? "退出済み" : "",
            publicationStatus(answer, question)
        ]);
    }

    const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv, "\r\n"], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    const filePrefix = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/.test(roomCode) ? `omoi-${roomCode}` : "omoi-classroom";
    link.href = url;
    link.download = `${filePrefix}-answers.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
