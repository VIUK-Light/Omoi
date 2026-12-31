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
    for (const key of [undefined, 'x'.repeat(43), ownerKey]) {
        assert.equal((await send('PUT', id, lesson, key)).status, 405);
        if (key !== ownerKey) assert.equal((await send('DELETE', id, lesson, key)).status, 403);
    }
    const changed = { ...lesson, ids: [...deck.ids].reverse(), heavy: false };
    const next = await (await send('POST', '', changed, ownerKey)).json();
    assert.notEqual(next.id, id);
    assert.deepEqual(next.ids, changed.ids);
    assert.notEqual(next.ownerKey, ownerKey);
    assert.deepEqual(await (await send('GET', id)).json(), lesson);
    assert.equal((await send('DELETE', id, next, ownerKey)).status, 409);
    assert.equal((await send('DELETE', id, lesson, next.ownerKey)).status, 403);
    assert.equal((await send('DELETE', id, lesson, ownerKey)).status, 200);
    assert.equal((await send('DELETE', next.id, next, next.ownerKey)).status, 200);
    assert.equal(objects.size, 0);
    assert.equal((await send('GET', id)).status, 404);
});

test('期限切れ、書き込み競合、R2障害では更新を拒否する', async () => {
    const { send, objects, env } = setup();
    const { id, ownerKey, revision } = await (await send('POST', '', deck)).json();
    env.LESSONS.put = async () => null;
    assert.equal((await send('POST', '', deck)).status, 409);
    assert.equal((await send('DELETE', id, { revision }, ownerKey)).status, 409);
    const obj = objects.get('lessons/v1/' + id);
    obj.data = JSON.stringify({ ...JSON.parse(obj.data), expiresAt: Date.now() - 1 });
    assert.equal((await send('GET', id)).status, 404);
    assert.equal((await send('DELETE', id, { revision }, ownerKey)).status, 404);
    env.LESSONS.get = async () => { throw Error('hidden'); };
    assert.equal((await send('GET', id)).status, 503);
    delete env.LESSONS;
    assert.equal((await send('POST', '', deck)).status, 503);
});

test('不正なセット、未認証の書き込みと過剰なアクセスを制限する', async t => {
    t.mock.method(Date, 'now', () => Date.parse('2026-12-31T15:00:00Z'));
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

test('公開を拒否し、編集した本文と削除権限を版ごとに分離する', async () => {
    const { send, objects } = setup();
    const own = 'own-' + 'a'.repeat(32);
    const edits = [{ id: own, question: 'どうする？', scenario: '場面' }];
    const data = { ...deck, ids: [own, ...deck.ids], edits: [{ ...edits[0], secret: 'hidden' }] };
    const first = await (await send('POST', '', data)).json();
    assert.deepEqual(first.edits, edits);
    assert.ok(!objects.get('lessons/v1/' + first.id).data.includes('hidden'));
    assert.equal((await send('POST', '', { ...data, publish: true })).status, 400);
    assert.equal((await send('GET', 'public')).status, 404);
    assert.equal((await send('GET', 'public?cursor=next')).status, 404);
    assert.equal(objects.size, 1);
    const copy = await (await send('POST', '', first)).json();
    assert.equal((await send('DELETE', copy.id, copy, first.ownerKey)).status, 403);
    assert.equal((await send('GET', first.id)).status, 200);
    assert.equal((await send('GET', copy.id)).status, 200);
    for (const patch of [{ edits: [] }, { edits: [null] }, { edits: [...edits, ...edits] }, { publish: 'true' },
        ...[{ id: 'absent' }, { question: ' ' }, { question:'x'.repeat(601) }, { scenario:'x'.repeat(3001) }]
            .map(changes => ({ edits: [{ ...edits[0], ...changes }] }))]) {
        assert.equal((await send('POST', '', { ...data, ...patch })).status, 400);
    }
});

test('旧形式のURLは元の版を閲覧でき、作成者だけが削除できる', async () => {
    const { send, objects } = setup();
    const created = await (await send('POST', '', deck)).json();
    const item = objects.get('lessons/v1/' + created.id);
    const id = 'p-8100000000000-' + created.id;
    item.data = JSON.stringify({ ...JSON.parse(item.data), id, published: true });
    objects.set('lessons/v1/public/' + id, item);
    const original = await (await send('GET', id)).json();
    assert.equal(original.id, id);
    assert.deepEqual(original.ids, deck.ids);
    assert.equal((await send('DELETE', id, original)).status, 403);
    assert.equal((await send('DELETE', id, original, created.ownerKey)).status, 200);
    assert.equal((await send('GET', id)).status, 404);
});

test('Kidsの授業は1〜3枚に制限し、公式カードの修正と自作の本文だけを保存する', async () => {
    const { send } = setup();
    const own = 'own-' + 'e'.repeat(32);
    const data = { edition:'kids', heavy:false, name:'まち', ids:[own, '01'], edits:[
        { id:own, question:'あめのひは？', scenario:'', password:'secret' },
        { id:'01', question:'どうあそぶ？', scenario:'こうえんで' }
    ] };
    const response = await send('POST', '', data);
    assert.equal(response.status, 201);
    const saved = await response.json();
    const first = await (await send('GET', saved.id)).json();
    assert.equal(first.edition, 'kids');
    assert.notEqual(first.playId, first.id);
    const child = await (await send('GET', first.playId)).json();
    assert.deepEqual(child, { ids:first.ids, edits:first.edits });
    assert.equal((await send('DELETE', first.playId, saved, saved.ownerKey)).status, 405);
    assert.equal((await send('DELETE', first.id, saved, saved.ownerKey)).status, 200);
    assert.equal((await send('GET', first.playId)).status, 404);
    assert.deepEqual(first.ids, data.ids);
    assert.deepEqual(first.edits[0], { id:own, question:'あめのひは？', scenario:'' });
    for (const patch of [{edition:'other'}, {ids:['19'], edits:[]}, {edits:[]}, {ids:[own,'01','04','05']},
        {edits:[{id:own, question:'x'.repeat(121), scenario:''}]},
        {edits:[{id:own, question:'a', scenario:'x'.repeat(201)}]}]) {
        assert.equal((await send('POST', '', { ...data, ...patch })).status, 400);
    }
});

test('授業セットは本番だけ元日午前0時まで読み書きせず、公開後も認証を維持する', async t => {
    const midnight = Date.parse('2026-12-31T15:00:00Z');
    const clock = t.mock.method(Date, 'now', () => midnight - 1);
    const { send, objects, env } = setup();
    const local = await send('POST', '', deck);
    assert.equal(local.status, 201);
    const { id, revision, ownerKey } = await local.json();
    delete env.OMOI_LIVE_LOCAL_TEST_BYPASS;
    let requests = 0;
    env.RATE_LIMITER = { idFromName: () => 0, get: () => ({ fetch: async () => {
        requests++;
        return new Response('ok');
    } }) };
    for (const response of [await send('GET', id), await send('POST', '', deck),
        await send('DELETE', id, { revision }, ownerKey)]) {
        assert.equal(response.status, 404);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
    }
    assert.equal(requests, 0);
    assert.equal(objects.size, 1);
    clock.mock.mockImplementation(() => midnight);
    assert.equal((await send('GET', id)).status, 200);
    assert.equal((await send('POST', '', deck)).status, 403);
    assert.equal((await send('DELETE', id, { revision }, ownerKey)).status, 403);
    assert.equal(requests, 3);
    assert.equal(objects.size, 1);
});
