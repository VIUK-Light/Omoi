import assert from "node:assert/strict";
import test from "node:test";
import { RoomDO } from "../omoi-live/src/room.js";

function socket(pid, events = []) {
    let attachment = pid ? { pid } : null;
    return {
        readyState: WebSocket.OPEN,
        messages: [],
        deserializeAttachment: () => attachment,
        serializeAttachment(value) {
            attachment = value;
        },
        send(message) {
            events.push("send");
            this.messages.push(JSON.parse(message));
        },
        close() {
            events.push("close");
            this.readyState = WebSocket.CLOSED;
        }
    };
}

function finalQuestion() {
    return {
        phase: "active",
        qIndex: 0,
        questions: [{ question: "テスト用の問い" }],
        participants: [
            { id: "A", name: "参加者A", offline: false },
            { id: "B", name: "参加者B", offline: false }
        ],
        answers: { 0: { A: "回答A", B: "回答B" } },
        revealed: { 0: true },
        nextOk: { 0: { A: true } }
    };
}

test("room state is sent only to joined, open connections", () => {
    const member = socket("A");
    const pending = socket(null);
    const missing = socket("unknown");
    const closing = socket("B");
    closing.readyState = WebSocket.CLOSING;
    const room = new RoomDO({ getWebSockets: () => [member, pending, missing, closing] }, {});
    room.room = finalQuestion();

    room.broadcast();

    assert.equal(member.messages.length, 1);
    assert.equal(member.messages[0].state.answers[0].text, "回答A");
    for (const other of [pending, missing, closing]) assert.deepEqual(other.messages, []);
});

test("rejoining preserves the registered nickname and answer", async () => {
    const connection = socket(null);
    const state = {
        getWebSockets: () => [connection],
        storage: {
            put: async () => {},
            setAlarm: async () => {}
        }
    };
    const room = new RoomDO(state, {});
    room.room = finalQuestion();
    const [participant] = room.room.participants;
    participant.token = "saved-participant-token";
    participant.offline = true;

    await room.webSocketMessage(connection, JSON.stringify({
        t: "hello",
        name: "別のニックネーム",
        prevId: participant.id,
        token: participant.token
    }));

    const [welcome] = connection.messages;
    assert.equal(welcome.t, "welcome");
    assert.equal(welcome.you.id, participant.id);
    assert.equal(welcome.you.name, "参加者A");
    assert.equal(welcome.state.participants[0].name, "参加者A");
    assert.equal(welcome.state.myAnswer, "回答A");
});

const grace = 20_000;
const inactivity = 3 * 60 * 60 * 1000;

function harness(sockets, initialRoom, events = []) {
    let savedRoom = structuredClone(initialRoom);
    let alarmAt;
    const state = {
        getWebSockets: () => sockets,
        storage: {
            get: async () => structuredClone(savedRoom),
            put: async (key, value) => { savedRoom = structuredClone(value); },
            setAlarm: async time => { alarmAt = time; },
            deleteAll: async () => {
                savedRoom = undefined;
                events.push("delete");
            }
        }
    };
    return { state, alarmAt: () => alarmAt, object: () => new RoomDO(state, { OMOI_LIVE_LOCAL_TEST_BYPASS: "1" }) };
}

const send = (room, ws, data) => room.webSocketMessage(ws, JSON.stringify(data));

test("a lobby starts only with two distinct connected ready participants", async () => {
    const a = socket("A");
    const b = socket("B");
    const sockets = [a];
    const initial = finalQuestion();
    initial.phase = "lobby";
    const { object } = harness(sockets, initial);
    const room = object();

    await send(room, a, { t: "ready" });
    assert.equal(a.messages.at(-1).state.phase, "lobby");
    assert.equal(a.messages.at(-1).state.participants.filter(p => p.connected).length, 1);

    const duplicate = socket("A");
    sockets.push(duplicate);
    await send(room, duplicate, { t: "ready" });
    assert.equal(a.messages.at(-1).state.phase, "lobby");

    sockets.push(b);
    b.readyState = WebSocket.CLOSING; // The close event has not been delivered yet.
    await send(room, a, { t: "ready" });
    assert.equal(a.messages.at(-1).state.phase, "lobby");

    b.readyState = WebSocket.OPEN;
    await send(room, a, { t: "ready" });
    assert.equal(a.messages.at(-1).state.phase, "lobby");
    await send(room, b, { t: "ready" });
    assert.equal(a.messages.at(-1).state.phase, "active");
});

test("unanswered participants can reconnect before the current answers are revealed", async t => {
    let now = 10_000;
    t.mock.method(Date, "now", () => now);
    const a = socket("A");
    const b = socket("B");
    const sockets = [a, b];
    const initial = finalQuestion();
    initial.lastActivity = now;
    initial.answers = { 0: { A: "回答A" } };
    initial.revealed = {};
    initial.participants[1].token = "b-resume-token";
    const { object, alarmAt } = harness(sockets, initial);
    const room = object();

    b.readyState = WebSocket.CLOSED;
    await room.webSocketClose(b);
    const waiting = a.messages.at(-1).state;
    assert.equal(waiting.phase, "active");
    assert.equal(waiting.revealed, false);
    assert.equal(waiting.answers, null);
    assert.equal(waiting.participants[1].connected, false);
    assert.equal(waiting.participants[1].reconnecting, true);
    assert.equal(alarmAt(), now + grace);

    now += grace - 1;
    const resumed = socket(null);
    sockets.push(resumed);
    await send(room, resumed, { t: "hello", prevId: "B", token: "b-resume-token" });
    const welcome = resumed.messages.find(m => m.t === "welcome");
    assert.equal(welcome.state.revealed, false);
    assert.equal(welcome.state.qIndex, 0);
    assert.equal(welcome.state.participants[1].reconnecting, undefined);
    assert.equal(alarmAt(), now + inactivity);

    await send(room, resumed, { t: "answer", text: "戻れた回答" });
    assert.equal(a.messages.at(-1).state.revealed, true);
    assert.equal(a.messages.at(-1).state.answers[1].text, "戻れた回答");
});

