import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const name = `@anolisa/tokenless-${process.platform}-${process.arch}`;
const version = '9.9.9';
const binary = process.platform === 'win32' ? 'tokenless.exe' : 'tokenless';
const work = mkdtempSync(join(tmpdir(), 'tokenless-npm-package-'));

function write(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
}

function check(label, { actual, nested = false, declarePin = true, expected }) {
  const fixture = join(work, label);
  const home = join(fixture, 'home');
  const root = join(fixture, 'node_modules', 'anolisa-tokenless');
  const native = join(nested ? root : fixture, 'node_modules', name);
  const installed = join(home, '.local', 'share', 'anolisa', 'adapters', 'tokenless');
  const launcher = join(root, 'bin', binary);
  const script = join(root, 'scripts', 'postinstall.js');
  write(join(root, 'package.json'), JSON.stringify({
    name: 'anolisa-tokenless', type: 'module', version,
    ...(declarePin ? { optionalDependencies: { [name]: version } } : {}),
  }));
  write(join(root, 'adapters', 'tokenless', 'manifest.json'), '{}');
  write(launcher, 'existing launcher');
  write(join(installed, '.tokenless-owner'), 'npm:anolisa-tokenless@9.9.8\n');
  write(join(native, 'bin', binary), 'native fixture');
  if (actual) write(join(native, 'package.json'), JSON.stringify(actual));
  mkdirSync(dirname(script), { recursive: true });
  copyFileSync(new URL('../npm/scripts/postinstall.js', import.meta.url), script);

  const result = spawnSync(process.execPath, [script], {
    cwd: root,
    env: { ...process.env, HOME: home, USERPROFILE: home, ANOLISA_TOKENLESS_FORCE_ADAPTERS: '' },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, expected ? 1 : 0, `${label}: ${result.stderr}`);
  if (expected) assert.match(result.stderr, expected);
  assert.equal(readFileSync(launcher, 'utf8'), expected ? 'existing launcher' : 'native fixture');
  assert.equal(
    readFileSync(join(installed, '.tokenless-owner'), 'utf8').trim(),
    `npm:anolisa-tokenless@${expected ? '9.9.8' : version}`,
  );
  console.log(`ok   ${label}`);
}

try {
  check('hoisted stale package', { actual: { name, version: '9.9.8' }, expected: /9\.9\.9.*9\.9\.8/ });
  check('wrong package name', { actual: { name: 'wrong-package', version }, expected: /wrong-package/ });
  check('missing native manifest', { actual: null, expected: /package\.json/ });
  check('hoisted same version', { actual: { name, version } });
  check('nested same version', { actual: { name, version }, nested: true });
  check('older manifest without a pin', { actual: { name, version }, declarePin: false });
} finally {
  rmSync(work, { recursive: true, force: true });
}
