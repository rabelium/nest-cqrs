// Validate the actual published shape in a consumer outside this workspace.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rabelium-check-'));
const run = (cwd, ...args) =>
  execFileSync(process.env.npm_execpath, args, { cwd, stdio: 'inherit' });
try {
  const files = {};
  const packages = fs
    .readdirSync(path.join(root, 'packages'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();
  const version = require('../packages/core/package.json').version;
  for (const name of packages) {
    const folder = path.join(root, 'packages', name);
    const pkg = require(path.join(folder, 'package.json'));
    if (
      pkg.version !== version ||
      (name !== 'core' && pkg.peerDependencies['@rabelium/cqrs'] !== '^' + version)
    )
      throw Error('Mismatched version in ' + name);
    run(folder, 'pack', '--pack-destination', tmp);
    const archive = path.join(
      tmp,
      pkg.name.slice(1).replace('/', '-') + '-' + pkg.version + '.tgz',
    );
    const contents = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n');
    for (const entry of [
      'package/dist/index.js',
      'package/dist/index.d.ts',
      'package/LICENSE',
      'package/README.md',
    ]) {
      if (!contents.includes(entry)) throw Error('Missing ' + entry + ' in ' + name);
    }
    if (contents.some(x => x.startsWith('package/src/'))) throw Error('Unexpected src in ' + name);
    files[name] = 'file:./' + path.basename(archive);
  }
  const peers = Object.fromEntries(
    ['@nestjs/core', '@nestjs/common', 'reflect-metadata', 'rxjs', '@types/node'].map(name => [
      name,
      require(path.join(root, 'node_modules', name, 'package.json')).version,
    ]),
  );
  const clients = {
    core: [null, 'EventBus'],
    redis: ['ioredis', 'RedisTransport'],
    nats: ['@nats-io/transport-node', 'NatsTransport'],
    mqtt: ['mqtt', 'MqttTransport'],
    rabbitmq: ['amqplib', 'RabbitMqTransport'],
    kafka: ['kafkajs', 'KafkaTransport'],
  };
  require('node:assert/strict').deepEqual(packages, Object.keys(clients).sort());
  const legacy = { nest10: '^10.4.0', nest11: '^11.2.0' };
  for (const adapter of [...Object.keys(clients), ...Object.keys(legacy)]) {
    const [driverName, exportName] = clients[adapter] ?? clients.core;
    const packageName = !driverName ? '@rabelium/cqrs' : '@rabelium/cqrs-' + adapter;
    const target = path.join(tmp, adapter);
    fs.mkdirSync(target);
    const deps = {
      ...peers,
      '@rabelium/cqrs': files.core,
      [packageName]: files[adapter] ?? files.core,
      ...(legacy[adapter]
        ? { '@nestjs/core': legacy[adapter], '@nestjs/common': legacy[adapter] }
        : {}),
    };
    for (const [name, value] of Object.entries(deps))
      deps[name] = value.replace('file:./', 'file:../');
    fs.writeFileSync(
      path.join(target, 'package.json'),
      JSON.stringify({ name: 'cqrs-isolation-test', private: true, dependencies: deps }),
    );
    run(target, 'install', '--prod', '--ignore-scripts', '--config.auto-install-peers=false');
    const lock = fs.readFileSync(path.join(target, 'pnpm-lock.yaml'), 'utf8');
    for (const driver of ['amqplib', 'kafkajs', 'mqtt', '@nats-io/transport-node', 'ioredis']) {
      if (lock.includes(driver + '@') !== (driverName === driver))
        throw Error('Unexpected graph for ' + driver);
    }
    const check = `
      import { EventBus, CqrsModule, QueryHandler, type Message } from '@rabelium/cqrs';
      import { ${exportName} as TestedExport } from '${packageName}';
      import { NestFactory } from '@nestjs/core';
      import { Module } from '@nestjs/common';
      import { strict as assert } from 'node:assert';
      class Service {
        @QueryHandler('ping')
        ping() { return 'pong'; }
      }
      @Module({imports: [CqrsModule.forRoot()], providers: [Service]})
      class Root {}
      async function main() {
        assert.equal(typeof TestedExport, 'function');
        const app = await NestFactory.createApplicationContext(Root, { logger: false, abortOnError: false });
        try {
          const bus = app.get<EventBus<{ping: Message<void, string>}>>(EventBus);
          const reply: string = await bus.execute('ping');
          assert.equal(reply, 'pong');
        } finally {
          await app.close();
        }
      }
      main().catch(error => { console.error(error); process.exitCode = 1; });
    `;
    for (const source of ['check.cts', 'check.mts'])
      fs.writeFileSync(path.join(target, source), check);
    const exec = (...args) =>
      execFileSync(process.execPath, args, { cwd: target, stdio: 'inherit' });
    exec(
      path.join(path.dirname(require.resolve('@typescript/native/package.json')), 'bin/tsc'),
      '--strict',
      '--module',
      'NodeNext',
      '--types',
      'node',
      '--target',
      'ES2022',
      '--experimentalDecorators',
      '--emitDecoratorMetadata',
      '--lib',
      driverName === 'mqtt' ? 'ES2022,DOM' : 'ES2022',
      'check.cts',
      'check.mts',
    );
    exec('check.cjs');
    exec('check.mjs');
  }
  console.log(
    'Verified all six tarballs with Nest 12 and core with Nest 10 and 11 in CommonJS and ESM.',
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
