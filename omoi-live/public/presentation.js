import { renderReadingText } from "./reading-text.js";

const get = id => document.getElementById(id);
const status = get("presentationStatus");
const question = get("presentationQuestion");
const answerStatus = get("presentationAnswerStatus");
const answers = get("presentationAnswers");
const answerList = get("presentationAnswerList");
const spotlight = get("presentationSpotlight");
const code = /^\/present\/([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6})$/.exec(location.pathname)?.[1];
const key = new URLSearchParams(location.hash.slice(1)).get("k");
let stopped = false;
let retries = 0;
let lastState;
let shownQuestion;
let shownSpotlight;

function renderStatus(message) {
    lastState = null;
    shownQuestion = null;
    shownSpotlight = null;
    question.hidden = true;
    answers.hidden = true;
    spotlight.hidden = true;
    answerStatus.hidden = true;
    get("presentationQuestionText").textContent = "";
    get("presentationScenarioText").textContent = "";
    get("presentationSpotlightName").textContent = "";
    get("presentationSpotlightText").textContent = "";
    answerList.replaceChildren();
    status.textContent = message;
    status.hidden = false;
}

function render(state) {
    if (state.phase === "ended") {
        stopped = true;
        renderStatus("授業を終えました");
        return;
    }
    if (state.phase !== "active") {
        renderStatus("授業の開始を待っています");
        return;
    }
    const serialized = JSON.stringify(state);
    if (serialized === lastState) return;
    lastState = serialized;
    status.hidden = true;
    question.hidden = false;
    get("presentationProgress").textContent = `問い ${state.qIndex + 1} / ${state.total}`;
    renderReadingText(get("presentationQuestionText"), state.question, null, true);
    get("presentationScenario").hidden = !state.scenario;
    renderReadingText(get("presentationScenarioText"), state.scenario ?? "", null, true);

    spotlight.hidden = !state.spotlight;
    get("presentationSpotlightName").textContent = state.spotlight?.name ?? "";
    get("presentationSpotlightText").textContent = state.spotlight?.text ?? "";
    answers.hidden = Boolean(state.spotlight) || !state.answers.length;
    answerStatus.hidden = !answers.hidden || !spotlight.hidden;
    answerStatus.textContent = state.revealed ? "回答の受付を終了しました" : "回答を受け付けています";
    answerList.replaceChildren(...state.answers.map(({ name, text }) => {
        const item = document.createElement("li");
        const author = document.createElement("p");
        const response = document.createElement("p");
        author.className = "who";
        author.textContent = name;
        response.className = "text";
        response.textContent = text || "（書かずに済ませました）";
        item.append(author, response);
        return item;
    }));

    const nextSpotlight = state.spotlight ? JSON.stringify(state.spotlight) : null;
    if (nextSpotlight && nextSpotlight !== shownSpotlight) spotlight.scrollIntoView({ block: "nearest" });
    else if (shownQuestion !== state.qIndex || shownSpotlight !== nextSpotlight) window.scrollTo(0, 0);
    shownSpotlight = nextSpotlight;
    shownQuestion = state.qIndex;
}

function connect() {
    const url = new URL(`/api/rooms/${code}/ws`, location.origin);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ t: "present", key })));
    socket.addEventListener("message", event => {
        const message = JSON.parse(event.data);
        if (message.t === "state") {
            retries = 0;
            render(message.state);
        } else if (message.t === "error") {
            stopped = true;
            renderStatus(message.message);
            socket.close();
        }
    });
    socket.addEventListener("close", event => {
        if (stopped) return;
        if (event.code === 1000 && event.reason === "room ended") {
            render({ phase: "ended" });
            return;
        }
        renderStatus("投影画面に再接続しています…");
        setTimeout(connect, Math.min(++retries * 1000, 5000));
    });
}

const fullscreen = get("presentationFullscreen");
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", async () => {
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
    } catch (error) {
        fullscreen.hidden = true;
    }
});
document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement ? "全画面を終了" : "全画面";
});

if (code && key) connect();
else renderStatus("先生の画面から投影用リンクを開いてください。");
