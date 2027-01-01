import assert from "node:assert/strict";
import test from "node:test";
import { RoomDO } from "../omoi-live/src/room.js";
import { kidsSettings } from "../omoi-live/src/kids-room.js";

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

test("Kids lessons accept only unique card numbers and class or 2–10 groups", () => {
    for (const cards of [[], ["00"], ["19"], [14], ["01", "01"], ["01", "02", "03", "04"]]) {
        assert.throws(() => kidsSettings({ cards, groupCount: 5 }));
    }
    for (const groupCount of [undefined, null, false, "5", -1, 1, 2.5, 11]) {
        assert.throws(() => kidsSettings({ cards: ["01"], groupCount }));
    }
    for (let groupCount = 2; groupCount <= 10; groupCount++) {
        assert.equal(kidsSettings({ cards: ["01"], groupCount }).groups.length, groupCount);
    }
    assert.deepEqual(kidsSettings({ cards: ["14"], groupCount: 0 }).groups, []);
});

test("Kids keeps ideas within a group and only shares the agreed text reviewed by the teacher", async () => {
    const teacher = socket(), a = socket(), b = socket(), other = socket(), waiting = socket();
    const sockets = [teacher, a, b, other, waiting];
    let deleted = false;
    const room = new RoomDO({
        getWebSockets: () => sockets,
        storage: { put: async () => {}, setAlarm: async () => {}, deleteAll: async () => { deleted = true; } }
    }, { OMOI_LIVE_LOCAL_TEST_BYPASS: "1" });
    room.room = {
        phase: "active", participants: [],
        kids: { ...kidsSettings({ cards: ["14", "01"], groupCount: 5 }), hostKey: "teacher-only", position: 0, spotlight: null }
    };
    const send = (ws, msg) => room.webSocketMessage(ws, JSON.stringify(msg));
    const last = ws => ws.messages.findLast(m => m.t === "state").state;
    const rejects = async (ws, msg, code = "forbidden") => {
        await send(ws, msg);
        assert.equal(ws.messages.at(-1).code, code);
    };
    await send(teacher, { t: "kids-join", hostKey: "teacher-only" });
    for (const ws of [a, b, other]) await send(ws, { t: "kids-join", group: ws === other ? 2 : 1 });
    assert.equal(last(teacher).groups.length, 5);
    assert.equal(last(a).representative, true);
    assert.equal(last(b).representative, false);
    assert.equal(last(other).groupSize, 1);
    const move = { t: "kids-move", from: 0, to: 1, group: 1 };
    await rejects(b, move);
    await rejects(a, { ...move, group: 0 });
    await rejects(a, { t: "end" });
    await send(a, move);
    assert.deepEqual([last(a).position, last(b).position, last(other).position], [1, 1, 0]);
    await rejects(a, move, "stale");

    const idea = { t: "kids-idea", group: 1, card: "14", text: "班内だけの案" };
    const vote = { ...idea, t: "kids-vote", number: 1 };
    await send(a, idea);
    await rejects(other, vote);
    await send(b, vote);
    await send(b, vote);
    assert.equal(last(a).ideas[0].count, 1);
    await send(a, { ...idea, text: "修正した案" });
    assert.equal(last(b).vote, null);
    assert.equal(last(b).revote, true);
    assert.equal(last(a).revote, false);
    await rejects(b, vote, "stale");
    await send(b, { ...vote, text: "修正した案" });
    assert.equal(last(b).revote, false);
    for (const ws of [teacher, other]) assert.doesNotMatch(JSON.stringify(ws.messages), /班内だけの案|修正した案/);

    const opinion = { t: "kids-opinion", group: 1, card: "14", text: "班のまとめ" };
    await rejects(b, opinion);
    await send(a, opinion);
    assert.equal(last(teacher).groups[0].opinion, opinion.text);
    assert.doesNotMatch(JSON.stringify(other.messages), /班のまとめ/);
    const share = { ...opinion, t: "kids-share" };
    await rejects(a, share);
    await rejects(teacher, { ...share, text: "別の文" }, "stale");
    await send(teacher, share);
    assert.deepEqual(last(other).spotlight, { group: 1, card: "14", text: opinion.text });
    await rejects(a, { ...opinion, text: "共有中の変更" });
    await send(teacher, { ...move, group: 0, to: 3 });
    assert.equal(last(other).spotlight, null);
    assert.equal(last(b).opinion, "");
    assert.deepEqual(last(b).ideas, []);
    await rejects(a, opinion, "stale");
    assert.deepEqual(waiting.messages, []);
    for (const ws of sockets) assert.doesNotMatch(JSON.stringify(ws.messages), /teacher-only/);
    await send(teacher, { t: "end" });
    assert.equal(deleted, true);
    assert.deepEqual(last(a), { phase: "ended" });
    assert.equal(room.room, null);
});

