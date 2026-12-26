import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { makeProject } from './helpers.mjs';
import { startGui } from './gui.mjs';
import { closeAll } from './server.mjs';

after(closeAll);

// ブラウザは、数本の接続を同時に開き、使い終わってもしばらく閉じない。
// スレッドを使い回す作りでは、空いたスレッドの数より1本多く来たときに、1本が待たされることがある。毎回1本ずつ増やして、その瞬間を作る。
test('同時に開いた接続のすべてに、ほかの接続が閉じるのを待たずに返す', async () => {
  const { base } = await startGui(makeProject());
  const port = Number(new URL(base).port);
  const open = () => {
    const socket = connect(port, '127.0.0.1', () => socket.write(`GET /app.js HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`));
    const answered = new Promise((ok) => {
      const timer = setTimeout(() => ok(false), 5000);
      const done = (yes) => { clearTimeout(timer); ok(yes); };
      socket.once('data', (d) => done(String(d).startsWith('HTTP/1.1 200'))).on('error', () => done(false));
    });
    return { socket, answered };
  };
  for (let count = 5; count <= 120; count++) {
    const opened = Array.from({ length: count }, open);
    const answered = await Promise.all(opened.map((o) => o.answered));
    for (const o of opened) o.socket.destroy();
    assert.ok(answered.every(Boolean), `${count} 本を同時に開くと、返さない接続があった`);
    await new Promise((ok) => setTimeout(ok, 10));
  }
});
