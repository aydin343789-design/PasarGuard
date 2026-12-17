// تست یکپارچه: کلاینت MQTT خود برنامه روی یک بروکر محلی + لایه‌ی تکه‌های نزدیک + اعتبارسنجی فریم‌ها
import { Aedes } from 'aedes';
import { createServer } from 'aedes-server-factory';
(globalThis as any).window = globalThis;
import { PublicMqttRelay } from '../src/core/mqttRelay';
import { FrameAssembler, splitFrame } from '../src/core/frameChunks';
import { sanitizeRemoteFrame } from '../src/core/transport';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (name: string, cond: boolean) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) ok = false; };

(async () => {
  const aedes: any = await (Aedes as any).createBroker?.() ?? new (Aedes as any)();
  const server = createServer(aedes, { ws: true });
  await new Promise<void>((r) => server.listen(18883, r));
  const url = 'ws://127.0.0.1:18883';
  const mk = (subs: string[], sink: string[]) => {
    const c = new PublicMqttRelay({ onStatus: () => {}, onMessage: (t, p) => sink.push(t + '|' + p.length) }, url);
    c.setSubscriptions(subs); c.connect(); return c;
  };

  const gotA: string[] = [];
  const A = mk(['gereh/v2/dm/aaaa/+'], gotA);
  const B = mk([], []);
  await sleep(2000);
  const big = 'GEREH1:' + 'x'.repeat(150_000);
  B.publish('gereh/v2/dm/aaaa/env1', 'GEREH1:hello', true);
  B.publish('gereh/v2/dm/aaaa/env2', big, true);
  B.publish('gereh/v2/dm/other/env3', 'GEREH1:no', true);
  await sleep(700);
  check('live delivery of small + 150KB message', gotA.length === 2 && gotA.some((x) => x.endsWith('|150007')));
  check('other mailbox not leaked', !gotA.some((x) => x.includes('/other/')));

  // گیرنده‌ی آفلاین بعداً وصل می‌شود: هر دو پیام retained باید برسد
  const gotC: string[] = [];
  const C = mk(['gereh/v2/dm/aaaa/+'], gotC);
  await sleep(1500);
  check('offline receiver gets ALL missed messages', gotC.length === 2);

  // گیرنده بعد از تحویل، نسخه‌ی retained را پاک می‌کند
  C.publish('gereh/v2/dm/aaaa/env1', '', true);
  C.publish('gereh/v2/dm/aaaa/env2', '', true);
  await sleep(500);
  const gotD: string[] = [];
  const D = mk(['gereh/v2/dm/aaaa/+'], gotD);
  await sleep(1500);
  check('cleared messages are not redelivered', gotD.filter((x) => !x.endsWith('|0')).length === 0);
  [A, B, C, D].forEach((x) => x.close());
  server.close();

  const frame = JSON.stringify({ kind: 'envelope', wire: 'z'.repeat(95_000) });
  const pieces = splitFrame(frame, 'abc');
  check('nearby pieces fit 32KB', pieces.every((p) => Buffer.byteLength(p) < 32000));
  const asm = new FrameAssembler(); let out: string | null = null;
  for (const p of [...pieces].reverse()) { const r = asm.push(p); if (r) out = r; }
  check('nearby frame reassembled out of order', out === frame);
  check('garbage piece ignored', new FrameAssembler().push('{"p":1}') === null);
  check('sanitize rejects bad presence', sanitizeRemoteFrame({ kind: 'presence', card: {} }) === null);
  check('sanitize rejects huge wire', sanitizeRemoteFrame({ kind: 'envelope', fromTabId: 'a', envelopeId: 'e', mailboxTag: 't', wire: 'x'.repeat(32 * 1024 * 1024 + 1) }) === null);
  check('sanitize accepts good envelope', sanitizeRemoteFrame({ kind: 'envelope', fromTabId: 'a', envelopeId: 'e', mailboxTag: 't', wire: 'GEREH1:x' })?.kind === 'envelope');

  console.log(ok ? 'ALL PASS' : 'SOME FAILED');
  process.exit(ok ? 0 : 1);
})();
