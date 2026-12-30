// CI syntax check: parse every source module as an ES module without running it.
// Imports are not resolved here; the browser and Tauri builds load the real files.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'vendor') continue;
      walk(full);
    } else if (entry.isFile() && /\.(js|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
}

walk(path.join(root, 'src'));

let failed = false;
for (const file of files) {
  const temp = path.join(
    os.tmpdir(),
    `sbm-syntax-${process.pid}-${files.indexOf(file)}-${path.basename(file)}.mjs`
  );
  fs.writeFileSync(temp, fs.readFileSync(file));
  try {
    execFileSync(process.execPath, ['--check', temp], { stdio: 'pipe' });
  } catch (error) {
    failed = true;
    console.error(`Syntax error in ${path.relative(root, file)}:`);
    console.error(error.stderr ? error.stderr.toString() : error.message);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

if (failed) process.exit(1);
console.log(`Syntax OK: ${files.length} modules checked.`);
