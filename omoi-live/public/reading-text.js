// FNV-1a で静的ファイル名を短くする。読み込み側で元の本文との一致を確かめる。
export function readingAssetKey(question, scenario) {
    const text = JSON.stringify([question, scenario]);
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

const noLineStart = "、。，．！？!?ー〜」』】）〕｝〉》…‥・：；ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ";
const noLineEnd = "「『【（〔｛〈《";

export function renderReadingText(element, text, segments, wrapPhrases = false) {
    const hasReadings = Array.isArray(segments) && segments.length > 0 &&
        segments.map(segment => segment.ruby ?? segment.text).join("") === text;
    const breaks = wrapPhrases ? (window.OmoiJapaneseLineBreaks?.(text) ?? []).filter(offset =>
        !noLineStart.includes(text[offset]) && !noLineEnd.includes(text[offset - 1])) : [];
    if (!hasReadings && breaks.length === 0) {
        element.textContent = text;
        return;
    }

    const parts = hasReadings ? segments : [{ text }];
    const content = document.createDocumentFragment();
    let offset = 0;
    let breakIndex = 0;
    for (const part of parts) {
        const base = part.ruby ?? part.text;
        const end = offset + base.length;
        let start = 0;
        while (breakIndex < breaks.length && breaks[breakIndex] < end) {
            const boundary = breaks[breakIndex++] - offset;
            if (part.ruby && boundary !== 0) continue;
            if (boundary > start) content.append(base.slice(start, boundary));
            content.append(document.createElement("wbr"));
            start = boundary;
        }
        if (part.ruby) {
            const ruby = document.createElement("ruby");
            const reading = document.createElement("rt");
            reading.textContent = part.reading;
            ruby.append(base, reading);
            content.append(ruby);
        } else if (start < base.length) {
            content.append(base.slice(start));
        }
        offset = end;
    }
    element.replaceChildren(content);
}
