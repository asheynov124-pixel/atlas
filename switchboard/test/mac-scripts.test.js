// The Mac scripts, run in a folder of their own with stand-ins for every
// macOS, npm and Cloudflare command they call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers.js';

const SCRIPTS = fileURLToPath(new URL('../scripts', import.meta.url));
const TUNNEL_ID = '00000000-1111-2222-3333-444444444444';
const TAKEN = 'Failed to add route: code: 1003, reason: An A, AAAA, or CNAME record with that host already exists.';

function mac(t) {
  const root = tempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [app, home, bin] = ['app', 'home', 'bin'].map((name) => path.join(root, name));
  fs.mkdirSync(home);
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(home, 'Library', 'LaunchAgents'), { recursive: true });
  fs.mkdirSync(path.join(home, '.cloudflared'));
  fs.writeFileSync(path.join(home, '.cloudflared', 'cert.pem'), '');
  fs.cpSync(SCRIPTS, path.join(app, 'scripts'), { recursive: true });
  const calls = path.join(root, 'calls');
  fs.writeFileSync(calls, '');
  const stub = (name, body = '') => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\necho "${name} $*" >> '${calls}'\n${body}\n`, { mode: 0o755 });
  stub('uname', '[ "${1:-}" = "-m" ] && echo arm64 || echo Darwin');
  stub('id', 'echo 501');
  // npm runs with this node's folder first, so both are here.
  stub('node', '[ "${1:-}" = "-p" ] && echo true || echo v22.0.0');
  for (const name of ['npm', 'launchctl', 'plutil', 'curl', 'brew', 'tailscale']) stub(name);
  stub(
    'cloudflared',
    `case "$*" in
  "tunnel list") echo "${TUNNEL_ID} switchboard 2026-01-01";;
  *--overwrite-dns*) echo replaced;;
  *"route dns"*) if [ -n "\${DNS_ERROR:-}" ]; then echo "$DNS_ERROR" >&2; exit 1; fi; echo added;;
