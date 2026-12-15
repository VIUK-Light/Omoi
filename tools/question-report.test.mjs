import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../omoi-live/src/index.js';

test('public reports only link to the reported card, even for long legacy deck URLs', async t => {
    const issues = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(new URL(url).hostname, 'api.github.com');
        issues.push(JSON.parse(init.body).body);
        return Response.json({ number: 1, html_url: 'https://example.invalid/issues/1' });
    });
    const env = { OMOI_LIVE_LOCAL_TEST_BYPASS: '1', GITHUB_TOKEN: 'test-only' };
    for (const count of [5, 120]) {
        const ids = Array.from({ length: count }, (_, i) => 'other-selected-question-' + i);
        const sourceUrl = 'https://example.invalid/questions?session=private-progress&ids=' + ids.join(',') + '#draft';
        const req = new Request('http://127.0.0.1/api/report-question', {
            method: 'POST',
            body: JSON.stringify({ questionId: 'support-001', level: 2, question: 'テストの問い', reason: 'typo', sourceUrl })
        });
        const response = await worker.fetch(req, env);
        assert.equal(response.status, 200);
        const body = issues.at(-1);
        assert.doesNotMatch(body, /other-selected-question|private-progress|draft|example\.invalid/);
        const url = new URL(body.match(/報告元: (\S+)/)[1]);
        assert.equal(decodeURI(url.href), 'https://omoi.viuk-light.org/画面/対話/question.html?level=2&id=support-001');
    }
    assert.equal(issues.length, 2);
});
