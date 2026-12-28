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
  const access = await fetch(`${BASE}/api/rooms/${info.code}/access`);
  const details = await access.json();
  expectOrThrow(access.ok && details.passwordRequired === false && Object.keys(details).length === 1,
    "通常の対話ルームの入室情報が変わった");
  const a = new RoomSocket(info.code, { label: "A" });
  const b = new RoomSocket(info.code, { label: "B" });
  await Promise.all([a.open(), b.open()]);
  a.listen(); b.listen();
  const wa = await hello(a, "Aさん");
  expectOrThrow(!Object.hasOwn(wa.state, "rosterNumberRequired"), "通常の対話ルームに名簿番号の設定が追加された");

  // ソケットを開いただけの相手は参加者として数えず、1人では開始できない。
  a.mark();
  a.send({ t: "ready" });
  const solo = await a.next(m => m.t === "state" && flags(m.state, wa.you.id)?.lobbyReady);
  expectOrThrow(solo.state.phase === "lobby" && solo.state.participants.length === 1, "参加者1人で始まってしまった");

  const wb = await hello(b, "Bさん");
  expectOrThrow(wb.state.phase === "lobby", "2人目の準備前に始まってしまった");

  // 2人以上、接続中の全員のチェックで始まる。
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

// 2. 確認済みの参加者の切断で進行が止まらない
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

  // Aが確認して切断（タブを閉じる想定）→ Aは確認済みなのでBの確認で終わる
  a.mark();
  a.send({ t: "advance" });
  await a.next(m => m.t === "state" && flags(m.state, wa.you.id)?.nextOk === true);
  a.close();
  await b.next(m => m.t === "state" && flags(m.state, wa.you.id)?.connected === false);
  b.mark();
  b.send({ t: "advance" });
  await b.next(m => m.t === "state" && m.state.phase === "ended");
  console.log("an already-confirmed disconnect does not delay progress");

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
  const b = new RoomSocket(info.code, { label: "B" });
  await Promise.all([a.open(), b.open()]);
  a.listen(); b.listen();
  await hello(a, "Aさん");
  await hello(b, "Bさん");
  a.send({ t: "ready" });
  b.send({ t: "ready" });
  await a.next(m => m.t === "state" && m.state.phase === "active");
  a.send({ t: "answer", text: "A" });
  b.send({ t: "answer", text: "B" });
  await a.next(m => m.t === "state" && m.state.revealed === true);

  // 公開後にCが途中参加 → AとBが確認しても、Cのチェックを待つ。
  const c = new RoomSocket(info.code, { label: "C" });
  await c.open(); c.listen();
  await hello(c, "Cさん");
  a.mark();
  a.send({ t: "advance" });
  b.send({ t: "advance" });
  await sleep(400);
  expectOrThrow(a.latestState().phase === "active", "途中参加者を無視して終わってしまった");

  // どの参加者でも「対話を終える」で対話を終えられる（確認はクライアント側）
  c.send({ t: "end" });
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
  a.close(); b.close(); c.close();
}

