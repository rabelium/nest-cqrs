const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { join } = require('node:path');
const { createInterface } = require('node:readline');

test(
  'four independent Nest processes complete a Redis request via the same main.js',
  { skip: !process.env.REDIS_URL, timeout: 25000 },
  async t => {
    const ns = 'demo_' + randomUUID();
    const children = [];
    t.after(async () => {
      await Promise.all(
        children.map(async child => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          const exit = once(child, 'exit');
          child.kill('SIGTERM');
          const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
          try {
            await exit;
          } finally {
            clearTimeout(timer);
          }
        }),
      );
    });
    const start = async role => {
      const child = spawn(process.execPath, [join(__dirname, '../examples/dist/main.js')], {
        env: { ...process.env, CQRS_NAMESPACE: ns, APP_ROLE: role },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      children.push(child);
      const lines = createInterface({ input: child.stdout });
      const result = await lines[Symbol.asyncIterator]().next();
      assert.equal(result.done, false, role + ' exited before sending a result');
      return result.value;
    };
    await Promise.all(
      ['application', 'domain', 'infrastructure'].map(async role => {
        assert.equal(await start(role), 'ready ' + role);
      }),
    );
    assert.deepEqual(JSON.parse(await start('presentation')), { id: 'demo-1', name: 'Ada' });
  },
);
