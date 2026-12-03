import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PNG } from 'pngjs';
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import levels from 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js';
import { main, parseOptions } from '../src/cli.mjs';
import { resolvePlatform } from '../src/app.mjs';

const cliPath = new URL('../bin/doubao.mjs', import.meta.url);

test('web aliases share Headless login, credentials and HTTPS session requests', async t => {
  const config = fs.mkdtempSync(path.join(os.tmpdir(), 'doubao-web-alias-'));
  const keys = ['DOUBAO_CLI_CONFIG_DIR', 'DOUBAO_CLI_DISABLE_AUTO_UPDATE', 'DOUBAO_HEADLESS_COOKIE'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.DOUBAO_CLI_CONFIG_DIR = config;
  process.env.DOUBAO_CLI_DISABLE_AUTO_UPDATE = '1';
  delete process.env.DOUBAO_HEADLESS_COOKIE;
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(config, { recursive: true, force: true });
  });
  const cookieFile = path.join(config, 'fixture-cookie.txt');
  fs.writeFileSync(cookieFile, 'sessionid=fixture-session', { mode: 0o600 });
  const accountId = '123456789012345678', conversationId = '38439138239851266';
  const output = [], requests = [];
  t.mock.method(console, 'log', value => output.push(JSON.parse(value)));
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://www.doubao.com');
    requests.push(url.pathname);
    if (url.pathname === '/passport/account/info/v2/') return Response.json({ data: { user_id_str: accountId } });
    assert.equal(url.pathname, '/im/conversation/batch_get');
    assert.deepEqual(JSON.parse(init.body).uplink_body.batch_get_conv_info_uplink_body.conversation_id, [conversationId]);
    return Response.json({ status_code: 0, downlink_body: { batch_get_conv_info_downlink_body: {
      conversation_info_list: [{ conversation_id: conversationId, messages: [] }],
    } } });
  });
  await main(['web', 'login', '--profile', 'alias', '--cookie-file', cookieFile, '--json']);
  await main(['--platform', 'web', 'sessions', 'read', conversationId, '--profile', 'alias', '--json']);
  await main(['headless', 'status', '--profile', 'alias', '--json']);
  assert.ok(output.every(result => result.platform === 'headless'));
  assert.equal(output[0].loggedIn, true);
  assert.equal(output[0].browserRequired, false);
  assert.equal(output[1].conversationId, conversationId);
  assert.equal(output[2].accountId, accountId);
  assert.equal(output[2].loggedIn, true);
  assert.equal(requests.filter(route => route === '/im/conversation/batch_get').length, 1);
  assert.equal(fs.existsSync(path.join(config, 'web-browser')), false);
});

test('terminal login renders the Passport-issued QR instead of its separate index URL', t =>
  assertTerminalQrLogin(t, -1, 123));

test('terminal login preserves all 53 modules of a Passport QR scaled to 123 pixels', t =>
  assertTerminalQrLogin(t, 9, 123));

async function assertTerminalQrLogin(t, version, inkWidth) {
  const config = fs.mkdtempSync(path.join(os.tmpdir(), 'doubao-native-qr-'));
  const keys = ['DOUBAO_CLI_CONFIG_DIR', 'DOUBAO_CLI_DISABLE_AUTO_UPDATE', 'DOUBAO_HEADLESS_COOKIE'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.DOUBAO_CLI_CONFIG_DIR = config;
  process.env.DOUBAO_CLI_DISABLE_AUTO_UPDATE = '1';
  delete process.env.DOUBAO_HEADLESS_COOKIE;
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(config, { recursive: true, force: true });
  });

  const qr = new QRCode(version, levels.L);
  qr.addData('https://qr.example.invalid/native-passport-image');
  qr.make();
  const size = qr.getModuleCount();
  const image = new PNG({ width: inkWidth + 4, height: inkWidth + 4 });
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const dark = qr.modules[Math.floor((y - 2) * size / inkWidth)]?.[Math.floor((x - 2) * size / inkWidth)];
      const pixel = (y * image.width + x) * 4;
      image.data.fill(dark ? 0 : 255, pixel, pixel + 3);
      image.data[pixel + 3] = 255;
    }
  }
  const png = `data:image/png;base64,${PNG.sync.write(image).toString('base64')}`;
  const output = [], terminal = [];
  const accountId = '123456789012345678';
  t.mock.method(console, 'log', value => output.push(JSON.parse(value)));
  t.mock.method(console, 'error', value => terminal.push(value));
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://www.doubao.com');
    assert.equal(init.method, 'GET');
    if (url.pathname === '/') return new Response('<html></html>');
    if (url.pathname === '/passport/web/get_qrcode/') return Response.json({ data: {
      qrcode: png, qrcode_index_url: 'https://www.doubao.com/scan', token: 'qr-fixture',
    } });
    if (url.pathname === '/passport/web/check_qrconnect/') return Response.json({ data: { status: 'confirmed' } });
    assert.equal(url.pathname, '/passport/account/info/v2/');
    return Response.json({ data: { user_id_str: accountId } });
  });
  await main(['headless', 'login', '--json']);
  await main(['headless', 'status', '--json']);
  assert.equal(output[0].loggedIn, true);
  assert.equal(output[1].accountId, accountId);
  const rendered = terminal[1].replace(/\x1b\[[0-9;]*m/gu, '').split('\n');
  assert.equal(rendered.length, Math.ceil((size + 8) / 2));
  assert.ok(rendered.every(row => row.length === size + 8));
  const actual = qr.modules.map((row, y) => row.map((_, x) =>
    (y % 2 === 0 ? '▀█' : '▄█').includes(rendered[Math.floor((y + 4) / 2)][x + 4])));
  assert.deepEqual(actual, qr.modules);
}

