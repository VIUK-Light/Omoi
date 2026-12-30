// 「自分で選ぶ」と生徒用設定で、タブ移動と一覧のスクロールをそろえる。
function setupSelectionTabs(onChange) {
    const tabs = [...document.querySelectorAll(".custom-select-tabs [role=tab]")];
    const panels = tabs.map(tab => document.getElementById(tab.getAttribute("aria-controls")));

    function selectTab(tab) {
        tabs.forEach((item, index) => {
            const selected = item === tab;
            item.setAttribute("aria-selected", String(selected));
            item.tabIndex = selected ? 0 : -1;
            panels[index].hidden = !selected;
        });
        panels[0].closest(".picker-scroll").scrollTop = 0;
        onChange(tab.id === "tabQuestions");
    }

    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => selectTab(tab));
        tab.addEventListener("keydown", event => {
            const last = tabs.length - 1;
            const next = (index + 1) % tabs.length;
            const previous = (index + last) % tabs.length;
            const target = {
                Home: 0, End: last, ArrowLeft: previous, ArrowUp: previous,
                ArrowRight: next, ArrowDown: next
            }[event.key];
            if (target === undefined) return;
            event.preventDefault();
            selectTab(tabs[target]);
            tabs[target].focus();
        });
    });
    return selectTab;
}
