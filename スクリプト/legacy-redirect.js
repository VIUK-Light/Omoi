(function () {
    const target = document.getElementById("legacy-target");
    const retiredLevel = document.getElementById("retired-level");

    if (retiredLevel) {
        const levels = new URLSearchParams(window.location.search).getAll("level");
        if (levels.length === 1 && levels[0] === "1") {
            document.title = "旧 Level 1 のご案内｜Omoi";
            document.getElementById("legacy-moved").hidden = true;
            retiredLevel.hidden = false;
            return;
        }
    }

    const destination = new URL(target.href);
    destination.search = window.location.search;
    destination.hash = window.location.hash;
    window.location.replace(destination.href);
})();
