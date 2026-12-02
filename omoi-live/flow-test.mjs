// 対話モードの結合テスト。事前にテストモードの設定をしてから wrangler dev を起動する:
//   cp omoi-live/.dev.vars.example omoi-live/.dev.vars
//   cd omoi-live && npx wrangler dev
//   BASE=http://localhost:8787 node omoi-live/flow-test.mjs
// Node.js >= 22（グローバル WebSocket）が必要。
const BASE = process.env.BASE ?? "http://localhost:8787";

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

class RoomSocket {
  constructor(code, { label = "" } = {}) {
    this.label = label;
    this.messages = [];
    this.from = 0; // mark() 以降のメッセージだけを見る
    this.closed = false;
    const proto = BASE.startsWith("https") ? "wss" : "ws";
    const url = proto + "://" + BASE.replace(/^https?:\/\//, "") + `/api/rooms/${code}/ws`;
    this.ws = new WebSocket(url);
    this.ws.addEventListener("close", () => { this.closed = true; });
  }
  open() {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.label}: open timeout`)), 5000);
      this.ws.addEventListener("open", () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener("error", () => { clearTimeout(t); reject(new Error(`${this.label}: open error`)); }, { once: true });
    });
  }
  send(obj) { this.ws.send(JSON.stringify(obj)); }
  mark() { this.from = this.messages.length; }
  async next(pred = () => true, timeout = 6000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const found = this.messages.slice(this.from).find(pred);
      if (found) return found;
      await sleep(50);
    }
    const last = this.messages.at(-1);
    const history = this.messages.map(m => m.t + (m.state ? `(q${m.state.qIndex},rev:${m.state.revealed})` : "")).join(",");
    throw new Error(`[${this.label}] message wait timeout; last=${last ? JSON.stringify(last).slice(0, 200) : "none"}; history=${history.slice(-400)}`);
  }
  listen() {
    this.ws.addEventListener("message", (event) => {
      try { this.messages.push(JSON.parse(event.data)); } catch (e) {}
    });
  }
  latestState() {
    return this.messages.filter(m => m.t === "state").at(-1)?.state ?? null;
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}

function expectOrThrow(condition, message) {
  if (!condition) throw new Error(message);
}

async function makeRoom(questions = [
  { question: "問い1", scenario: "" },
  { question: "問い2", scenario: "" }
], options = {}) {
  const response = await fetch(BASE + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questions, turnstileToken: "test", ...options })
  });
  expectOrThrow(response.ok, "ルームが作れない");
  return response.json();
}

async function hello(sock, name, prevId = null, token = null) {
  sock.mark();
  sock.send({ t: "hello", name, prevId, token, turnstileToken: "test" });
  return sock.next(m => m.t === "welcome");
}

const flags = (state, id) => state.participants.find(p => p.id === id);

// 1. 基本フロー: 全員のチェックで開始→公開→次へ→終了
{
  const info = await makeRoom();
  const a = new RoomSocket(info.code, { label: "A" });
  const b = new RoomSocket(info.code, { label: "B" });
  await Promise.all([a.open(), b.open()]);
  a.listen(); b.listen();
  const wa = await hello(a, "Aさん");
  const wb = await hello(b, "Bさん");

  // 1人だけのチェックでは始まらない
  a.mark();
  a.send({ t: "ready" });
  await sleep(400);
  expectOrThrow(a.latestState().phase === "lobby", "1人のチェックで始まってしまった");

  // 全員のチェックで始まる
  b.mark();
  b.send({ t: "ready" });
  const started = await a.next(m => m.t === "state" && m.state.phase === "active");
  expectOrThrow(started.state.qIndex === 0, "active移行時のqIndexが不正");

  // 書き終えた（空欄も可）→ 全員揃ったら一斉公開
  a.mark();
  a.send({ t: "answer", text: "Aの意見" });
  await sleep(400);
  expectOrThrow(a.latestState().revealed === false, "1人の回答で公開された");
  b.mark();
  b.send({ t: "answer", text: "" }); // 書かずに済ませる
  const revealed = await a.next(m => m.t === "state" && m.state.revealed === true);
  const emptyAnswer = revealed.state.answers.find(x => x.id === wb.you.id);
  expectOrThrow(emptyAnswer && emptyAnswer.text === "", "空欄回答が記録されていない");

  // 次へ: 全員のチェックで進む
  a.mark();
  a.send({ t: "advance" });
  await sleep(400);
  expectOrThrow(a.latestState().qIndex === 0, "1人のチェックで進んでしまった");
  b.mark();
  b.send({ t: "advance" });
  const q2 = await a.next(m => m.t === "state" && m.state.qIndex === 1);
  expectOrThrow(q2.state.revealed === false, "次の問いが公開済みになっている");

  // 最後の問い: 全員のチェックで対話が終わる
  a.mark();
  a.send({ t: "answer", text: "A" });
  b.mark();
  b.send({ t: "answer", text: "B" });
  await a.next(m => m.t === "state" && m.state.revealed === true);
  a.send({ t: "advance" });
  await sleep(300);
  b.send({ t: "advance" });
  await a.next(m => m.t === "state" && m.state.phase === "ended");
  await sleep(300);

  // 終了後の再接続 → 見つからない
  const late = new RoomSocket(info.code, { label: "late" });
  await late.open(); late.listen();
  late.send({ t: "hello", name: "後から" , turnstileToken: "test" });
  const lateErr = await late.next(m => m.t === "error");
  expectOrThrow(lateErr.message.includes("見つかりません"), "終了後のエラーメッセージが不正");
  late.close();
  console.log("basic equal flow ok");
  a.close(); b.close();
}

// 2. 離脱した人はチェック待ちから外れる（タブを閉じた人を待たない）
{
  const info = await makeRoom([{ question: "問い1", scenario: "" }]);
  const a = new RoomSocket(info.code, { label: "A" });
  const b = new RoomSocket(info.code, { label: "B" });
  await Promise.all([a.open(), b.open()]);
  a.listen(); b.listen();
  const wa = await hello(a, "Aさん");
  await hello(b, "Bさん");
  a.send({ t: "ready" });
  b.send({ t: "ready" });
  await b.next(m => m.t === "state" && m.state.phase === "active");
  a.send({ t: "answer", text: "A" });
  b.send({ t: "answer", text: "B" });
  await b.next(m => m.t === "state" && m.state.revealed === true);

  // Aがチェックして切断（タブを閉じる想定）→ Bだけの判定になり、Bのチェックで終わる
  a.mark();
  a.send({ t: "advance" });
  await a.next(m => m.t === "state" && flags(m.state, wa.you.id)?.nextOk === true);
  a.close();
  await b.next(m => m.t === "state" && flags(m.state, wa.you.id)?.connected === false);
  b.mark();
  b.send({ t: "advance" });
  await b.next(m => m.t === "state" && m.state.phase === "ended");
  console.log("departure exclusion ok");

  // 切断したAはトークンで復帰できるが、ルームはもう終わっている（storageは削除済み）
  const back = new RoomSocket(info.code, { label: "A-back" });
  await back.open(); back.listen();
  back.send({ t: "hello", name: "Aさん", prevId: wa.you.id, token: wa.you.token , turnstileToken: "test" });
  const err = await back.next(m => m.t === "error");
  expectOrThrow(err.message.includes("終了") || err.message.includes("見つかりません"), "終了後の復帰エラーが不正");
  back.close(); b.close();
}

// 3. 途中参加した人はチェックに加わる（提出の有無は公開後に影響しない）
{
  const info = await makeRoom([{ question: "問い1", scenario: "" }]);
  const a = new RoomSocket(info.code, { label: "A" });
  await a.open(); a.listen();
  await hello(a, "Aさん");
  a.send({ t: "ready" });
  await a.next(m => m.t === "state" && m.state.phase === "active");
  a.send({ t: "answer", text: "A" });
  await a.next(m => m.t === "state" && m.state.revealed === true);

  // 公開後にBが途中参加 → Aの「次へ」だけでは進まず、Bのチェックを待つ
  const b = new RoomSocket(info.code, { label: "B" });
  await b.open(); b.listen();
  const wb = await hello(b, "Bさん");
  a.mark();
  a.send({ t: "advance" });
  await sleep(400);
  expectOrThrow(a.latestState().qIndex === 0, "途中参加者を無視して進んでしまった");

  // どの参加者でも「対話を終える」で対話を終えられる（確認はクライアント側）
  b.send({ t: "end" });
  await a.next(m => m.t === "state" && m.state.phase === "ended");
  await sleep(300);

  // 終了後の再接続 → 見つからない
  const late = new RoomSocket(info.code, { label: "late" });
  await late.open(); late.listen();
  late.send({ t: "hello", name: "後から" , turnstileToken: "test" });
  const lateErr = await late.next(m => m.t === "error");
  expectOrThrow(lateErr.message.includes("見つかりません") || lateErr.message.includes("終了"), "終了後のエラーメッセージが不正");
  late.close();
  console.log("late joiner included in checks; any participant can end ok");
  a.close(); b.close();
}

// 4. 参加者IDだけでは引き継げない（トークン必須）。トークンがあれば復帰できる
{
  const info = await makeRoom();
  const a = new RoomSocket(info.code, { label: "A" });
  const b = new RoomSocket(info.code, { label: "B" });
  await Promise.all([a.open(), b.open()]);
  a.listen(); b.listen();
  const wa = await hello(a, "Aさん");
  const wb = await hello(b, "Bさん");
  a.send({ t: "ready" });
  b.send({ t: "ready" });
  await b.next(m => m.t === "state" && m.state.phase === "active");
  a.send({ t: "answer", text: "Aの意見" });
  await sleep(300);

  // Aが切断しているすきに、IDだけ（または間違ったトークン）で名乗る
  a.ws.close();
  await sleep(300);
  for (const token of [undefined, "WRONGTOKEN"]) {
    b.mark();
    b.send({ t: "hello", name: "Bさん", prevId: wa.you.id, token , turnstileToken: "test" });
    const welcome = await b.next(m => m.t === "welcome");
    expectOrThrow(welcome.you.id !== wa.you.id, "参加者IDだけで引き継げてしまった");
  }
  // 正しいトークンなら復帰でき、回答も残っている
  const back = new RoomSocket(info.code, { label: "A-back" });
  await back.open(); back.listen();
  back.send({ t: "hello", name: "Aさん", prevId: wa.you.id, token: wa.you.token , turnstileToken: "test" });
  const backWelcome = await back.next(m => m.t === "welcome");
  expectOrThrow(backWelcome.you.id === wa.you.id, "トークン付きで復帰できていない");
  expectOrThrow(backWelcome.state.myAnswer === "Aの意見", "復帰時に回答が失われた");
  console.log("token resume ok");

  // 同じ参加者として再度入り直すと、前の接続は superseded で閉じられる
  const again = new RoomSocket(info.code, { label: "A-again" });
  await again.open(); again.listen();
  again.send({ t: "hello", name: "Aさん", prevId: wa.you.id, token: wa.you.token , turnstileToken: "test" });
  const againWelcome = await again.next(m => m.t === "welcome");
  expectOrThrow(againWelcome.you.id === wa.you.id, "再接続で別の参加者になった");
  const sup = await back.next(m => m.t === "superseded");
  expectOrThrow(Boolean(sup), "旧接続にsupersededが届いていない");
  console.log("superseded ok");

  // Bのソケットは、ID引き継ぎ失敗でB2という新しい参加者に付いている。
  // 元のA（再接続済み）とB2の2人がチェックを完ませば、離脱した元Bを待たずに進む
  b.mark();
  b.send({ t: "answer", text: "" }); // 書かずに済ませる
  const revealedState = await again.next(m => m.t === "state" && m.state.revealed === true, 8000);
  expectOrThrow(Boolean(revealedState), "再接続後に公開が進んでいない");
  again.mark();
  again.send({ t: "advance" });
  b.mark();
  b.send({ t: "advance" });
  const q2 = await again.next(m => m.t === "state" && m.state.qIndex === 1, 8000);
  expectOrThrow(Boolean(q2), "次の問いに進めていない");

  // 最後の問いでも同じ: 全員のチェックで対話が終わる
  again.mark();
  again.send({ t: "answer", text: "" });
  b.mark();
  b.send({ t: "answer", text: "" });
  await again.next(m => m.t === "state" && m.state.revealed === true, 8000);
  again.send({ t: "advance" });
  b.send({ t: "advance" });
  const endedState = await again.next(m => m.t === "state" && m.state.phase === "ended", 8000);
  expectOrThrow(Boolean(endedState), "再接続参加者のチェックで終了できていない");
  console.log("equal flow with resume ok");
  b.ws.close(); again.ws.close();
}

// 5. 助け舟(会話のヒント/問いの背景/用語)が問いと一緒に届く。上限超過は拒否する
{
  const post = body => fetch(BASE + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, turnstileToken: "test" })
  });
  const response = await post({
    questions: [{
      question: "助け舟つきの問いです。",
      scenario: "場面の説明",
      hints: ["ヒント1", "ヒント2"],
      summary: [{ type: "text", text: "問いの要点です。" }],
      detail: "問いの背景の説明です。",
      sources: [{ title: "出典のタイトル", url: "https://example.com/source" }],
      terms: [{ term: "用語", definition: "用語の説明" }]
    }]
  });
  expectOrThrow(response.ok, "助け舟つきのルームが作れない");
  const info = await response.json();
  const host = new RoomSocket(info.code, { label: "helpers" });
  await host.open(); host.listen();
  host.send({ t: "hello", name: "ホスト太郎" , turnstileToken: "test" });
  const welcome = await host.next(m => m.t === "welcome");
  expectOrThrow(JSON.stringify(welcome.state.hints) === JSON.stringify(["ヒント1", "ヒント2"]), "ヒントが届かない");
  expectOrThrow(welcome.state.summary?.[0]?.text === "問いの要点です。", "要点が届かない");
  expectOrThrow(welcome.state.detail === "問いの背景の説明です。", "背景が届かない");
  expectOrThrow(welcome.state.sources?.[0]?.url === "https://example.com/source", "出典が届かない");
  expectOrThrow(welcome.state.terms?.[0]?.term === "用語" && welcome.state.terms[0].definition === "用語の説明", "用語が届かない");
  host.ws.close();

  const tooManyHints = await post({ questions: [{ question: "x", hints: ["あ", "あ", "あ", "あ", "あ", "あ"] }] });
  expectOrThrow(tooManyHints.status === 400, "ヒント数の上限超過が拒否されていない");
  const badTerms = await post({ questions: [{ question: "x", terms: [{ term: "用語" }] }] });
  expectOrThrow(badTerms.status === 400, "説明のない用語が拒否されていない");
  const badSource = await post({ questions: [{ question: "x", sources: [{ title: "出典", url: "javascript:alert(1)" }] }] });
  expectOrThrow(badSource.status === 400, "不正な出典URLが拒否されていない");
  console.log("helpers delivered; over-limit helpers rejected");
}

// 6. 問いは切り詰めずにすべて受け付ける（本流の全問は level2〜4 の合計 749問）
{
  const post = questions => fetch(BASE + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questions, turnstileToken: "test" })
  });
  const total = 749;
  const response = await post(Array.from({ length: total }, (_, i) => ({ question: `問い${i + 1}`, scenario: "" })));
  expectOrThrow(response.ok, `${total}問のルームが作れない`);
  const info = await response.json();
  const host = new RoomSocket(info.code, { label: "host-all" });
  await host.open(); host.listen();
  host.send({ t: "hello", name: "ホスト太郎" , turnstileToken: "test" });
  const welcome = await host.next(m => m.t === "welcome");
  expectOrThrow(welcome.state.total === total, `ルームの問い数が違う: ${welcome.state.total}`);
  host.ws.close();

  const tooMany = await post(Array.from({ length: 1001 }, (_, i) => ({ question: `問い${i + 1}`, scenario: "" })));
  expectOrThrow(tooMany.status === 400, "問い数の上限超過が拒否されていない");
  const tooLarge = await post(Array.from({ length: 250 }, () => ({ question: "問い", scenario: "あ".repeat(3000) })));
  expectOrThrow(tooLarge.status === 400, "合計サイズの上限超過が拒否されていない");
  console.log(`all ${total} questions accepted; over-limit requests rejected`);
}

async function openSocket(code, label) {
  const socket = new RoomSocket(code, { label });
  socket.listen();
  await socket.open();
  return socket;
}

function joinClassroom(socket, name, credentials = {}) {
  socket.mark();
  socket.send({ t: "hello", name, turnstileToken: "test", ...credentials });
  return socket.next(m => m.t === "welcome" || m.t === "error", 12000);
}

function nextState(socket, predicate) {
  return socket.next(m => m.t === "state" && predicate(m.state)).then(m => m.state);
}

// 7. 授業の進行権限と、端末ごとの回答公開・拡大範囲
{
  const info = await makeRoom(undefined, { mode: "classroom" });
  expectOrThrow(info.mode === "classroom" && info.hostUrl === `/host/${info.code}#k=${info.hostKey}` &&
    info.joinUrl === `/r/${info.code}`, "授業用の教師リンクまたは招待リンクが不正");
  const [teacher, privateStudent, publicStudent, invalidTeacher] = await Promise.all(
    ["教師", "児童A", "児童B", "無効な教師キー"].map(label => openSocket(info.code, label))
  );
  const [teacherWelcome, privateWelcome, publicWelcome, invalidWelcome] = await Promise.all([
    joinClassroom(teacher, "教師", { hostKey: info.hostKey }),
    joinClassroom(privateStudent, "児童A"),
    joinClassroom(publicStudent, "児童B"),
    joinClassroom(invalidTeacher, "児童C", { hostKey: "incorrect" })
  ]);
  expectOrThrow(teacherWelcome.state?.role === "teacher" && privateWelcome.state?.role === "student" &&
    invalidWelcome.t === "error" && teacherWelcome.state.studentLimit === 40 &&
    teacherWelcome.state.visibility === "teacher", "授業に入室した端末の初期状態が不正");
  invalidTeacher.close();

