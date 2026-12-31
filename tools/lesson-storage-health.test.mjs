import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../omoi-live/src/index.js';
import { RELEASE_AT } from './omoi-release.mjs';

const url = 'https://live.example/api/health/lessons';
const assets = { fetch: async () => new Response('Not Found', { status: 404 }) };
const probe = (env, options, suffix = '') => worker.fetch(new Request(url + suffix, options), { ASSETS: assets, ...env });

async function expectStatus(response, status, body) {
    assert.equal(response.status, status);
    assert.match(response.headers.get('Content-Type'), /^application\/json\b/);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), body);
}

test('授業ストレージの監視は固定キーのHEADだけを使い、実データやメタデータを公開しない', async t => {
    t.mock.method(Date, 'now', () => RELEASE_AT);
    const calls = [];
    const bucket = {
        async head(key) {
            calls.push(key);
            return calls.length === 1 ? null : { key, customMetadata: { private: 'not for publication' } };
        }
    };
    for (const suffix of ['', '?key=lessons/v1/some-id']) {
        await expectStatus(await probe({ LESSONS: bucket }, undefined, suffix), 200, { ok: true, storage: true });
    }
    assert.deepEqual(calls, ['health/lesson-storage', 'health/lesson-storage']);
});

test('未設定または応答できないストレージは503とし、内部エラーを公開しない', async t => {
    t.mock.method(Date, 'now', () => RELEASE_AT);
    for (const env of [{}, { LESSONS: {} }, { LESSONS: { async head() { throw Error('private diagnostic'); } } }]) {
        await expectStatus(await probe(env), 503, { ok: false, storage: false });
    }
});

test('公開前、対象外メソッド、一般ヘルスチェックは授業ストレージを使わない', async t => {
    let calls = 0;
    const env = {
        LESSONS: { async head() { calls++; return null; } },
        TURNSTILE_SECRET: 'fake-for-test',
        RATE_LIMITER: { idFromName: () => 'health', get: () => ({ fetch: async () => new Response('ok') }) }
    };
    const clock = t.mock.method(Date, 'now', () => RELEASE_AT - 1);
    await expectStatus(await probe(env), 404, { error: 'not found' });
    clock.mock.mockImplementation(() => RELEASE_AT);
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE']) {
        const response = await probe(env, { method });
        assert.equal(response.status, 405);
        assert.equal(response.headers.get('Allow'), 'GET, OPTIONS');
    }
    assert.equal((await probe(env, { method: 'OPTIONS' })).status, 204);
    const live = await worker.fetch(new Request('https://live.example/api/health'), env);
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { ok: true, turnstileConfigured: true, testMode: false, rateLimiterOk: true });
    assert.equal(calls, 0);
});
