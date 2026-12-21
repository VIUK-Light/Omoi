import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../omoi-live/src/index.js';

const report = { questionId: 'support-001', level: 2, question: 'テストの問い', reason: 'typo', note: '補足' };
function send(data, service) {
    const req = new Request('http://127.0.0.1/api/report-question', {
        method: 'POST', body: JSON.stringify(data)
    });
    return worker.fetch(req, { OMOI_LIVE_LOCAL_TEST_BYPASS: '1', QUESTION_REPORTS: service });
}
test('reports privately forward only the question ID, level, reason and note', async t => {
    const issues = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected external request'); });
    const received = [];
    const service = { async submit(data) { received.push(data); return { ok: true }; } };
    for (const count of [5, 120]) {
        const ids = Array.from({ length: count }, (_, i) => 'other-selected-question-' + i);
        const sourceUrl = 'https://example.invalid/questions?session=private-progress&ids=' + ids.join(',') + '#draft';
        const response = await send({ ...report, sourceUrl, clientId: 'device', turnstileToken: 'token' }, service);
        assert.deepEqual(await response.json(), { ok: true });
        assert.deepEqual(received.at(-1), { questionId: 'support-001', level: 2, reason: 'typo', note: '補足' });
    }
    assert.equal(received.length, 2);
    assert.equal((await send({ ...report, note: 'x'.repeat(501) }, service)).status, 400);
    assert.equal((await send({ ...report, reason: 'bad' }, service)).status, 400);
    assert.equal(received.length, 2);
    for (const unavailable of [undefined, { submit() { throw Error('private'); } }, { submit() { return {}; } }]) {
        const response = await send(report, unavailable);
        assert.equal(response.status, 503);
        assert.deepEqual(await response.json(), { error: 'report unavailable' });
    }
    assert.equal(issues.mock.callCount(), 0);
});