// 再読み込みと明示的な退出を区別する。
{
  const info = await makeRoom();
  const a = new RoomSocket(info.code, { label: "A-grace" });
  const b = new RoomSocket(info.code, { label: "B-grace" });
  await Promise.all([a.open(), b.open()]);
  a.listen(); b.listen();
  const wa = await hello(a, "Aさん");
  const wb = await hello(b, "Bさん");
  a.send({ t: "ready" });
  b.send({ t: "ready" });
  await a.next(m => m.t === "state" && m.state.phase === "active");

  a.mark();
  a.send({ t: "answer", text: "Aの意見" });
  await a.next(m => m.t === "state" && flags(m.state, wa.you.id)?.submitted);
  a.mark();
  b.close();
  const waiting = await a.next(m => m.t === "state" && flags(m.state, wb.you.id)?.reconnecting);
  expectOrThrow(!waiting.state.revealed && waiting.state.answers === null, "未回答者の一時切断で回答を公開した");

  const back = new RoomSocket(info.code, { label: "B-grace-back" });
  await back.open(); back.listen();
  const resumed = await hello(back, "Bさん", wb.you.id, wb.you.token);
  expectOrThrow(!resumed.state.revealed && resumed.state.qIndex === 0, "戻った人が元の問いに答えられない");
  a.mark();
  back.send({ t: "answer", text: "再入室して回答" });
  await a.next(m => m.t === "state" && m.state.revealed);
  a.mark();
  a.send({ t: "advance" });
  back.send({ t: "leave" });
  await back.next(m => m.t === "left");
  await a.next(m => m.t === "state" && m.state.phase === "active" && m.state.qIndex === 1);
  console.log("refresh grace and explicit departure ok");

  // 実際のアラームでも、戻らなかった人を待ち続けずに先へ進む。
  const c = new RoomSocket(info.code, { label: "C-timeout" });
  await c.open(); c.listen();
  const wc = await hello(c, "Cさん");
  a.mark();
  a.send({ t: "answer", text: "Aの次の意見" });
  await a.next(m => m.t === "state" && flags(m.state, wa.you.id)?.submitted);
  a.mark();
  c.close();
  const pending = await a.next(m => m.t === "state" && flags(m.state, wc.you.id)?.reconnecting);
  expectOrThrow(!pending.state.revealed, "猶予が切れる前に回答を公開した");
  const afterGrace = await a.next(m => m.t === "state" && m.state.revealed, 30_000);
  expectOrThrow(flags(afterGrace.state, wc.you.id)?.reconnecting === undefined, "猶予が過ぎた人を待ち続けている");
  a.send({ t: "end" });
  await a.next(m => m.t === "state" && m.state.phase === "ended");
  a.close(); back.close();
  console.log("live timer expires the reconnect grace without further user action");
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
    await b.next(m => m.t === "error" && m.code === "already-joined");
    const fresh = await openSocket(info.code, "別の接続");
    const welcome = await hello(fresh, "新規参加", wa.you.id, token);
    expectOrThrow(welcome.you.id !== wa.you.id, "参加者IDだけで引き継げてしまった");
    expectOrThrow(welcome.state.myAnswer === null, "他人の回答を引き継げてしまった");
    fresh.send({ t: "leave" });
    await fresh.next(m => m.t === "left");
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

  // 再接続した A と、元の参加者のままの B だけで進行できる。
  expectOrThrow(flags(againWelcome.state, wb.you.id)?.connected, "Bの接続が別の参加者に変わっている");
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

// 6. 実際の収録数にかかわらず、共有番号の上限までは切り詰めずに受け付ける。
{
  const post = questions => fetch(BASE + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questions, turnstileToken: "test" })
  });
  const total = 2048;
  const response = await post(Array.from({ length: total }, (_, i) => ({ question: `問い${i + 1}`, scenario: "" })));
  expectOrThrow(response.ok, `${total}問のルームが作れない`);
  const info = await response.json();
  const host = new RoomSocket(info.code, { label: "host-all" });
  await host.open(); host.listen();
  host.send({ t: "hello", name: "ホスト太郎" , turnstileToken: "test" });
  const welcome = await host.next(m => m.t === "welcome");
  expectOrThrow(welcome.state.total === total, `ルームの問い数が違う: ${welcome.state.total}`);
  host.ws.close();

  const tooMany = await post(Array.from({ length: total + 1 }, (_, i) => ({ question: `問い${i + 1}`, scenario: "" })));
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

