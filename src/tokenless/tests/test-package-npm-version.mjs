import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'tokenless-npm-version-'));
const target = 'win32-x64';
const version = '0.9.9-rc.1';
const manifest = join(root, 'Cargo.toml');
const script = join(root, 'packaging', 'npm', 'package-npm.js');
const adapter = 'adapters/tokenless';
const pin = `${adapter}/qwenpaw/requirements.txt`;
const env = { ...process.env, npm_config_cache: join(root, 'npm-cache') };

function provision(relative, data) {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  if (data === undefined) copyFileSync(new URL(`../${relative}`, import.meta.url), path);
  else writeFileSync(path, data);
}

function packageNpm(args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', env });
  assert.ifError(result.error);
  return result;
}

try {
  execFileSync('git', ['init', '-q'], { cwd: root });
  provision('packaging/npm/package-npm.js');
  provision('packaging/raw/verify-release.py');
  provision('packaging/raw/wheel-version.py');
  provision('npm/scripts/postinstall.js');
  provision(`${pin}.in`);
  for (const file of ['openclaw/dist/index.js', 'dsh/dist/index.js', 'dsh/package.json', 'dsh/cordis.patch.yml']) {
    provision(`${adapter}/${file}`, '{}');
  }

  // A small PE header is enough for packaging validation; it is never executed.
  const executable = Buffer.alloc(90);
  executable.write('MZ');
  executable.writeUInt32LE(64, 0x3c);
  executable.write('PE\0\0', 64, 'ascii');
  executable.writeUInt16LE(0x8664, 68);
  executable.writeUInt16LE(0x20b, 88);
  provision(`target/npm-prebuilt/${target}/tokenless.exe`, executable);

  const argumentsForBuild = ['--target', target, '--skip-adapter-build'];
  writeFileSync(manifest, `[workspace.package]
# version = "0.9.8"
rust-version = "1.91.0"
version = '${version}'
`);
  const built = packageNpm(argumentsForBuild);
  assert.equal(built.status, 0, built.stderr);
  const dist = join(root, 'npm', 'dist');
  const rootPackage = join(dist, 'tokenless');
  const platformPackage = join(dist, `tokenless-${target}`);
  const rootMetadata = JSON.parse(readFileSync(join(rootPackage, 'package.json'), 'utf8'));
  const nativeMetadata = JSON.parse(readFileSync(join(platformPackage, 'package.json'), 'utf8'));
  assert.equal(rootMetadata.version, version);
  assert.equal(nativeMetadata.version, version);
  assert.equal(rootMetadata.optionalDependencies[nativeMetadata.name], version);
  assert.ok(existsSync(join(rootPackage, `anolisa-tokenless-${version}.tgz`)));
  assert.ok(existsSync(join(platformPackage, `anolisa-tokenless-${target}-${version}.tgz`)));
  assert.match(readFileSync(join(rootPackage, pin), 'utf8'), /anolisa_tokenless-0\.9\.9rc1-/);

  writeFileSync(manifest, '[workspace.package]\nrust-version = "1.91.0"\n[package]\nversion = "0.9.8"\n');
  const missing = packageNpm(argumentsForBuild);
  assert.equal(missing.status, 1, missing.stdout);
  assert.match(missing.stderr, /no workspace package version/);
  assert.deepEqual(JSON.parse(readFileSync(join(rootPackage, 'package.json'), 'utf8')), rootMetadata);
  assert.equal(packageNpm(['--help']).status, 0);
  console.log('ok   npm package versions come from workspace.package.version');
} finally {
  rmSync(root, { recursive: true, force: true });
}
