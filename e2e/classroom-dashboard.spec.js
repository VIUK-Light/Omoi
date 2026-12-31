const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const firstQuestion = require('../データ/質問/level2.json')[0];

const roomCode = 'SCH234';
const hostKey = 'HOSTKEY23456789A';
const work = [
    { id: 's3', name: '佐藤 海', rosterNumber: 3, text: '海の生き物を守る', visibility: 'teacher' },
    { id: 's10', name: '田中 空', rosterNumber: 10, text: '空を観察する', visibility: 'class' }
];

async function serveLive(page, baseURL) {
    const { origin } = new URL(baseURL);
    await page.route(
        url => url.origin === origin && [`/host/${roomCode}`, `/r/${roomCode}`].includes(url.pathname),
        route => redirectAsset(route, 'room.html')
    );
    await page.route(
        url => url.origin === origin && /^\/[^/]+\.(?:css|js)$/.test(url.pathname),
        route => redirectAsset(route, new URL(route.request().url()).pathname.slice(1))
    );
    // 開発用 Worker が生成するアセットは本流の静的テスト環境にない。
    await page.route('**/reading-assets/source-links.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: 'export default {};'
    }));
    await page.route('**/reading-assets/budoux-ja.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: ''
    }));
    await page.route('**/api/health', route => route.fulfill({ json: { testMode: true } }));
    await page.route(`**/api/rooms/${roomCode}/access`, route => route.fulfill({
        json: { mode: 'classroom', passwordRequired: false, rosterNumberRequired: true }
    }));
}

function redirectAsset(route, filename) {
    const url = new URL(route.request().url());
    url.pathname = `/omoi-live/public/${filename}`;
    return route.continue({ url: url.href });
}

function participant(id, name, options) {
    return { id, name, role: 'student', connected: true, submitted: false, ...options };
}

function classroomState(role, participants) {
    return {
        mode: 'classroom',
        role,
        phase: 'lobby',
        qIndex: 0,
        question: role === 'teacher' ? '身近な自然について考えよう' : null,
        scenario: role === 'teacher' ? '放課後、友だちと地域の海辺を歩いています。' : null,
        total: 2,
        participants,
        studentLimit: 40,
        rosterNumberRequired: true,
        visibility: 'teacher',
        visibilityEpoch: 0,
        groupCount: 0,
        groupCodes: [],
        waitForAll: false,
        revealed: false,
        myAnswer: null,
        answers: null
    };
}

async function joinStudent(page, baseURL, state) {
    await serveLive(page, baseURL);
    const requests = [];
    let push;
    const me = state.participants[0];
    await page.routeWebSocket(`**/api/rooms/${roomCode}/ws`, socket => {
        push = data => socket.send(JSON.stringify(data));
        socket.onMessage(message => {
            const data = JSON.parse(message);
            if (data.t === 'hello') {
                push({ t: 'welcome', you: { ...me, token: 'test-student-token' }, state });
            } else requests.push(data);
        });
    });
    await page.goto(`/r/${roomCode}`);
    await expect(page.locator('#joinClassroomPrivacy')).toContainText('CSV');
    await page.locator('#nameInput').fill(me.name);
    await page.getByLabel('名簿番号').fill('3');
    await page.locator('#joinButton').click();
    await expect(page.locator('#roomView')).toBeVisible();
    return {
        requests,
        update(changes) {
            Object.assign(state, changes);
            push({ t: 'state', state });
        }
    };
}