// 7. 授業の進行権限と、生徒・投影画面への回答公開・拡大範囲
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

  const key = teacherWelcome.presentationKey;
  expectOrThrow(typeof key === "string" && key !== info.hostKey && !privateWelcome.presentationKey &&
    !publicWelcome.presentationKey, "投影キーが教師以外に渡されたか、教師キーと共用された");
  const invalidProjection = await openSocket(info.code, "無効な投影リンク");
  invalidProjection.send({ t: "present", key: info.hostKey });
  await invalidProjection.next(m => m.t === "error" && m.code === "invalid-presentation-key");
  const projection = await openSocket(info.code, "投影画面");
  projection.send({ t: "present", key });
  const projectedLobby = await nextState(projection, state => state.phase === "lobby");
  expectOrThrow(Object.keys(projectedLobby).length === 1, "開始前の投影画面に授業データが届いた");
  projection.send({ t: "hello", name: "投影画面", hostKey: info.hostKey });
  projection.send({ t: "start" });

  privateStudent.mark();
  privateStudent.send({ t: "start" });
  await privateStudent.next(m => m.t === "error");
  teacher.mark();
  teacher.send({ t: "start" });
  const started = await nextState(teacher, state => state.phase === "active");
  const projectedQuestion = await nextState(projection, state => state.phase === "active");
  expectOrThrow(projectedQuestion.question === started.question && !projectedQuestion.participants &&
    started.participants.length === 3, "投影画面で問いが同期されないか、参加者情報・参加枠を使用した");
  const qIndex = started.qIndex;
  teacher.mark();
  teacher.send({ t: "classroom-settings", waitForAll: true });
  await nextState(teacher, state => state.waitForAll);
  teacher.send({ t: "reveal", qIndex });
  await teacher.next(message => message.code === "answers-pending");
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
  expectOrThrow(collected.answers.every(a => !a.publishedTo), "公開前の回答に公開実績が付いた");
  expectOrThrow(collected.answers.find(a => a.id === privateId)?.visibility === "teacher" &&
    !collected.answers.some(a => a.text === "古い設定で送った回答"), "提出時の公開範囲が守られていない");
  expectOrThrow(!JSON.stringify(privateStudent.messages).includes(publicAnswer), "公開前の回答が参加者に届いた");
  expectOrThrow(!JSON.stringify(projection.messages).includes(publicAnswer), "公開前の回答が投影画面に届いた");

  publicStudent.mark();
  publicStudent.send({ t: "reveal", qIndex });
  await publicStudent.next(m => m.t === "error");
  teacher.send({ t: "reveal", qIndex });
  const revealed = await nextState(privateStudent, state => state.revealed);
  const projectedReveal = await nextState(projection, state => state.revealed);
  const teacherReveal = await nextState(teacher, state => state.revealed);
  expectOrThrow(teacherReveal.answers.find(a => a.id === publicId)?.publishedTo === "class" &&
    !teacherReveal.answers.find(a => a.id === privateId)?.publishedTo, "公開した回答だけに公開先が記録されていない");
  expectOrThrow(revealed.answers.every(a => !Object.hasOwn(a, "publishedTo")), "教師用の公開実績が生徒に届いた");
  expectOrThrow(!Object.hasOwn(teacherReveal, "teacherGroupMessages"), "グループ討議なしの授業に先生向けの会話履歴が追加された");
  expectOrThrow(projectedReveal.answers.length === 1 && projectedReveal.answers[0].text === publicAnswer &&
    !projectedReveal.answers[0].id, "投影画面の公開回答に不要な情報が含まれた");
  expectOrThrow(revealed.answers?.length === 1 && revealed.answers[0].text === publicAnswer,
    "公開対象外の回答が含まれている");
  teacher.send({ t: "spotlight", qIndex, participantId: publicId });
  await Promise.all([
    nextState(privateStudent, state => state.spotlightId === publicId),
    nextState(publicStudent, state => state.spotlightId === publicId),
    nextState(projection, state => state.spotlight?.text === publicAnswer)
  ]);
  projection.mark();
  publicStudent.mark();
  teacher.send({ t: "spotlight", qIndex, participantId: privateId });
  await nextState(teacher, state => state.spotlightId === privateId);
  await nextState(publicStudent, state => state.revealed && state.spotlightId === null);
  await nextState(projection, state => state.revealed && state.spotlight === null);

  const lateStudent = await openSocket(info.code, "途中参加");
  const late = await joinClassroom(lateStudent, "途中参加");
  expectOrThrow(late.state?.qIndex === qIndex && late.state.answers?.[0]?.text === publicAnswer &&
    late.state.spotlightId === null, "途中参加時の公開状態が不正");

  lateStudent.mark();
  projection.mark();
  teacher.send({ t: "visibility", qIndex, visibility: "teacher" });
  const hidden = await nextState(lateStudent, state => state.visibility === "teacher");
  expectOrThrow(!hidden.answers?.length && hidden.spotlightId === null, "教師のみへの変更で公開表示が消えない");
  await nextState(projection, state => state.revealed && !state.answers.length);
  lateStudent.mark();
  teacher.send({ t: "visibility", qIndex, visibility: "class" });
  const switchedBack = await nextState(lateStudent, state => state.visibility === "class");
  expectOrThrow(!switchedBack.answers?.length, "切り替え前の回答が再公開された");

  const resumedSocket = await openSocket(info.code, "再接続");
  const resumed = await joinClassroom(resumedSocket, "児童B", { prevId: publicId, token: publicWelcome.you.token });
  expectOrThrow(resumed.you?.id === publicId && resumed.state?.myAnswer === publicAnswer &&
    !resumed.state.answers?.length, "再接続で回答の公開範囲か本人の回答が変わった");
  for (const guest of [publicStudent, lateStudent, resumedSocket, projection]) {
    const received = JSON.stringify(guest.messages);
    expectOrThrow(!received.includes(privateAnswer) && !received.includes(editedPrivateAnswer),
      "教師限定の回答がほかの児童の WebSocket に届いた");
  }

  teacher.send({ t: "advance", qIndex });
  const advanced = await nextState(teacher, state => state.qIndex === qIndex + 1);
  await nextState(projection, state => state.qIndex === qIndex + 1 && !state.answers.length);
  expectOrThrow(!advanced.answers?.length && advanced.spotlightId === null, "次の問いに以前の回答が残っている");
  teacher.send({ t: "classroom-answer-history", fromQIndex: qIndex });
  const archivedAnswers = (await teacher.next(message => message.t === "classroom-answer-history")).questions[0].answers;
  const withdrawn = archivedAnswers.find(answer => answer.id === publicId);
  expectOrThrow(withdrawn?.visibility === "teacher" && withdrawn.publishedTo === "class",
    "公開後に非公開に戻した回答の公開実績が履歴に残っていない");
  teacher.mark();
  teacher.send({ t: "reveal", qIndex });
  await teacher.next(m => m.t === "error" && m.code === "stale-question");
  teacher.send({ t: "end" });
  const ended = await nextState(lateStudent, state => state.phase === "ended");
  const projectedEnd = await nextState(projection, state => state.phase === "ended");
  expectOrThrow(Object.keys(projectedEnd).length === 1, "投影の終了通知に授業データが残った");
  expectOrThrow(!ended.answers?.length, "終了通知に回答が含まれている");
  const afterEnd = await openSocket(info.code, "終了後");
  await afterEnd.next(m => m.t === "error" && m.message.includes("見つかりません"));
  for (const socket of [teacher, privateStudent, publicStudent, lateStudent, resumedSocket, afterEnd, projection, invalidProjection]) socket.close();
  console.log("classroom progress, answer visibility, spotlight and read-only presentation ok");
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

