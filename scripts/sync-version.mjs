#!/usr/bin/env node
// Run by `npm version`: gives manifest.json the version of package.json.

import { readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../${name}`, import.meta.url);
const { version } = JSON.parse(readFileSync(at('package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(at('manifest.json'), 'utf8'));
writeFileSync(at('manifest.json'), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
