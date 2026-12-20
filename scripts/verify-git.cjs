// Use real Git resolution, with an isolated local remote in CI and GitHub on demand.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const root = join(__dirname, '..');
const scratch = fs.mkdtempSync(join(tmpdir(), 'cqrs-git-'));
const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, stdio: 'inherit' });
const clients = {
  core: 'EventBus',
  kafka: 'KafkaTransport',
  mqtt: 'MqttTransport',
  nats: 'NatsTransport',
  rabbitmq: 'RabbitMqTransport',
  redis: 'RedisTransport',
};
const names = Object.keys(clients);

function localRepo() {
  const repo = join(scratch, 'packages.git');
  fs.cpSync(join(root, 'git-packages'), repo, { recursive: true });
  run(repo, 'git', 'init', '-q', '-b', 'packages');
  run(repo, 'git', 'add', '-f', '.');
  run(
    repo,
    'git',
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'Git install fixture',
  );
  return 'git+' + pathToFileURL(repo).href;
}

try {
  const url = process.argv.includes('--remote')
    ? 'git+https://github.com/rabelium/nest-cqrs.git'
    : localRepo();
  for (const selection of [...names.map(name => [name]), names]) {
    const target = fs.mkdtempSync(join(scratch, 'consumer-'));
    const deps = {};
    if (selection.includes('core')) {
      for (const dep of ['@nestjs/core', '@nestjs/common', 'reflect-metadata', 'rxjs']) {
        deps[dep] = require(join(root, 'node_modules', dep, 'package.json')).version;
      }
    }
    fs.writeFileSync(
      join(target, 'package.json'),
      JSON.stringify({
        name: 'git-consumer',
        private: true,
        packageManager: require('../package.json').packageManager,
        dependencies: deps,
      }),
    );
    run(
      target,
      process.env.npm_execpath,
      'add',
      ...selection.map(name => url + '#packages&path:/' + name),
    );
    if (selection.length > 1) {
      fs.rmSync(join(target, 'node_modules'), { recursive: true });
      run(target, process.env.npm_execpath, 'install', '--frozen-lockfile', '--ignore-scripts');
    }
    const manifest = JSON.parse(fs.readFileSync(join(target, 'package.json'), 'utf8'));
    for (const name of selection) {
      const expected = require(join(root, 'packages', name, 'package.json'));
      assert.ok(manifest.dependencies[expected.name]?.endsWith('#packages&path:/' + name));
      const folder = join(target, 'node_modules', expected.name);
      const installed = require(join(folder, 'package.json'));
      assert.equal(installed.version, expected.version);
      assert.equal(installed.scripts, undefined);
      assert.equal(installed.devDependencies, undefined);
      assert.equal(typeof require(folder)[clients[name]], 'function');
      for (const file of fs.readdirSync(join(root, 'packages', name, 'dist'))) {
        assert.deepEqual(
          fs.readFileSync(join(folder, 'dist', file)),
          fs.readFileSync(join(root, 'packages', name, 'dist', file)),
        );
      }
    }
    if (selection.length === 1 && selection[0] !== 'core') {
      const lock = fs.readFileSync(join(target, 'pnpm-lock.yaml'), 'utf8');
      assert.ok(!lock.includes('@rabelium/cqrs@'), 'Unexpected core installation');
    }
    if (selection.length > 1) {
      run(
        target,
        process.execPath,
        '--input-type=module',
        '-e',
        `
        import assert from 'node:assert/strict';
        import { EventBus } from '@rabelium/cqrs';
        import { RedisTransport } from '@rabelium/cqrs-redis';
        assert.throws(() => new RedisTransport({ namespace: 'bad.*' }), /namespace/);
        const bus = new EventBus();
        bus.handle('echo', value => value);
        await bus.start();
        try { assert.equal(await bus.execute('echo', 42), 42); }
        finally { await bus.close(); }
      `,
      );
    }
    console.log('Verified pnpm add:', selection.join(', '));
  }
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
