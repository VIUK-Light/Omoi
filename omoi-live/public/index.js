(function () {
    "use strict";
    const input = document.getElementById("joinCode");
    const form = document.getElementById("roomCodeForm");
    const error = document.getElementById("joinError");

    const VALID = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const code = (input.value || "").trim().toUpperCase();
        error.hidden = true;
        if (!VALID.test(code)) {
            error.textContent = "コードは6文字の英数字です（0・O・1・I は使いません）。";
            error.hidden = false;
            input.setAttribute("aria-invalid", "true");
            input.focus();
            return;
        }
        window.location.href = "/r/" + code;
    });
    input.addEventListener("input", function () {
        input.value = input.value.toUpperCase();
        input.removeAttribute("aria-invalid");
        error.hidden = true;
    });
})();