// 9. パスワード付き授業での入室、正しい参加者の再接続、教師用リンク
{
  const password = "授業 Class-2026";
  const info = await makeRoom(undefined, { mode: "classroom", password });
  expectOrThrow(info.passwordRequired === true && info.joinUrl === `/r/${info.code}` &&
    !Object.hasOwn(info, "password") && !Object.hasOwn(info, "passwordVerifier"), "招待にパスワード情報が含まれた");
  const access = await fetch(`${BASE}/api/rooms/${info.code}/access`);
  const details = await access.json();
  expectOrThrow(access.ok && details.passwordRequired === true && details.mode === "classroom" &&
    Object.keys(details).length === 2, "入室情報には授業モードとパスワードの要否だけを含める");

  const student = await openSocket(info.code, "パスワード入力");
  const missing = await joinClassroom(student, "生徒");
  const incorrect = await joinClassroom(student, "生徒", { password: "wrong-password" });
  expectOrThrow(missing.code === "password-required" && incorrect.code === "invalid-password", "パスワードなしで入室できた");
  const welcome = await joinClassroom(student, "生徒", { password });
  expectOrThrow(welcome.you?.role === "student" && welcome.state.participants.length === 1 &&
    !Object.hasOwn(welcome.state, "rosterNumberRequired"), "名簿番号なしの授業に有効なパスワードで入室できない");

  const teacher = await openSocket(info.code, "教師");
  const teacherWelcome = await joinClassroom(teacher, "教師", { hostKey: info.hostKey });
  expectOrThrow(teacherWelcome.you?.role === "teacher", "教師用リンクで入室できない");
  const rejoining = await openSocket(info.code, "パスワード付き授業の再接続");
  const resumed = await joinClassroom(rejoining, welcome.you.name, { prevId: welcome.you.id, token: welcome.you.token });
  expectOrThrow(resumed.you?.id === welcome.you.id, "入室済みの生徒が同じ参加枠で再接続できない");

  teacher.send({ t: "end" });
  await nextState(rejoining, state => state.phase === "ended");
  const afterEnd = await fetch(`${BASE}/api/rooms/${info.code}/access`);
  expectOrThrow(afterEnd.status === 404, "終了後に入室情報が残っている");
  for (const socket of [teacher, student, rejoining]) socket.close();
  console.log("password protection, dedicated teacher link and student rejoin ok");
}