  privateStudent.mark();
  privateStudent.send({ t: "start" });
  await privateStudent.next(m => m.t === "error");
  teacher.mark();
  teacher.send({ t: "start" });
  const started = await nextState(teacher, state => state.phase === "active");
  const qIndex = started.qIndex;
  const privateAnswer = "教師にだけ届く回答";
  const editedPrivateAnswer = "編集後も教師だけに届く回答";
  const publicAnswer = "クラスに公開する回答";
  const privateId = privateWelcome.you.id;
  const publicId = publicWelcome.you.id;

  privateStudent.send({ t: "answer", qIndex, visibilityEpoch: started.visibilityEpoch, text: privateAnswer });
  await nextState(teacher, state => state.answers?.some(a => a.text === privateAnswer));
  teacher.send({ t: "spotlight", qIndex, participantId: privateId });
  await nextState(teacher, state => state.spotlightId === privateId);
  teacher.send({ t: "visibility", qIndex, visibility: "class" });
  const classState = await nextState(teacher, state => state.visibility === "class");
  expectOrThrow(classState.spotlightId === null, "公開範囲の変更後も拡大表示が残っている");

  publicStudent.mark();
  publicStudent.send({ t: "answer", qIndex, visibilityEpoch: started.visibilityEpoch, text: "古い設定で送った回答" });
  await publicStudent.next(m => m.t === "error" && m.code === "visibility-changed");
  privateStudent.send({ t: "answer", qIndex, visibilityEpoch: classState.visibilityEpoch, text: editedPrivateAnswer });
  publicStudent.send({ t: "answer", qIndex, visibilityEpoch: classState.visibilityEpoch, text: publicAnswer });
  const collected = await nextState(teacher, state => state.answers?.some(a => a.text === editedPrivateAnswer) &&
    state.answers.some(a => a.text === publicAnswer));
  expectOrThrow(collected.answers.find(a => a.id === privateId)?.visibility === "teacher" &&
    !collected.answers.some(a => a.text === "古い設定で送った回答"), "提出時の公開範囲が守られていない");
  expectOrThrow(!JSON.stringify(privateStudent.messages).includes(publicAnswer), "公開前の回答が参加者に届いた");