test("Only the teacher can correct a child's group, without reusing numbers or taking ideas and votes along", async () => {
    const [teacher, a, b, c, newcomer, rejoined] = Array.from({ length: 6 }, () => socket());
    const room = new RoomDO({
        getWebSockets: () => [teacher, a, b, c, newcomer, rejoined],
        storage: { put: async () => {}, setAlarm: async () => {} }
    }, { OMOI_LIVE_LOCAL_TEST_BYPASS: "1" });
    room.room = {
        phase: "active", participants: [],
        kids: { ...kidsSettings({ cards: ["14", "17"], groupCount: 5 }), hostKey: "teacher", position: 0, spotlight: null }
    };
    const send = (ws, msg) => room.webSocketMessage(ws, JSON.stringify(msg));
    const last = ws => ws.messages.findLast(m => m.t === "state").state;
    await send(teacher, { t: "kids-join", hostKey: "teacher" });
    for (const ws of [a, b, c]) await send(ws, { t: "kids-join", group: 1 });
    const ticket = a.messages.find(m => m.t === "kids-ticket").ticket;
    for (const [i, card] of ["14", "17"].entries()) {
        if (i) await send(teacher, { t: "kids-move", group: 0, from: 0, to: 3 });
        const idea = { t: "kids-idea", group: 1, card, text: "1番の案" };
        await send(a, idea);
        await send(b, { ...idea, text: "2番の案" });
        await send(a, { ...idea, t: "kids-vote", number: 2, text: "2番の案" });
        await send(b, { ...idea, t: "kids-vote", number: 1 });
        await send(a, { ...idea, t: "kids-opinion", text: "1班のまとめ" });
    }
    const transfer = { t: "kids-transfer", group: 1, number: 1, toGroup: 2 };
    await send(a, transfer);
    assert.equal(a.messages.at(-1).code, "forbidden");
    for (const toGroup of [0, 1, 6, "2"]) {
        await send(teacher, { ...transfer, toGroup });
        assert.equal(teacher.messages.at(-1).code, "forbidden");
    }
    await send(teacher, transfer);
    assert.equal(last(a).group, 2);
    assert.equal(last(a).representative, true);
    assert.equal(last(b).representative, true);
    for (const position of [3, 0]) {
        if (!position) await send(teacher, { t: "kids-move", group: 0, from: 3, to: 0 });
        assert.deepEqual(last(b).ideas, [{ number: 2, text: "2番の案", count: 0 }]);
        assert.equal(last(b).revote, true);
        assert.equal(last(b).opinion, "1班のまとめ");
        assert.equal(last(a).opinion, "");
        assert.deepEqual(last(a).ideas, []);
        assert.equal(last(a).vote, null);
    }
    await send(newcomer, { t: "kids-join", group: 1 });
    assert.equal(last(newcomer).number, 4);
    await send(teacher, transfer);
    assert.equal(teacher.messages.at(-1).code, "stale");
    await send(rejoined, { t: "kids-join", ticket });
    assert.equal(last(rejoined).group, 2);
    await send(teacher, { ...transfer, group: 2, toGroup: 1 });
    assert.equal(last(teacher).groups[1].representative, null);
    assert.equal(last(a).number, 5);
    assert.equal(last(a).representative, false);
    assert.equal(last(a).vote, null);
});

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

test("only a first saved reveal of an exact catalog question increments the anonymous total", async () => {
    const { default: level } = await import("../データ/質問/level2.json", { with: { type: "json" } });
    const original = level.find(card => card.id === "relationship-001");
    const expected = { productId: 1, code: original.id, skipped: false };
    const tasks = [], calls = [], sockets = [socket("A"), socket("B")];
    let saved = false;
    const state = {
        getWebSockets: () => sockets,
        storage: { put: async (key, data) => { saved = data.revealed[0]; }, setAlarm: async () => {} },
        waitUntil: promise => tasks.push(promise),
    };
    const env = { QUESTION_REPORTS: {
        async useQuestion(data) {
            calls.push({ saved, data });
            throw new Error("unavailable");
        }
    } };
    const room = new RoomDO(state, env);
    const start = (card = original) => {
        room.room = { ...finalQuestion(), revealed: {}, questions: [{ ...card, id: "untrusted" }] };
    };
    start();
    delete room.room.answers[0].B;
    await room.applyAndBroadcast();
    assert.equal(tasks.length, 0);
    room.room.answers[0].B = "private";
    await room.applyAndBroadcast();
    await room.applyAndBroadcast();
    await Promise.all(tasks);
    assert.deepEqual(calls, [{ saved: true, data: expected }]);
    assert.equal(sockets[1].messages.at(-1).state.revealed, true);
    start({ ...original, question: "local private question" });
    await room.applyAndBroadcast();
    start({ ...original, scenario: "personalized" });
    await room.applyAndBroadcast();
    start();
    room.room.classroom = {};
    room.countReveal(original);
    start();
    room.room.kids = {};
    room.countReveal(original);
    start();
    env.OMOI_LIVE_LOCAL_TEST_BYPASS = "1";
    await room.applyAndBroadcast();
    delete env.OMOI_LIVE_LOCAL_TEST_BYPASS;
    start();
    state.storage.put = async () => { throw new Error("not saved"); };
    await assert.rejects(room.applyAndBroadcast(), /not saved/);
    await Promise.all(tasks);
    assert.deepEqual(calls, [{ saved: true, data: expected }]);
});