esac`,
  );
  return {
    home,
    plist: () => fs.readFileSync(path.join(home, 'Library', 'LaunchAgents', 'com.switchboard.app.plist'), 'utf8'),
    calls: () => fs.readFileSync(calls, 'utf8'),
    run(script, { args = [], env = {}, input = '' } = {}) {
      const res = spawnSync('/bin/bash', [path.join(app, 'scripts', script), ...args], {
        env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, ...env },
        input,
        encoding: 'utf8',
        timeout: 30_000,
      });
      return { status: res.status, out: res.stdout + res.stderr };
    },
  };
}

test('the installer finishes and prints its closing advice', (t) => {
  const { run, home, plist } = mac(t);
  const { status, out } = run('install-mac.sh');
  assert.equal(status, 0, out);
  assert.match(out, /the default is \$25/);
  assert.match(out, /To remove it:/);
  assert.match(plist(), /<string>4747<\/string>/);
  assert.ok(plist().includes(`<string>${home}/.switchboard</string>`));
});

test('installing again keeps the settings of the first install', (t) => {
  const { run, home, plist } = mac(t);
  const data = path.join(home, 'My <chats> & "keys"');
  run('install-mac.sh', { env: { PORT: '5050', HOST: '0.0.0.0', SWITCHBOARD_DATA: data } });
  const first = plist();
  assert.match(first, /<string>5050<\/string>/);

  const again = run('install-mac.sh');
  assert.equal(again.status, 0, again.out);
  assert.equal(plist(), first);
  assert.ok(again.out.includes(`Data:      ${data}`));

  run('install-mac.sh', { env: { PORT: '6060' } });
  assert.equal(plist(), first.replace('<string>5050</string>', '<string>6060</string>'), 'a new setting wins, and only that one changes');
});

test('the uninstaller works on the folder the service used', (t) => {
  const { run, home } = mac(t);
  const data = path.join(home, 'my chats');
  const usual = path.join(home, '.switchboard');
  fs.mkdirSync(usual);
  run('install-mac.sh', { env: { SWITCHBOARD_DATA: data } });
  fs.writeFileSync(path.join(data, 'config.json'), '{}');

  const kept = run('uninstall-mac.sh');
  assert.equal(kept.status, 0, kept.out);
  assert.ok(kept.out.includes(`Your data is still in ${data}.`));
  assert.ok(kept.out.includes(`SWITCHBOARD_DATA=${data.replace(' ', '\\ ')} `), kept.out);

  run('install-mac.sh', { env: { SWITCHBOARD_DATA: data } });
  const no = run('uninstall-mac.sh', { args: ['--delete-data'] });
  assert.match(no.out, /in place/);
  assert.ok(fs.existsSync(path.join(data, 'config.json')), 'no answer deletes nothing');

  run('install-mac.sh', { env: { SWITCHBOARD_DATA: data } });
  const yes = run('uninstall-mac.sh', { args: ['--delete-data'], input: 'delete\n' });
  assert.ok(yes.out.includes(`Deleted ${data}`), yes.out);
  assert.equal(fs.existsSync(data), false);
  assert.ok(fs.existsSync(usual), 'a folder the service did not use is left alone');
});

test('the uninstaller does not report a folder that was never there as deleted', (t) => {
  const { run } = mac(t);
  const { out } = run('uninstall-mac.sh', { args: ['--delete-data'], input: 'delete\n' });
  assert.match(out, /nothing was deleted/);
  assert.doesNotMatch(out, /^Deleted/m);
});

test('the tunnel uses the port and the folder of the installed service', (t) => {
  const { run, home } = mac(t);
  const data = path.join(home, 'chats');
  run('install-mac.sh', { env: { PORT: '5050', SWITCHBOARD_DATA: data } });
  const { status, out } = run('tunnel-mac.sh', { args: ['permanent', 'chat.example.com'] });
  assert.equal(status, 0, out);
  assert.match(fs.readFileSync(path.join(data, 'tunnel.yml'), 'utf8'), /http:\/\/127\.0\.0\.1:5050/);
  assert.match(run('tunnel-mac.sh').out, /tailscale serve --bg 5050/);
});

test('a free address is added without replacing anything', (t) => {
  const { run, calls } = mac(t);
  const { status, out } = run('tunnel-mac.sh', { args: ['permanent', 'chat.example.com'] });
  assert.equal(status, 0, out);
  assert.match(calls(), /tunnel route dns switchboard chat\.example\.com/);
  assert.doesNotMatch(calls(), /overwrite/);
});

test('an address in use is replaced only when its name is typed', (t) => {
  for (const input of ['', '\n', 'y\n', 'other.example.com\n']) {
    const { run, home, calls } = mac(t);
    const { status, out } = run('tunnel-mac.sh', { args: ['permanent', 'example.com'], env: { DNS_ERROR: TAKEN }, input });
    assert.notEqual(status, 0);
    assert.match(out, /already in use/);
    assert.match(out, /Nothing was changed/);
    assert.doesNotMatch(calls(), /overwrite/);
    assert.equal(fs.existsSync(path.join(home, 'Library', 'LaunchAgents', 'com.switchboard.tunnel.plist')), false);
  }
  const { run, calls } = mac(t);
  const { status, out } = run('tunnel-mac.sh', { args: ['permanent', 'example.com'], env: { DNS_ERROR: TAKEN }, input: 'example.com\n' });
  assert.equal(status, 0, out);
  assert.match(calls(), /tunnel route dns --overwrite-dns switchboard example\.com/);
});

test('any other Cloudflare failure stops with its own message', (t) => {
  const { run, calls } = mac(t);
  const { status, out } = run('tunnel-mac.sh', { args: ['permanent', 'example.com'], env: { DNS_ERROR: 'the login has expired' }, input: 'example.com\n' });
  assert.notEqual(status, 0);
  assert.match(out, /the login has expired/);
  assert.doesNotMatch(calls(), /overwrite/);
});