  publicStudent.mark();
  publicStudent.send({ t: "reveal", qIndex });
  await publicStudent.next(m => m.t === "error");
  teacher.send({ t: "reveal", qIndex });
  const revealed = await nextState(privateStudent, state => state.revealed);
  expectOrThrow(revealed.answers?.length === 1 && revealed.answers[0].text === publicAnswer,
    "公開対象外の回答が含まれている");
  teacher.send({ t: "spotlight", qIndex, participantId: publicId });
  await Promise.all([
    nextState(privateStudent, state => state.spotlightId === publicId),
    nextState(publicStudent, state => state.spotlightId === publicId)
  ]);
  publicStudent.mark();
  teacher.send({ t: "spotlight", qIndex, participantId: privateId });
  await nextState(teacher, state => state.spotlightId === privateId);
  await nextState(publicStudent, state => state.revealed && state.spotlightId === null);

  const lateStudent = await openSocket(info.code, "途中参加");
  const late = await joinClassroom(lateStudent, "途中参加");
  expectOrThrow(late.state?.qIndex === qIndex && late.state.answers?.[0]?.text === publicAnswer &&
    late.state.spotlightId === null, "途中参加時の公開状態が不正");

  lateStudent.mark();
  teacher.send({ t: "visibility", qIndex, visibility: "teacher" });
  const hidden = await nextState(lateStudent, state => state.visibility === "teacher");
  expectOrThrow(!hidden.answers?.length && hidden.spotlightId === null, "教師のみへの変更で公開表示が消えない");
  lateStudent.mark();
  teacher.send({ t: "visibility", qIndex, visibility: "class" });
  const switchedBack = await nextState(lateStudent, state => state.visibility === "class");
  expectOrThrow(!switchedBack.answers?.length, "切り替え前の回答が再公開された");

