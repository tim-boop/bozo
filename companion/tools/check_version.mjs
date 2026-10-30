#!/usr/bin/env node
/* Assert the app's release identity before it is built or tagged.

   app.json is the one place a human types a version; package.json mirrors it and
   android.versionCode is derived from it, so Android's monotonic counter cannot
   drift from the tag. Pass a tag (`v1.2.3`) to also assert the tag names this
   version - that is the check that stops a release shipping two different
   "latest" versions; CI passes nothing on ordinary pushes. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => JSON.parse(readFileSync(path.join(root, name), 'utf8'));

const app = read('app.json').expo;
const pkg = read('package.json');
// GITHUB_REF_NAME is a branch name on a normal push and the tag only on a tag
// build, so it is the ref type - not the value - that says whether to compare.
const envTag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : null;
const tag = process.argv[2] ?? envTag ?? null;
const problems = [];

const semver = /^(\d+)\.(\d+)\.(\d+)$/.exec(app.version);
if (!semver) {
  problems.push(`app.json version "${app.version}" is not MAJOR.MINOR.PATCH`);
} else {
  const [major, minor, patch] = semver.slice(1).map(Number);
  // The firmware sends each part in one byte (data/ble_wire.h fw_*).
  if (major > 255 || minor > 255 || patch > 255) {
    problems.push(`app.json version ${app.version} does not fit the wire's u8 parts`);
  }
  const versionCode = major * 10000 + minor * 100 + patch;
  if (app.android?.versionCode !== versionCode) {
    problems.push(
      `android.versionCode is ${app.android?.versionCode}, must be ${versionCode} ` +
        `for ${app.version} (major*10000 + minor*100 + patch)`,
    );
  }
}

if (pkg.version !== app.version) {
  problems.push(`package.json is ${pkg.version}, app.json is ${app.version} - they must match`);
}

if (tag !== null && tag !== `v${app.version}`) {
  problems.push(`tag ${tag} does not match app.json ${app.version} (expected v${app.version})`);
}

if (problems.length > 0) {
  console.error('version check failed:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`version ${app.version} ok${tag === null ? '' : ` for ${tag}`}`);
