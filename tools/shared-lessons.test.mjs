import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../omoi-live/src/index.js';

function setup() {
    const objects = new Map();
    const bucket = {
        async get(key) {
            const item = objects.get(key);
            return item && { etag: item.etag, size: item.data.length, json: async () => JSON.parse(item.data) };
        },
        async put(key, data, { onlyIf }) {
            const old = objects.get(key);
            if (onlyIf instanceof Headers) {
                assert.equal(onlyIf.get('If-None-Match'), '*');
                if (old) return null;
            } else if (onlyIf.etagMatches !== old?.etag) return null;
            const item = { etag: crypto.randomUUID(), data };
            objects.set(key, item);
            return item;
        },
        async delete(key) { objects.delete(key); }
    };
    const env = { LESSONS: bucket, OMOI_LIVE_LOCAL_TEST_BYPASS: '1' };
    async function send(method, id = '', data, secret) {
        const body = JSON.stringify(data);
        const headers = {};
        if (body) headers['Content-Length'] = String(Buffer.byteLength(body));
        if (secret) headers.Authorization = 'Bearer ' + secret;
        return worker.fetch(new Request('https://example.org/api/lessons' + (id ? '/' + id : ''), {
            method, headers, body
        }), env);
    }
    return { env, send, objects };
}

const deck = { name: '道徳', ids: ['support-003', 'support-001'], heavy: true };

test('R2には授業の内容と管理キーのハッシュだけを保持し、閲覧用リンクに管理権限を含めない', async () => {
    const { send, objects } = setup();
    const created = await send('POST', '', {
        ...deck, password: 'private-password', clientId: 'private-client', turnstileToken: 'private-token',
        answers: ['private-answer'], student: 'private-name'
    });
    assert.equal(created.status, 201);
    const { id, ownerKey, ...fields } = await created.json();
    assert.match(id, /^[\w-]{22}$/);
    assert.match(ownerKey, /^[\w-]{43}$/);
    const stored = objects.get('lessons/v1/' + id).data;
    assert.ok(!stored.includes(ownerKey) && !stored.includes('private-'));
    const view = await send('GET', id);
    assert.equal(view.headers.get('Cache-Control'), 'no-store');
    const lesson = await view.json();
    assert.deepEqual(lesson, { id, ...fields });
    assert.ok(!('ownerHash' in lesson));
    assert.deepEqual(lesson.ids, deck.ids);
    assert.equal(lesson.expiresAt - lesson.updatedAt, 365 * 86400000);
    for (const method of ['PUT', 'DELETE']) {
        for (const key of [undefined, 'x'.repeat(43)]) {
            assert.equal((await send(method, id, lesson, key)).status, 403);
        }
    }
    const changed = { ...lesson, ids: [...deck.ids].reverse(), heavy: false };
    const update = await send('PUT', id, changed, ownerKey);
    assert.equal(update.status, 200);
    const next = await update.json();
    assert.equal(next.id, id);
    assert.deepEqual(next.ids, changed.ids);
    assert.equal(next.heavy, false);
    assert.notEqual(next.revision, lesson.revision);
    assert.equal((await send('DELETE', id, lesson, ownerKey)).status, 409);
    assert.equal((await send('PUT', id, lesson, ownerKey)).status, 409);
    assert.equal((await send('DELETE', id, next, ownerKey)).status, 200);
    assert.equal(objects.size, 0);
    assert.equal((await send('GET', id)).status, 404);
});

test('期限切れ、書き込み競合、R2障害では更新を拒否する', async () => {
    const { send, objects, env } = setup();
    const { id, ownerKey, revision } = await (await send('POST', '', deck)).json();
    env.LESSONS.put = async () => null;
    for (const method of ['PUT', 'DELETE']) {
        assert.equal((await send(method, id, { ...deck, revision }, ownerKey)).status, 409);
    }
    const obj = objects.get('lessons/v1/' + id);
    obj.data = JSON.stringify({ ...JSON.parse(obj.data), expiresAt: Date.now() - 1 });
    assert.equal((await send('GET', id)).status, 404);
    assert.equal((await send('PUT', id, { ...deck, revision }, ownerKey)).status, 404);
    env.LESSONS.get = async () => { throw Error('hidden'); };
    assert.equal((await send('GET', id)).status, 503);
    delete env.LESSONS;
    assert.equal((await send('POST', '', deck)).status, 503);
});

test('不正なセット、未認証の書き込みと過剰なアクセスを制限する', async () => {
    const { send, env, objects } = setup();
    for (const changes of [{ name: ' ' }, { name: 'a'.repeat(61) }, { heavy: 'yes' },
        { ids: [] }, { ids: ['a','a'] }, { ids: ['?'] }, { ids: [null] },
        { ids: Array.from({length:2049}, (_, i) => 'q' + i) }]) {
        assert.equal((await send('POST', '', { ...deck, ...changes })).status, 400);
    }
    assert.equal((await send('POST', '', { ...deck, other: 'x'.repeat(200000) })).status, 413);
    assert.equal((await send('GET', 'invalid')).status, 404);
    assert.equal((await send('GET')).status, 405);
    delete env.OMOI_LIVE_LOCAL_TEST_BYPASS;
    assert.equal((await send('POST', '', deck)).status, 503);
    env.RATE_LIMITER = { idFromName: () => 0, get: () => ({ fetch: async () => new Response('ok') }) };
    assert.equal((await send('POST', '', deck)).status, 403);
    env.RATE_LIMITER.get = () => ({ fetch: async () => Response.json({ retryAfterMs: 10000 }, { status: 429 }) });
    const blocked = await send('POST', '', deck);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('Retry-After'), '10');
    assert.equal(objects.size, 0);
});