// 10. コードで分けるグループと、回答・会話の配信範囲
{
  const prompt = {
    question: "討議用の問い",
    scenario: "討議用の場面",
    hints: ["討議用のヒント"],
    summary: [{ type: "text", text: "討議用の要点" }],
    detail: "討議用の背景",
    sources: [{ title: "討議用の出典", url: "https://example.com/group" }],
    terms: [{ term: "討議用の用語", definition: "用語の説明" }]
  };
  const hidesPrompt = state => Object.keys(prompt).every(key =>
    Array.isArray(state[key]) ? state[key].length === 0 : !state[key]);
  const showsPrompt = state => Object.entries(prompt).every(([key, value]) =>
    JSON.stringify(state[key]) === JSON.stringify(value));
  const info = await makeRoom([prompt, { question: "問い2" }], { mode: "classroom" });
  const teacher = await openSocket(info.code, "グループ授業の教師");
  const teacherWelcome = await joinClassroom(teacher, "教師", { hostKey: info.hostKey });
  const [a, peer, other, late, projection] = await Promise.all(
    ["一班A", "一班B", "二班A", "途中参加", "グループ授業の投影"].map(label => openSocket(info.code, label))
  );
  const aWelcome = await joinClassroom(a, a.label);
  expectOrThrow(showsPrompt(teacherWelcome.state) && hidesPrompt(aWelcome.state),
    "グループ設定前のロビーでの問いの配信範囲が不正");
  teacher.send({ t: "classroom-settings", groupCount: 2, waitForAll: true });
  const configured = await nextState(teacher, state => state.groupCount === 2 && state.waitForAll);
  const [groupOne, groupTwo] = configured.groupCodes;
  expectOrThrow(groupOne !== groupTwo && [groupOne, groupTwo].every(code => code.length === 6), "グループコードが不正");

  const [peerWelcome] = await Promise.all([peer, other].map(socket => joinClassroom(socket, socket.label)));
  expectOrThrow(!peerWelcome.state.groupCodes && peerWelcome.state.group === null, "生徒にグループコードが漏れた");
  projection.send({ t: "present", key: teacherWelcome.presentationKey });
  await nextState(projection, state => state.phase === "lobby");
  other.send({ t: "group-join", code: "!!!!!!" });
  await other.next(message => message.code === "invalid-group-code");
  a.send({ t: "group-join", code: groupOne.toLowerCase() });
  peer.send({ t: "group-join", code: groupOne });
  other.send({ t: "group-join", code: groupTwo });
  const [groupLobby] = await Promise.all([nextState(a, state => state.group === 1), nextState(peer, state => state.group === 1),
    nextState(other, state => state.group === 2)]);
  expectOrThrow(hidesPrompt(groupLobby), "グループ所属後、授業開始前の生徒に問いが届いた");

  teacher.send({ t: "start" });
  const active = await nextState(a, state => state.phase === "active");
  expectOrThrow(showsPrompt(active), "グループ所属済みの生徒に授業開始時の問いが届かない");
  expectOrThrow(active.participants.length === 2 && active.visibility === "group", "生徒に別グループの名簿が届いた");
  const waiting = (await joinClassroom(late, late.label)).state;
  expectOrThrow(waiting.phase === "active" && waiting.group === null && hidesPrompt(waiting),
    "授業開始後、グループ未参加の生徒に問いが届いた");
  const answer = (socket, text) => socket.send({ t: "answer", qIndex: 0, visibilityEpoch: active.visibilityEpoch, text });
  answer(late, "グループ未参加での送信");
  await late.next(message => message.code === "group-required");
  late.send({ t: "group-join", code: groupTwo });
  const joinedGroup = await nextState(late, state => state.group === 2);
  expectOrThrow(joinedGroup.qIndex === waiting.qIndex && showsPrompt(joinedGroup),
    "グループ参加後に表示中の問いが届かない");
  a.send({ t: "group-join", code: groupTwo });
  await a.next(message => message.code === "group-locked");
  a.send({ t: "group-message", id: "early", qIndex: 0, text: "討議開始前" });
  await a.next(message => message.code === "discussion-not-open");
  teacher.mark();
  teacher.send({ t: "group-message", id: "teacher-early", qIndex: 0, group: 1, text: "先生から討議開始前" });
  await teacher.next(message => message.code === "discussion-not-open");
  answer(a, "グループ1だけの回答");
  answer(peer, "グループ1の別の回答");
  answer(other, "グループ2だけの回答");
  const collecting = await nextState(teacher, state => state.answers?.length === 3);
  expectOrThrow(!Object.hasOwn(collecting, "teacherGroupMessages"), "討議開始前の教師に会話履歴が渡った");
  teacher.mark();
  teacher.send({ t: "reveal", qIndex: 0 });
  await teacher.next(message => message.code === "answers-pending");
  answer(late, "");
  await nextState(teacher, state => state.answers?.length === 4);
  teacher.send({ t: "reveal", qIndex: 0 });
  const [one, two, projected, teacherDiscussion] = await Promise.all(
    [a, other, projection, teacher].map(socket => nextState(socket, state => state.revealed))
  );
  expectOrThrow(one.answers.length === 2 && one.answers.every(answer => answer.group === 1) &&
    two.answers.length === 2 && two.answers.every(answer => answer.group === 2) && !projected.answers.length,
  "グループの回答が別のグループか投影画面に届いた");
  expectOrThrow(teacherDiscussion.teacherGroupMessages && !Object.hasOwn(teacherDiscussion, "groupMessages"),
    "教師にグループ別の閲覧用履歴が渡らない");
  expectOrThrow(teacherDiscussion.answers.every(a => a.publishedTo === "group") &&
    one.answers.every(a => !Object.hasOwn(a, "publishedTo")), "グループの公開実績が教師だけに記録されていない");

  // 生徒は別グループ番号を送っても、所属グループにだけ配信される。
  const message = { t: "group-message", id: "message-one", qIndex: 0, group: 2, text: "グループ1だけの会話" };
  const secondMessage = { ...message, id: "message-two", text: "グループ2だけの会話" };
  a.send(message);
  const [peerChat, teacherFirstChat] = await Promise.all([
    nextState(peer, state => state.groupMessages?.[0]?.text === message.text),
    nextState(teacher, state => state.teacherGroupMessages?.[1]?.[0]?.text === message.text)
  ]);
  expectOrThrow(JSON.stringify(teacherFirstChat.teacherGroupMessages[1]) === JSON.stringify(peerChat.groupMessages) &&
    !Object.hasOwn(peerChat.groupMessages[0], "role"), "グループ1の会話か生徒の発言表示が不正");
  other.send(secondMessage);
  const [secondGroupChat, teacherBothChats] = await Promise.all([
    nextState(late, state => state.groupMessages?.[0]?.text === secondMessage.text),
    nextState(teacher, state => state.teacherGroupMessages?.[2]?.[0]?.text === secondMessage.text)
  ]);
  expectOrThrow(JSON.stringify(teacherBothChats.teacherGroupMessages[1]) === JSON.stringify(peerChat.groupMessages) &&
    JSON.stringify(teacherBothChats.teacherGroupMessages[2]) === JSON.stringify(secondGroupChat.groupMessages),
    "先生が両グループの会話を同時に確認できない");
  const invalidTeacherMessage = { ...message, id: "teacher-invalid-group", text: "無効な宛先への先生の会話" };
  for (const group of [undefined, 0, 3, "2"]) {
    teacher.mark();
    teacher.send({ ...invalidTeacherMessage, group });
    await teacher.next(reply => reply.code === "invalid-group");
  }

  const teacherMessage = { ...message, id: "teacher-message", group: 2, text: "先生からグループ2への返信" };
  teacher.mark();
  teacher.send(teacherMessage);
  const [targetChat, teacherChat] = await Promise.all([
    nextState(late, state => state.groupMessages?.some(item => item.id === teacherMessage.id)),
    nextState(teacher, state => state.teacherGroupMessages?.[2]?.some(item => item.id === teacherMessage.id))
  ]);
  await teacher.next(reply => reply.t === "group-message-sent" && reply.id === teacherMessage.id);
  const teacherReply = targetChat.groupMessages.find(item => item.id === teacherMessage.id);
  expectOrThrow(teacherReply.role === "teacher" && teacherReply.authorId === teacherWelcome.you.id &&
    teacherReply.name === teacherWelcome.you.name && teacherReply.text === teacherMessage.text &&
    JSON.stringify(teacherChat.teacherGroupMessages[2]) === JSON.stringify(targetChat.groupMessages),
    "先生の返信が指定したグループへ正しい役割で届かない");

  teacher.mark();
  teacher.send(teacherMessage);
  await teacher.next(reply => reply.t === "group-message-sent" && reply.id === teacherMessage.id);
  a.mark();
  a.send(message);
  await a.next(reply => reply.t === "group-message-sent" && reply.id === message.id);
  const resumed = await openSocket(info.code, "グループへの再入室");
  const again = await joinClassroom(resumed, "一班B", { prevId: peerWelcome.you.id, token: peerWelcome.you.token });
  expectOrThrow(again.state.group === 1 && again.state.groupMessages?.length === 1, "再入室でグループか会話を失った、または二重送信された");

  const resumedTeacher = await openSocket(info.code, "グループ授業の教師の再入室");
  const teacherAgain = await joinClassroom(resumedTeacher, "教師", { hostKey: info.hostKey });
  expectOrThrow(teacherAgain.you?.id === teacherWelcome.you.id &&
    JSON.stringify(teacherAgain.state.teacherGroupMessages) === JSON.stringify(teacherChat.teacherGroupMessages) &&
    teacherAgain.state.teacherGroupMessages[2].filter(item => item.id === teacherMessage.id).length === 1,
    "教師の再入室で会話履歴が変わったか、再送が二重に記録された");

  resumedTeacher.send({ t: "advance", qIndex: 0 });
  const [advanced, teacherAdvanced] = await Promise.all(
    [resumed, resumedTeacher].map(socket => nextState(socket, state => state.qIndex === 1))
  );
  expectOrThrow(advanced.group === 1 && !advanced.groupMessages, "次の問いに以前の会話が残ったかグループを失った");
  expectOrThrow(!Object.hasOwn(teacherAdvanced, "teacherGroupMessages"), "次の問いに先生向けの以前の会話が残った");
  resumed.send({ ...message, id: "stale" });
  await resumed.next(reply => reply.code === "stale-question");
  resumedTeacher.send({ ...teacherMessage, id: "stale-teacher" });
  await resumedTeacher.next(reply => reply.code === "stale-question");
  resumedTeacher.send({ t: "end" });
  await nextState(projection, state => state.phase === "ended");
  for (const socket of [a, peer, other, late, projection, resumed]) {
    expectOrThrow(!socket.messages.some(reply => reply.state && Object.hasOwn(reply.state, "teacherGroupMessages")),
      "先生向けの会話履歴が生徒か投影画面に届いた");
    expectOrThrow(!JSON.stringify(socket.messages).includes(invalidTeacherMessage.text), "無効な宛先の会話が配信された");
  }
  expectOrThrow(!projection.messages.some(reply => reply.state && Object.hasOwn(reply.state, "groupMessages")),
    "投影画面にグループの会話履歴が届いた");
  for (const socket of [other, late, projection]) {
    const received = JSON.stringify(socket.messages);
    expectOrThrow(!received.includes(message.text), "グループ1の会話が他グループか投影画面に届いた");
    expectOrThrow(!received.includes(groupOne) && !received.includes("グループ1だけの回答"),
      "グループ外にグループコードか回答が漏れた");
  }
  for (const socket of [a, peer, resumed, projection]) {
    const received = JSON.stringify(socket.messages);
    expectOrThrow(!received.includes(secondMessage.text) && !received.includes(teacherMessage.text),
      "グループ2の会話か先生の返信が他グループか投影画面に届いた");
  }
  for (const socket of [teacher, a, peer, other, late, projection, resumed, resumedTeacher]) socket.close();
  console.log("group codes, submission gate, scoped chat, teacher replies, rejoin and question cleanup ok");
}

