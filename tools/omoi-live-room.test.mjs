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
