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

test("a disconnect that finishes the final question deletes the room before notifying participants", async () => {
    const events = [];
    const remaining = socket("A", events);
    const leaving = socket("B");
    let savedRoom = finalQuestion();
    const state = {
        getWebSockets: () => [remaining, leaving],
        storage: {
            get: async () => savedRoom,
            deleteAll: async () => {
                savedRoom = undefined;
                events.push("delete");
            }
        }
    };
    const room = new RoomDO(state, {});

    await room.webSocketClose(leaving);

    assert.deepEqual(events, ["delete", "send", "close"]);
    assert.equal(remaining.messages[0].state.phase, "ended");
    assert.equal(await new RoomDO(state, {}).ensureRoom(), null);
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