// 11. 名簿番号つきの授業での入室、教師だけへの共有、再接続
{
  const info = await makeRoom(undefined, { mode: "classroom", rosterNumberRequired: true });
  expectOrThrow(info.rosterNumberRequired === true, "授業作成時に名簿番号の要否が確認できない");
  const access = await fetch(`${BASE}/api/rooms/${info.code}/access`);
  const details = await access.json();
  expectOrThrow(access.ok && details.mode === "classroom" && details.rosterNumberRequired === true,
    "入室前に名簿番号の要否が確認できない");

  const teacher = await openSocket(info.code, "名簿授業の教師");
  const teacherWelcome = await joinClassroom(teacher, "教師", { hostKey: info.hostKey });
  expectOrThrow(teacherWelcome.you?.role === "teacher" && teacherWelcome.state.rosterNumberRequired === true &&
    !Object.hasOwn(flags(teacherWelcome.state, teacherWelcome.you.id), "rosterNumber"),
    "教師が名簿番号なしで入室できない");

  const students = await Promise.all(["児童A", "児童B", "児童C"].map(label => openSocket(info.code, label)));
  for (const rosterNumber of [undefined, 0, 1000, 3.5, "12a"]) {
    const rejected = await joinClassroom(students[0], students[0].label, { rosterNumber });
    expectOrThrow(rejected.t === "error" && rejected.code === "invalid-roster-number",
      `未入力または無効な名簿番号で入室できた: ${JSON.stringify(rosterNumber)}`);
  }
  const admissions = await Promise.all([1, "12", "９９９"].map((rosterNumber, i) =>
    joinClassroom(students[i], students[i].label, { rosterNumber })
  ));
  expectOrThrow(admissions.every(reply => reply.you?.role === "student" && reply.state.rosterNumberRequired === true),
    "数値・半角・全角の有効な名簿番号で入室できない");
  const roster = await nextState(teacher, state => state.participants.length === admissions.length + 1);
  expectOrThrow(admissions.every((reply, i) => flags(roster, reply.you.id)?.rosterNumber === [1, 12, 999][i]),
    "教師の参加者リストに正規化した名簿番号が届かない");
  const original = admissions[0].you;
  const renamed = "児童A（表示名を修正）";
  teacher.send({ t: "rename-participant", participantId: original.id, name: renamed });
  await teacher.next(m => m.t === "participant-moderated" && m.action === "rename" && m.participantId === original.id);
  await nextState(students[0], state => flags(state, original.id)?.name === renamed);

  const projection = await openSocket(info.code, "名簿授業の投影");
  projection.send({ t: "present", key: teacherWelcome.presentationKey });
  await nextState(projection, state => state.phase === "lobby");
  teacher.send({ t: "start" });
  const { qIndex } = await nextState(teacher, state => state.phase === "active");
  teacher.send({ t: "visibility", qIndex, visibility: "class" });
  const { visibilityEpoch } = await nextState(teacher, state => state.visibility === "class");
  const answer = "クラスに公開する回答（名簿番号なし）";
  students[0].send({ t: "answer", qIndex, visibilityEpoch, text: answer });
  await nextState(teacher, state => state.answers?.some(item => item.text === answer));
  teacher.send({ t: "reveal", qIndex });
  const [teacherReveal] = await Promise.all([teacher, students[1], projection].map(socket =>
    nextState(socket, state => state.revealed && state.answers?.some(item => item.text === answer))
  ));
  expectOrThrow(teacherReveal.answers.every(item => !Object.hasOwn(item, "rosterNumber")),
    "教師の回答データに名簿番号が含まれた");

  const rejoining = await openSocket(info.code, "名簿番号なしで再接続");
  teacher.mark();
  const resumed = await joinClassroom(rejoining, original.name, { prevId: original.id, token: original.token });
  expectOrThrow(resumed.you?.id === original.id && resumed.you.name === renamed,
    "入室済みの生徒の再接続で教師が更新した名前を引き継げない");
  const resumedRoster = await nextState(teacher, state => flags(state, original.id)?.connected === true);
  expectOrThrow(flags(resumedRoster, original.id).rosterNumber === 1, "再接続で元の名簿番号を失った");

  teacher.send({ t: "advance", qIndex });
  await nextState(teacher, state => state.qIndex === qIndex + 1 && state.answers.length === 0);
  teacher.send({ t: "remove-participant", participantId: original.id });
  await rejoining.next(m => m.t === "removed");
  await teacher.next(m => m.t === "participant-moderated" && m.action === "remove" && m.participantId === original.id);
  const afterRemoval = await nextState(teacher, state => state.qIndex === qIndex + 1 && !flags(state, original.id));
  const { admissionCode } = afterRemoval;
  expectOrThrow(admissionCode?.length === 8, "先生に個別の入室コードが届かない");

  const retry = await openSocket(info.code, "強制退室後の再接続");
  retry.send({ t: "hello", name: renamed, prevId: original.id, token: original.token, turnstileToken: "test" });
  await retry.next(m => m.t === "removed");

  const requirements = await (await fetch(`${BASE}/api/rooms/${info.code}/access`)).json();
  expectOrThrow(requirements.admissionCodeRequired === true && !JSON.stringify(requirements).includes(admissionCode),
    "入室コードの要否か公開範囲が不正");
  const fresh = await openSocket(info.code, "別の名前で新規入室");
  const denied = await joinClassroom(fresh, fresh.label, { rosterNumber: 47 });
  expectOrThrow(denied.code === "admission-required", "強制退出後に新しい端末で無断入室できた");
  const admitted = await joinClassroom(fresh, fresh.label, { rosterNumber: 47, admissionCode });
  expectOrThrow(admitted.you?.role === "student", "先生が許可した新規参加者が入室できない");
  await nextState(teacher, state => state.admissionCode && state.admissionCode !== admissionCode);
  const replay = await openSocket(info.code, "使用済みコードでの新規入室");
  const reused = await joinClassroom(replay, replay.label, { rosterNumber: 48, admissionCode });
  expectOrThrow(reused.code === "admission-required", "個別の入室コードを再利用できた");
  const unaffected = await openSocket(info.code, "別の生徒の再接続");
  const peer = admissions[2].you;
  const welcome = await joinClassroom(unaffected, peer.name, { prevId: peer.id, token: peer.token });
  expectOrThrow(welcome.you?.id === peer.id, "他の生徒の再接続が制限された");

  teacher.send({ t: "classroom-answer-history", fromQIndex: qIndex });
  const history = await teacher.next(m => m.t === "classroom-answer-history");
  const archived = history.questions[0]?.answers[0];
  expectOrThrow(history.nextQIndex === qIndex + 1 && archived?.text === answer &&
    archived.name === renamed && archived.rosterNumber === 1,
    "前の問いの回答、変更後の名前、名簿番号を教師が確認できない");
  students[1].send({ t: "classroom-answer-history", fromQIndex: qIndex });
  await students[1].next(m => m.t === "error" && m.code === "teacher-only");

  teacher.send({ t: "end" });
  await Promise.all([students[1], projection].map(socket => nextState(socket, state => state.phase === "ended")));
  for (const socket of [...students, rejoining, retry, projection, fresh, replay, unaffected]) {
    expectOrThrow(!JSON.stringify(socket.messages).includes('"admissionCode"'), "個別の入室コードが漏れた");
    expectOrThrow(!socket.messages.some(m => m.t === "classroom-answer-history") &&
      !JSON.stringify(socket.messages).includes('"rosterNumber"'), "回答履歴か名簿番号が生徒か投影画面に届いた");
  }
  for (const socket of [teacher, ...students, rejoining, retry, projection, fresh, replay, unaffected]) socket.close();
  console.log("roster number, rename, removal, single-use admission, reconnect and private answer history ok");
}

// 開いただけのソケットはメッセージが届かなくても期限が切れる。認証済みの接続は残す。
{
  const info = await makeRoom();
  const member = await openSocket(info.code, "参加者");
  await hello(member, "確認用");
  const pending = await openSocket(info.code, "認証待ち");
  await pending.next(m => m.t === "error" && m.code === "admission-timeout", 25000);
  // ローカルの中継では Close 受信後も TCP 切断まで CLOSING が続く場合がある。
  for (let i = 0; i < 20 && pending.ws.readyState === WebSocket.OPEN; i++) await sleep(50);
  expectOrThrow(pending.ws.readyState === WebSocket.CLOSING || pending.ws.readyState === WebSocket.CLOSED,
    "期限を過ぎた認証待ちのソケットが開いたままになっている");
  member.send({ t: "ping" });
  await member.next(m => m.t === "pong");
  member.send({ t: "end" });
  await nextState(member, state => state.phase === "ended");
  member.close();
  console.log("idle admission deadline and authenticated connection isolation ok");
}

console.log("ALL FLOW OK");
process.exit(0);