async function openInvitePanel(page, baseURL, teacher = false) {
    await serveLive(page, baseURL);
    const me = participant('p1', 'ゆき', { role: teacher ? 'teacher' : 'participant' });
    const state = teacher ? classroomState('teacher', [me])
        : { phase: 'lobby', participants: [me], total: 301 };
    if (!teacher) {
        await page.route(`**/api/rooms/${roomCode}/access`, route => route.fulfill({ json: { passwordRequired: false } }));
    }
    await page.routeWebSocket(`**/api/rooms/${roomCode}/ws`, socket => {
        socket.onMessage(message => {
            if (JSON.parse(message).t === 'hello') {
                socket.send(JSON.stringify({ t: 'welcome', you: me, state, presentationKey: 'test-presentation-key' }));
            }
        });
    });
    const path = teacher ? `/host/${roomCode}?t=dark&r=/setup#k=${hostKey}` : `/r/${roomCode}?t=dark`;
    await page.goto(path);
    await page.locator('#nameInput').fill(me.name);
    await page.locator('#joinButton').click();
    if (teacher) await page.getByRole('tab', { name: '授業ツール' }).click();
    const button = page.getByRole('button', { name: '招待リンクを共有' });
    await expect(button).toBeVisible();
    return button;
}

test('招待リンクを共有できない端末でも、待機画面でリンクをコピーできる', async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: 402, height: 722 });
    const button = await openInvitePanel(page, baseURL);
    const url = new URL(`/r/${roomCode}?t=dark`, baseURL).href;
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'share', { value: undefined });
        Object.defineProperty(navigator, 'clipboard', { value: { async writeText(link) { window.copied = link; } }, configurable: true });
    });
    await testInfo.attach('live-invite-mobile', { body: await page.screenshot(), contentType: 'image/png' });
    await button.click();
    await expect(page.locator('#inviteStatus')).toHaveText('招待リンクをコピーしました。');
    expect(await page.evaluate(() => window.copied)).toBe(url);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await button.click();
    const link = page.getByRole('textbox', { name: '招待リンク' });
    await expect(link).toHaveValue(url);
    await expect(link).toBeFocused();
    expect(await link.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(url);
    await expect(page.locator('#lobbyHeading')).toBeVisible();
});

test('教師も参加用URLだけを共有し、共有をキャンセルしたときはコピーしない', async ({ page, baseURL }) => {
    const button = await openInvitePanel(page, baseURL, true);
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'share', { value: async data => { window.shared = data; }, configurable: true });
        Object.defineProperty(navigator, 'clipboard', { value: { async writeText(link) { window.copied = link; } } });
    });
    await button.click();
    expect(await page.evaluate(() => window.shared)).toEqual({
        title: 'Omoi Live school', url: new URL(`/r/${roomCode}?t=dark`, baseURL).href
    });
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('', 'AbortError'); } });
    });
    await button.click();
    expect(await page.evaluate(() => window.copied)).toBeUndefined();
    await expect(page.locator('#inviteStatus')).toBeHidden();
    await expect(page.locator('#inviteLink')).toBeHidden();
});

test('教師のみの下書きをクラスに送る前に確認し、キャンセルしても本文が残る', async ({ page, baseURL }) => {
    const state = classroomState('student', [participant('s3', '生徒')]);
    const { requests, update } = await joinStudent(page, baseURL, state);
    update({ phase: 'active', question: 'いつ観察しますか？' });
    const input = page.locator('#answerInput');
    await input.fill('朝に観察する');
    update({ visibility: 'class', visibilityEpoch: 1 });
    await expect(page.locator('#writeStatusLabel')).toContainText('クラス全員');
    const dialogs = [];
    page.on('dialog', async dialog => {
        dialogs.push(dialog.message());
        if (dialogs.length === 1) await dialog.dismiss();
        else await dialog.accept();
    });
    const send = page.locator('#submitAnswerButton');
    await send.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('朝に観察する');
    expect(dialogs[0]).toContain('クラス全員');
    expect(requests.filter(request => request.t === 'answer')).toEqual([]);
    await send.click();
    await expect.poll(() => requests.filter(request => request.t === 'answer')).toEqual([
        { t: 'answer', qIndex: 0, text: '朝に観察する', visibilityEpoch: 1 }
    ]);
    expect(dialogs).toHaveLength(2);
    update({ qIndex: 1, question: '何を観察しますか？' });
    await expect(input).toHaveValue('');
    await input.fill('空');
    await send.click();
    await expect.poll(() => requests.filter(request => request.t === 'answer').length).toBe(2);
    expect(dialogs).toHaveLength(2);
});

