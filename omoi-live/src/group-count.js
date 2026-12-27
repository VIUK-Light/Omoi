// 通常の授業と Kids で共通。0 は一斉進行を表す。
export function validGroupCount(count) {
    return count === 0 || (Number.isInteger(count) && count >= 2 && count <= 10);
}
