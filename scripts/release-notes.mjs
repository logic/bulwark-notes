#!/usr/bin/env node
// Prints the changelog's section for a tag such as v0.1.0. Fails if the tag,
// package.json and manifest.json don't have the same version.

import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const fail = (message) => { console.error(message); process.exit(1); };

const version = (process.argv[2] ?? '').replace(/^v/, '');
for (const name of ['package.json', 'manifest.json']) {
  const found = JSON.parse(read(name)).version;
  if (found !== version) fail(`${name} has version ${found}, the tag ${version || 'is missing'}`);
}
const section = read('CHANGELOG.md').split(/^## /m).find((part) => part.split(/\s/, 1)[0] === version);
const notes = section?.slice(section.indexOf('\n')).trim();
if (!notes) fail(`CHANGELOG.md has nothing about ${version}`);
console.log(notes);