test('グループの発言者名は過去の発言も含めて変更直後に更新される', async ({ page, baseURL }) => {
    const state = classroomState('student', [
        participant('s1', '生徒', { group: 1 }),
        participant('s2', '旧名', { group: 1 })
    ]);
    const { update } = await joinStudent(page, baseURL, state);
    const message = { authorId: 's2', id: 'message-1', name: '旧名', text: '最初の発言', role: 'student' };
    update({
        phase: 'active', question: 'いつ観察しますか？', group: 1, groupCount: 2,
        revealed: true, groupMessages: [message], answers: []
    });
    const names = page.locator('#groupMessages .who');
    await expect(names).toHaveText(['旧名']);
    message.name = '新名';
    update({ groupMessages: [message] });
    await expect(names).toHaveText(['新名']);
    update({ groupMessages: [message, { ...message, id: 'message-2', text: '次の発言' }] });
    await expect(names).toHaveText(['新名', '新名']);
});

test('授業の参加者を名簿順に管理し、前の問いを含めた回答を検索できる', async ({ page, baseURL }) => {
    await serveLive(page, baseURL);

    const teacher = participant('t1', '山本 先生', { role: 'teacher' });
    const later = participant('s10', '田中 空', { rosterNumber: 10 });
    const earlier = participant('s3', '佐藤 海', { rosterNumber: 3, connected: false });
    const state = classroomState('teacher', [teacher, later, earlier]);
    const history = [];
    const requests = [];
    let deliverHistory;
    await page.routeWebSocket(`**/api/rooms/${roomCode}/ws`, socket => {
        const push = message => socket.send(JSON.stringify(message));
        const update = changes => {
            Object.assign(state, changes);
            push({ t: 'state', state });
        };
        socket.onMessage(message => {
            const data = JSON.parse(message);
            requests.push(data);
            switch (data.t) {
                case 'hello':
                    push({
                        t: 'welcome',
                        you: { id: teacher.id, name: data.name, token: 'test-teacher-token' },
                        presentationKey: 'test-presentation-key',
                        state
                    });
                    break;
                case 'rename-participant':
                    state.participants.find(entry => entry.id === data.participantId).name = data.name;
                    update();
                    push({ t: 'participant-moderated', action: 'rename', participantId: data.participantId });
                    break;
                case 'remove-participant':
                    update({ participants: state.participants.filter(entry => entry.id !== data.participantId) });
                    push({ t: 'participant-moderated', action: 'remove', participantId: data.participantId });
                    break;
                case 'start':
                    update({ phase: 'active', answers: work.map(answer => ({
                        ...answer,
                        name: state.participants.find(entry => entry.id === answer.id).name
                    })), participants: state.participants.map(entry => ({
                        ...entry, submitted: work.some(answer => answer.id === entry.id)
                    })) });
                    break;
                case 'reveal':
                    update({ revealed: true });
                    break;
                case 'spotlight':
                    update({ spotlightId: data.participantId });
                    break;
                case 'advance':
                    history.push({ qIndex: state.qIndex, question: state.question, answers: state.answers });
                    update({
                        qIndex: 1,
                        question: '空の様子をことばで伝えよう',
                        revealed: false,
                        spotlightId: null,
                        participants: state.participants.map(entry => ({
                            ...entry, submitted: entry.id === work[1].id
                        })),
                        answers: [{ ...work[1], text: '星の見え方を記録する', visibility: 'teacher' }]
                    });
                    break;
                case 'classroom-answer-history':
                    deliverHistory = () => push({
                        t: 'classroom-answer-history',
                        fromQIndex: data.fromQIndex,
                        nextQIndex: state.qIndex,
                        questions: history.slice(data.fromQIndex)
                    });
                    break;
                case 'end':
                    update({ phase: 'ended', participants: [], answers: null, question: null });
                    break;
            }
        });
    });

    const setupUrl = new URL('/画面/選択/student-preview.html', baseURL);
    setupUrl.search = new URLSearchParams({
        mode: 'student', role: 'teacher', ids: firstQuestion.id, classroom: '1', purpose: 'live'
    });
    const hostUrl = new URL(`/host/${roomCode}`, baseURL);
    hostUrl.searchParams.set('r', setupUrl.href);
    hostUrl.hash = `k=${hostKey}`;
    await page.goto(hostUrl.href);
    await page.locator('#nameInput').fill(teacher.name);
    await page.locator('#joinButton').click();

    const rosterTab = page.getByRole('tab', { name: '参加者', exact: true });
    const answersTab = page.getByRole('tab', { name: '回答', exact: true });
    await rosterTab.click();
    const roster = page.getByRole('table', { name: '参加者一覧' });
    const rosterRows = roster.locator('tbody tr');
    await expect(rosterRows).toHaveCount(3);
    const statsDetails = page.locator('#teacherStatsDetails');
    const rosterFilters = page.locator('#teacherRosterFilters');
    await expect(statsDetails).toHaveJSProperty('open', false);
    await expect(statsDetails.locator('summary')).toHaveText('接続 1名');
    await expect(rosterFilters).toHaveJSProperty('open', false);
    await expect(rosterRows.filter({ hasText: /佐藤 海/ })).toContainText('オフライン');
    const names = await rosterRows.allTextContents();
    expect(names.findIndex(row => row.includes(earlier.name))).toBeLessThan(
        names.findIndex(row => row.includes(later.name))
    );
    await expect(rosterRows.filter({ hasText: teacher.name })).toHaveCount(1);

    const rosterSearch = page.getByRole('searchbox', { name: '参加者を検索' });
    await expect(rosterSearch).toBeVisible();
    await rosterSearch.fill(earlier.name);
    await expect(rosterRows).toHaveCount(1);
    await rosterSearch.clear();
    const connection = rosterFilters.getByRole('combobox', { name: '接続状況', exact: true });
    await expect(connection).toBeHidden();
    await statsDetails.locator('summary').click();
    await page.getByRole('button', { name: 'オフラインを見る' }).click();
    await expect(rosterFilters).toHaveJSProperty('open', true);
    await expect(connection).toHaveValue('offline');
    await expect(rosterFilters.locator('summary')).toContainText('絞り込み（1）');
    await rosterFilters.locator('summary').click();
    await expect(connection).toBeHidden();
    await expect(rosterRows).toHaveCount(1);
    await expect(rosterRows.first()).toContainText(earlier.name);
    await rosterFilters.locator('summary').click();
    await connection.selectOption({ label: 'すべて' });
    await rosterFilters.locator('summary').click();
    await statsDetails.locator('summary').click();
    await roster.getByRole('button', { name: `${earlier.name}の操作` }).click();
    const moderation = page.locator('#participantDialog');
    await moderation.getByLabel('名前', { exact: true }).fill('佐藤 七海');
    await moderation.getByRole('button', { name: '名前を変更' }).click();
    await expect(roster.getByText('佐藤 七海', { exact: true })).toBeVisible();
    expect(requests).toContainEqual({ t: 'rename-participant', participantId: 's3', name: '佐藤 七海' });

    await page.locator('#classroomStartButton').click();
    await answersTab.click();
    const answers = page.getByRole('table', { name: '回答一覧' });
    const answerFilters = page.locator('#teacherAnswerFilters');
    const answerSearch = page.getByRole('searchbox', { name: '回答を検索' });
    const answerQuestion = answerFilters.getByRole('combobox', { name: '問い', exact: true });
    await expect(answerFilters).toHaveJSProperty('open', false);
    await expect(answerSearch).toBeVisible();
    await expect(answerQuestion).toBeHidden();
    const scenario = page.locator('#teacherScenario');
    const scenarioText = scenario.getByText(state.scenario, { exact: true });
    await expect(scenario).toHaveJSProperty('open', false);
    await expect(scenarioText).toBeHidden();
    await scenario.locator('summary').click();
    await expect(scenarioText).toBeVisible();
    await scenario.locator('summary').click();
    const detail = page.getByRole('dialog', { name: '回答の詳細' });
    const share = page.locator('#teacherAnswerShare');
    const openAnswer = text => answers.getByRole('row').filter({ hasText: text })
        .getByRole('button', { name: '回答を見る' }).click();
    await expect(answers.getByText(work[0].text)).toBeVisible();
    await expect(answers.getByText(work[1].text)).toBeVisible();

    const exportButton = page.getByRole('button', { name: '絞り込んだ回答をCSV保存' });
    async function downloadCSV() {
        const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
        expect(download.suggestedFilename()).toMatch(/\.csv$/i);
        return readFile(await download.path(), 'utf8');
    }
    const planned = await downloadCSV();
    expect(planned).toContain('公開状況');
    expect(planned).toContain('クラスに公開予定');
    expect(planned).not.toContain('クラスに公開済み');

    await openAnswer(work[1].text);
    await expect(detail.getByText(work[1].text)).toBeVisible();
    await expect(share).toBeHidden();
    await detail.getByRole('button', { name: '閉じる' }).click();

    await page.locator('#classroomRevealButton').click();
    await openAnswer(work[0].text);
    await expect(share).toBeHidden();
    await detail.getByRole('button', { name: '閉じる' }).click();
    const published = await downloadCSV();
    expect(published).toContain('クラスに公開済み');
    expect(published).not.toContain('クラスに公開予定');
    await openAnswer(work[1].text);
    await expect(detail.getByRole('button', { name: 'クラスと投影に表示' })).toBeVisible();
    expect(requests.filter(request => request.t === 'spotlight')).toEqual([]);
    await detail.getByRole('button', { name: 'クラスと投影に表示' }).click();
    await expect(detail.getByRole('button', { name: '共有表示を終了' })).toBeVisible();
    await detail.getByRole('button', { name: '共有表示を終了' }).click();
    await expect(detail.getByRole('button', { name: 'クラスと投影に表示' })).toBeVisible();
    expect(requests.filter(request => request.t === 'spotlight')).toEqual([
        { t: 'spotlight', qIndex: 0, participantId: 's10' },
        { t: 'spotlight', qIndex: 0, participantId: null }
    ]);
    await detail.getByRole('button', { name: '閉じる' }).click();

    await page.locator('#classroomNextButton').click();
    await expect(answers.getByText('星の見え方を記録する')).toBeVisible();
    await expect(exportButton).toBeDisabled();
    await expect.poll(() => typeof deliverHistory).toBe('function');
    deliverHistory();
    await expect(answers.getByText(work[0].text)).toBeVisible();
    const progress = page.locator('#teacherSubmissionProgress');
    await expect(statsDetails).toHaveJSProperty('open', false);
    await expect(statsDetails.locator('summary')).toHaveText('提出 1/2');
    await expect(progress).toBeHidden();
    await statsDetails.locator('summary').click();
    await expect(progress).toBeVisible();
    await expect(progress).toHaveAttribute('value', '1');
    await expect(progress).toHaveAttribute('max', '2');
    await page.getByRole('button', { name: '未提出を見る' }).click();
    await expect(rosterTab).toHaveAttribute('aria-selected', 'true');
    await expect(rosterFilters).toHaveJSProperty('open', true);
    const submission = rosterFilters.getByRole('combobox', { name: '提出状況', exact: true });
    await expect(submission).toHaveValue('pending');
    await expect(rosterRows).toHaveCount(1);
    await expect(rosterRows.first()).toContainText('佐藤 七海');
    await submission.selectOption({ label: 'すべて' });
    await answersTab.click();
    await openAnswer(work[1].text);
    await expect(detail.getByText(work[1].text)).toBeVisible();
    await expect(share).toBeHidden();
    await detail.getByRole('button', { name: '閉じる' }).click();

    await answerSearch.fill('生き物');
    await expect(answers.locator('tbody tr')).toHaveCount(1);
    await expect(answers.getByText(work[0].text)).toBeVisible();
    await answerSearch.clear();

    await answerFilters.locator('summary').click();
    await answerQuestion.selectOption('0');
    await expect(answers.getByText('星の見え方を記録する')).toBeHidden();
    const answerVisibility = answerFilters.getByRole('combobox', { name: '公開範囲', exact: true });
    await answerVisibility.selectOption({ label: '教師のみ' });
    await expect(answers.getByText(work[1].text)).toBeHidden();
    await expect(answers.getByText(work[0].text)).toBeVisible();
    await answerFilters.locator('summary').click();
    await expect(answerFilters.locator('summary')).toContainText('絞り込み（2）');
    await expect(answerQuestion).toBeHidden();
    await expect(answers.getByText(work[0].text)).toBeVisible();

    const csv = await downloadCSV();
    expect(csv).toContain('未公開');
    expect(csv).toContain('佐藤 七海');
    expect(csv).toContain(work[0].text);
    expect(csv).not.toContain(work[1].text);
    expect(csv).not.toContain('星の見え方を記録する');

    await answerFilters.locator('summary').click();
    const answerParticipant = answerFilters.getByRole('combobox', { name: '参加者', exact: true });
    await answerParticipant.selectOption({
        value: await answerParticipant.getByRole('option', { name: /田中 空/ }).getAttribute('value')
    });
    await expect(answers.getByText(work[0].text)).toBeHidden();

    await answerFilters.locator('summary').click();
    await rosterTab.click();
    await roster.getByRole('button', { name: '佐藤 七海の操作' }).click();
    await moderation.getByRole('button', { name: '強制退出', exact: true }).click();
    await expect(rosterRows).toHaveCount(3);
    await moderation.getByRole('button', { name: '強制退出', exact: true }).click();
    await expect(roster.getByText('佐藤 七海', { exact: true })).toBeHidden();
    expect(requests).toContainEqual({ t: 'remove-participant', participantId: 's3' });
    await answersTab.click();
    await expect(answerFilters).toHaveJSProperty('open', false);
    await expect(answerFilters.locator('summary')).toContainText('絞り込み（3）');
    await answerFilters.locator('summary').click();
    await expect(answerParticipant).toHaveValue('s10');
    await answerParticipant.selectOption({ label: 'すべて' });
    await expect(answers.getByRole('row').filter({ hasText: work[0].text })).toContainText('退出済み');

    await page.locator('#classroomRevealButton').click();
    page.once('dialog', dialog => dialog.accept());
    const end = page.locator('#classroomNextButton');
    await expect(end).toHaveText('授業を終える');
    await end.click();
    await expect(page.getByRole('heading', { name: '授業を終えました' })).toBeVisible();
    await page.getByRole('link', { name: '← 授業の準備へ戻る' }).click();
    await expect(page).toHaveURL(setupUrl.href);
    await expect(page.locator('.student-preview-question')).toHaveText(firstQuestion.question);
});

