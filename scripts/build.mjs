#!/usr/bin/env node
// Bundles the plugin into dist/ and packs notes.zip, the file to upload in
// Bulwark. Also writes THIRD-PARTY-NOTICES.txt: the licences of the packages
// that end up in the bundle, which are repeated at the end of the bundle, as
// they ask for.

import { build } from 'esbuild';
import JSZip from 'jszip';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...parts) => path.join(ROOT, ...parts);
// Bulwark provides these to every plugin.
const EXTERNAL = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'];
// A fixed date, so the same source gives the same zip.
const ZIP_DATE = new Date('2026-01-01T00:00:00Z');

const result = await build({
  entryPoints: [at('src/index.js')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  charset: 'utf8',
  jsx: 'automatic',
  external: EXTERNAL,
  absWorkingDir: ROOT,
  // Not minified, so an admin or a reviewer can read what they install.
  minify: false,
  legalComments: 'none',
  metafile: true,
  write: false,
  logLevel: 'warning',
});

const packages = new Set();
for (const output of Object.values(result.metafile.outputs)) {
  for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
    const found = bytesInOutput > 0 && /^node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file);
    if (found) packages.add(found[1]);
  }
}
const notices = [...packages].sort().map((name) => {
  const dir = at('node_modules', name);
  const { version, license } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`${name} has no licence file`);
  return `${name} ${version} (${license})\n\n${readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim()}\n`;
}).join(`\n${'-'.repeat(72)}\n\n`);
writeFileSync(at('THIRD-PARTY-NOTICES.txt'), notices);

const manifest = readFileSync(at('manifest.json'), 'utf8').replace(/\r\n/g, '\n');
const code = `// Notes ${JSON.parse(manifest).version}, a plugin for the Bulwark webmail. AGPL-3.0-only.
// Source: https://github.com/logic/bulwark-notes (LICENSE, NOTICE)
${result.outputFiles[0].text}
/*
This bundle contains the following packages.

${notices.replaceAll('*/', '* /')}*/
`;

mkdirSync(at('dist'), { recursive: true });
writeFileSync(at('dist/index.js'), code);
writeFileSync(at('dist/manifest.json'), manifest);
const zip = new JSZip();
zip.file('manifest.json', manifest, { date: ZIP_DATE });
zip.file('index.js', code, { date: ZIP_DATE });
writeFileSync(at('notes.zip'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }));
console.log(`notes.zip: ${packages.size} packages, ${(code.length / 1024).toFixed(0)} kB`);