test('resolves headless without probing or requiring an installed app', () => {
  const app = resolvePlatform('headless', {}, () => assert.fail('headless resolution must not inspect installed apps'));
  assert.deepEqual(app, {
    id: 'headless', platform: 'headless', name: 'Doubao Headless',
    appPath: null, dataDir: null, endpoint: 'https://www.doubao.com',
  });
});

test('headless namespace and platform selector share the same command options', () => {
  const operations = [
    ['login', '--cookie-file', '/tmp/cookies.json'],
    ['logout'], ['status'], ['capabilities'], ['models'], ['update'],
    ['sessions', 'list'], ['sessions', 'read', '38439138239851266'],
    ['sessions', 'create', '--mode', 'work', '--wait', '--', 'literal', '--model'],
    ['sessions', 'send', '38439138239851266', 'hello', '--wait'],
    ...['status', 'wait', 'stop'].map(action => ['sessions', action, '38439138239851266']),
  ];
  for (const operation of operations) {
    const timed = ['login', 'status', 'models'].includes(operation[0]) || operation[0] === 'sessions';
    const flags = timed ? ['--json', '--timeout', '4'] : ['--json'];
    assert.deepEqual(
      parseOptions(['headless', ...flags, ...operation]),
      parseOptions(['--platform', 'headless', ...flags, ...operation]),
    );
  }
  const created = parseOptions(['headless', 'sessions', 'create', '--mode', 'chat', 'hello']);
  assert.equal(created.mode, 'chat');
  assert.deepEqual(created.args, ['sessions', 'create', 'hello']);
});

test('headless login cookie paths and literal message text parse without changing the payload', () => {
  const login = parseOptions(['headless', 'login', '--cookie-file', '/private/session.json', '--timeout', '8', '--json']);
  assert.equal(login.cookieFile, '/private/session.json');
  assert.equal(login.timeoutMs, 8000);
  const message = parseOptions(['headless', 'sessions', 'create', '--', 'help', '--help', 'web']);
  assert.equal(message.helpPath, undefined);
  assert.deepEqual(message.args, ['sessions', 'create', 'help', '--help', 'web']);
});

test('headless rejects conflicting selectors, desktop selection, and misplaced headless options', () => {
  for (const selector of [['--platform', 'work'], ['--platform', 'doubao']]) {
    assert.throws(() => parseOptions(['headless', ...selector, 'status']), /conflicts/u);
  }
  assert.equal(parseOptions(['headless', '--platform', 'web', 'status']).platform, 'headless');
  assert.equal(parseOptions(['web', '--platform', 'headless', 'status']).platform, 'headless');
  assert.throws(() => parseOptions(['headless', '--app', 'doubao', 'status']), /conflicts/u);
  assert.throws(() => parseOptions(['--platform', 'headless', '--app', 'work', 'status']), /different backends/u);
  assert.throws(() => parseOptions(['headless', 'status', '--target', '123']), /--target is not supported/u);
  assert.throws(() => parseOptions(['headless', 'sessions', 'read', '38439138239851266', '--mode', 'chat']), /--mode requires/u);
  assert.throws(() => parseOptions(['headless', 'status', '--cookie-file', '/tmp/cookies.json']), /requires doubao headless login/u);
});

test('headless scoped help documents account login and has no browser or desktop controls', () => {
  for (const args of [['headless'], ['headless', 'help'], ['headless', 'sessions', 'create', '--help'], ['--platform', 'headless', 'help']]) {
    const result = spawnSync(process.execPath, [cliPath.pathname, ...args], {
      encoding: 'utf8', timeout: 3000,
      env: { ...process.env, DOUBAO_CLI_DISABLE_AUTO_UPDATE: '1', DOUBAO_DATA_DIR: '/missing-headless-profile' },
    });
    assert.equal(result.status, 0, result.stderr);
    if (args.includes('create')) {
      assert.match(result.stdout, /doubao headless sessions create/u);
    } else {
      assert.match(result.stdout, /doubao headless login/u);
      assert.match(result.stdout, /scan the terminal QR code/u);
      assert.match(result.stdout, /No installed browser or local Doubao app is required/u);
      assert.match(result.stdout, /Local tasks use Node\.js processes/u);
      assert.match(result.stdout, /doubao headless mcp register/u);
    }
    assert.doesNotMatch(result.stdout, /CDP|--app/u);
    if (args.includes('create')) assert.match(result.stdout, /--mode chat\|work/u);
  }
});

test('Linux commands and help default to headless routing', async t => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...original, value: 'linux' });
  const output = [];
  t.mock.method(console, 'log', value => output.push(value));
  try {
    const parsed = parseOptions(['sessions', 'create', 'hello', '--mode', 'work']);
    assert.equal(parsed.platform, undefined);
    assert.equal(parsed.mode, 'work');
    assert.deepEqual(parsed.args, ['sessions', 'create', 'hello']);
    await main(['sessions', 'create', '--help']);
    assert.match(output[0], /doubao headless sessions create/u);
    assert.doesNotMatch(output[0], /doubao sessions create/u);
    assert.match(output[0], /--profile <name>/u);
  } finally {
    t.mock.restoreAll();
    Object.defineProperty(process, 'platform', original);
  }
});