  const resumedSocket = await openSocket(info.code, "再接続");
  const resumed = await joinClassroom(resumedSocket, "児童B", { prevId: publicId, token: publicWelcome.you.token });
  expectOrThrow(resumed.you?.id === publicId && resumed.state?.myAnswer === publicAnswer &&
    !resumed.state.answers?.length, "再接続で回答の公開範囲か本人の回答が変わった");
  for (const guest of [publicStudent, lateStudent, resumedSocket]) {
    const received = JSON.stringify(guest.messages);
    expectOrThrow(!received.includes(privateAnswer) && !received.includes(editedPrivateAnswer),
      "教師限定の回答がほかの児童の WebSocket に届いた");
  }

  teacher.send({ t: "advance", qIndex });
  const advanced = await nextState(teacher, state => state.qIndex === qIndex + 1);
  expectOrThrow(!advanced.answers?.length && advanced.spotlightId === null, "次の問いに以前の回答が残っている");
  teacher.mark();
  teacher.send({ t: "reveal", qIndex });
  await teacher.next(m => m.t === "error" && m.code === "stale-question");
  teacher.send({ t: "end" });
  const ended = await nextState(lateStudent, state => state.phase === "ended");
  expectOrThrow(!ended.answers?.length, "終了通知に回答が含まれている");
  const afterEnd = await openSocket(info.code, "終了後");
  await afterEnd.next(m => m.t === "error" && m.message.includes("見つかりません"));
  for (const socket of [teacher, privateStudent, publicStudent, lateStudent, resumedSocket, afterEnd]) socket.close();
  console.log("classroom progress, answer visibility and spotlight ok");
}