test("the persisted reconnection alarm reveals after real departure without extending room inactivity", async t => {
    let now = 10_000;
    t.mock.method(Date, "now", () => now);
    const a = socket("A");
    const b = socket("B");
    const sockets = [a, b];
    const initial = finalQuestion();
    initial.lastActivity = now;
    initial.answers = { 0: { A: "回答A" } };
    initial.revealed = {};
    const { object, alarmAt } = harness(sockets, initial);
    const previous = object();
    await previous.webSocketClose(b);
    b.readyState = WebSocket.CLOSED;
    const reconnectAt = now + grace;

    now = reconnectAt - 1;
    await object().alarm();
    assert.equal(a.messages.at(-1).state.revealed, false);
    assert.equal(alarmAt(), reconnectAt);

    now = reconnectAt;
    await object().alarm();
    assert.equal(a.messages.at(-1).state.revealed, true);
    assert.equal(a.messages.at(-1).state.answers[1].text, null);
    assert.equal(alarmAt(), initial.lastActivity + inactivity);

    now = initial.lastActivity + inactivity;
    await object().alarm();
    assert.equal(await object().ensureRoom(), null);
    assert.equal(a.readyState, WebSocket.CLOSED);
});

test("temporary disconnection holds the final advance; then deletion precedes the end notification", async t => {
    let now = 10_000;
    t.mock.method(Date, "now", () => now);
    const events = [];
    const remaining = socket("A", events);
    const leaving = socket("B");
    const initial = finalQuestion();
    initial.lastActivity = now;
    const { object } = harness([remaining, leaving], initial, events);
    const room = object();

    await room.webSocketClose(leaving);
    leaving.readyState = WebSocket.CLOSED;
    assert.equal(remaining.messages.at(-1).state.phase, "active");

    now += grace;
    events.length = 0;
    await object().alarm();
    assert.deepEqual(events, ["delete", "send", "close"]);
    assert.equal(remaining.messages.at(-1).state.phase, "ended");
    assert.equal(await object().ensureRoom(), null);
});

test("explicitly leaving lets the room progress immediately without ending for others", async () => {
    const a = socket("A");
    const b = socket("B");
    const initial = finalQuestion();
    initial.answers = { 0: { A: "回答A" } };
    initial.revealed = {};
    const { object } = harness([a, b], initial);
    const room = object();

    await send(room, b, { t: "leave" });
    assert.equal(b.messages.at(-1).t, "left");
    assert.equal(b.readyState, WebSocket.CLOSED);
    const progress = a.messages.at(-1).state;
    assert.equal(progress.phase, "active");
    assert.equal(progress.revealed, true);
    assert.equal(progress.participants[1].reconnecting, undefined);
});

test("classroom duplicate joins and teacher key recovery retain the original seats", async () => {
    const student = socket(null);
    const teacher = socket(null);
    const replacement = socket(null);
    const state = {
        getWebSockets: () => [student, teacher, replacement],
        storage: { get: async () => undefined, put: async () => {}, setAlarm: async () => {} }
    };
    const room = new RoomDO(state, { OMOI_LIVE_LOCAL_TEST_BYPASS: "1" });
    const hostKey = "test-teacher-key";
    const setup = await room.fetch(new Request("https://room/setup", {
        method: "POST",
        body: JSON.stringify({ mode: "classroom", hostKey, questions: [{ question: "テスト用の問い" }] })
    }));
    assert.ok(setup.ok);
    const send = (ws, data) => room.webSocketMessage(ws, JSON.stringify(data));

    await Promise.all([
        send(student, { t: "hello", name: "生徒" }),
        send(student, { t: "hello", name: "重複入室" })
    ]);
    await send(teacher, { t: "hello", hostKey, name: "先生" });
    await send(teacher, { t: "start" });

    const firstTeacher = teacher.messages.find(message => message.t === "welcome");
    await send(replacement, { t: "hello", hostKey });
    const recovered = replacement.messages.find(message => message.t === "welcome");
    assert.deepEqual(recovered.you, firstTeacher.you);
    assert.equal(recovered.state.phase, "active");
    assert.deepEqual(recovered.state.participants.map(person => person.role), ["student", "teacher"]);
    assert.equal(student.messages.filter(message => message.t === "welcome").length, 1);
    assert.equal(teacher.messages.at(-1).t, "superseded");
    assert.equal(teacher.deserializeAttachment(), null);

    await send(replacement, { t: "answer", qIndex: 0, visibilityEpoch: 0, text: "教師のテスト回答" });
    assert.equal(replacement.messages.at(-1).code, "student-only");
    await send(student, { t: "answer", qIndex: 0, visibilityEpoch: 0, text: "回答" });
    await send(replacement, { t: "spotlight", qIndex: 0, participantId: student.deserializeAttachment().pid });
    assert.equal(replacement.messages.at(-1).state.spotlightId, student.deserializeAttachment().pid);
    await send(student, { t: "answer", qIndex: 0, visibilityEpoch: 0, text: "" });
    assert.equal(replacement.messages.at(-1).state.spotlightId, null);
});
