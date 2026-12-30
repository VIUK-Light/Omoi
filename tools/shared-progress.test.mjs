import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../スクリプト/progress.js', import.meta.url), 'utf8');
function harness() {
    const storage = new Map();
    const location = { href: 'https://example.test/画面/対話/question.html?mode=custom&sel=first' };
    const state = { unrelated: 'keep' };
    const history = { state, replaceState(next, _title, url) { this.state = structuredClone(next); assert.equal(url, location.href); } };
    const window = {
        location, history,
        localStorage: {
            getItem(key) { return storage.get(key) ?? null; },
            setItem(key, value) { storage.set(key, value); },
            removeItem(key) { storage.delete(key); }
        }
    };
    vm.runInNewContext(code, { window, document: { readyState:'loading', addEventListener() {} } });
    return { progress: window.OmoiProgress, history, storage };
}
const valid = () => ({
    version:2, token:'session-12345', mode:'custom', ids:['support-001','support-002'],
    index:1, updatedAt:Date.now(), classroom:false, labels:[], selectedIds:['support-001','support-002'], excludedIds:[]
});
test('a shared snapshot is retained only for the same URL key and leaves existing history and latest progress intact', () => {
    const { progress, history, storage } = harness();
    const data = valid();
    progress.write({ ...data, token: 'global-12345' });
    progress.writeSharedProgress('?mode=custom&sel=first',data);
    assert.equal(history.state.unrelated,'keep');
    assert.deepEqual(progress.readSharedProgress('?mode=custom&sel=first'),data);
    assert.equal(progress.readSharedProgress('?mode=custom&sel=second'),null);
    assert.equal(JSON.parse(storage.get('omoi-progress')).token,'global-12345');
});
test('expired, invalid and unavailable history cannot supply shared progress', () => {
    const { progress, history } = harness();
    const data = valid();
    progress.writeSharedProgress('first',data);
    history.state.omoiSharedProgress.data.updatedAt = Date.now() - 8*24*60*60*1000;
    assert.equal(progress.readSharedProgress('first'),null);
    progress.writeSharedProgress('first',{ ...data,index:99 });
    assert.equal(progress.readSharedProgress('first'),null);
    history.state = null;
    assert.equal(progress.readSharedProgress('first'),null);
});

test('reset removes only the matching session snapshot and keeps unrelated state and global progress', () => {
    const { progress, history, storage } = harness();
    const data = valid();
    progress.write({ ...data, token: 'global-12345' });
    progress.writeSharedProgress('first',data);
    progress.clearSharedProgress('second',data.token);
    progress.clearSharedProgress('first','other-token');
    assert.equal(progress.readSharedProgress('first').token,data.token);
    progress.clearSharedProgress('first',data.token);
    assert.equal(progress.readSharedProgress('first'),null);
    assert.equal(history.state.unrelated,'keep');
    assert.equal(JSON.parse(storage.get('omoi-progress')).token,'global-12345');
});