test('強制退出された生徒には授業の退出画面を出す', async ({ page, baseURL }) => {
    await serveLive(page, baseURL);
    await page.route('**/?mode=classroom', route => redirectAsset(route, 'index.html'));
    const student = participant('s3', '佐藤 海');
    const state = classroomState('student', [student]);
    let remove;
    await page.routeWebSocket(`**/api/rooms/${roomCode}/ws`, socket => {
        socket.onMessage(message => {
            if (JSON.parse(message).t !== 'hello') return;
            socket.send(JSON.stringify({
                t: 'welcome',
                you: { id: student.id, name: student.name, token: 'test-student-token' },
                state
            }));
            remove = () => {
                socket.send(JSON.stringify({ t: 'removed', message: '教師により退出しました。' }));
                void socket.close({ code: 4002 });
            };
        });
    });
    await page.goto(`/r/${roomCode}`);
    await page.locator('#nameInput').fill(student.name);
    await page.getByLabel('名簿番号').fill('3');
    await page.locator('#joinButton').click();
    await expect(page.getByRole('heading', { name: '授業の開始待ち' })).toBeVisible();
    remove();
    await expect(page.getByRole('heading', { name: '授業ルームから退室しました' })).toBeVisible();
    await page.getByRole('link', { name: '← 授業の入室画面へ' }).click();
    await expect(page).toHaveURL(/\/?\?mode=classroom$/);
    await expect(page).toHaveTitle('Omoi Live school - 授業モード');
});