// 8. 児童・生徒40名と別枠の教師1名。同時入室と満員時の再接続
{
  const info = await makeRoom(undefined, { mode: "classroom" });
  const students = await Promise.all(Array.from({ length: 41 }, (_, i) => openSocket(info.code, `児童 ${i + 1}`)));
  const admissions = await Promise.all(students.map((socket, i) => joinClassroom(socket, `児童 ${i + 1}`)));
  const admitted = admissions.filter(m => m.t === "welcome");
  expectOrThrow(admitted.length === 40 && admissions.filter(m => m.t === "error").length === 1,
    `同時入室で ${admitted.length} 名の児童が入室した`);

  const teacher = await openSocket(info.code, "満員時の教師");
  const teacherWelcome = await joinClassroom(teacher, "教師", { hostKey: info.hostKey });
  expectOrThrow(teacherWelcome.state?.role === "teacher", "満員時に教師が入室できない");
  const resumedSocket = await openSocket(info.code, "満員時の再接続");
  const first = admitted[0].you;
  const resumed = await joinClassroom(resumedSocket, first.name, { prevId: first.id, token: first.token });
  expectOrThrow(resumed.you?.id === first.id, "満員時に元の参加枠で再接続できない");
  teacher.send({ t: "start" });
  await nextState(resumedSocket, state => state.phase === "active");
  teacher.send({ t: "end" });
  await nextState(resumedSocket, state => state.phase === "ended");
  for (const socket of [...students, teacher, resumedSocket]) socket.close();
  console.log("40 concurrent student admissions and the dedicated teacher seat ok");
}

console.log("ALL FLOW OK");
process.exit(0);
