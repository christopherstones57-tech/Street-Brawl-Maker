// Copies the version from game.json into the Windows desktop wrapper
// (desktop/package.json, tauri.conf.json and Cargo.toml) so the exe's version
// metadata always matches the version of the rest of the build.

import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const version = JSON.parse(
  fs.readFileSync(path.join(root, 'game.json'), 'utf8')
).version;
if (typeof version !== 'string' || !version) {
  throw new Error('game.json has no version');
}

const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const write = (rel, text) => fs.writeFileSync(path.join(root, rel), text);

const pkgPath = 'desktop/package.json';
const pkg = JSON.parse(read(pkgPath));
if (pkg.version !== version) {
  pkg.version = version;
  write(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}

const confPath = 'desktop/src-tauri/tauri.conf.json';
const conf = JSON.parse(read(confPath));
if (conf.version !== version) {
  conf.version = version;
  write(confPath, JSON.stringify(conf, null, 2) + '\n');
}

const cargoPath = 'desktop/src-tauri/Cargo.toml';
const cargo = read(cargoPath);
const nextCargo = cargo.replace(
  /^(version\s*=\s*")[^"]*(")/m,
  `$1${version}$2`
);
if (nextCargo !== cargo) write(cargoPath, nextCargo);

console.log(`Desktop app version set to ${version}`);
