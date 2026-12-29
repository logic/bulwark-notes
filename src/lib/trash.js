// SPDX-FileCopyrightText: the Bulwark plugins authors (https://github.com/bulwarkmail/plugins)
// SPDX-License-Identifier: AGPL-3.0-only
//
// Written in December 2026.
//
// The deleted notes in the Files app's trash. Everything deleted in Files is
// in there; a delete is a folder /.Trash/<time>~<id of the folder it came
// from>, so the id says whether something was in the notes folder.

import { DavError, NO_ID, TRASH } from './dav.js';
import { attachmentFolders, dirName, freeName, extensionOf, isNoteFile, join, titleOf } from './notes.js';

const BATCH = /^(\d{10,})~([A-Za-z0-9_-]*)$/;
/** Each delete costs a request, and the webmail lets a plugin make 300 a minute. */
export const MAX_DELETES = 100;

export function parseBatch(name) {
  const [, time, from] = BATCH.exec(name) ?? [];
  return time ? { deleted: Number(time), from } : null;
}

/** The category of every folder in the notes folder, by the folder's id in Files. */
async function categoryIds(api, root) {
  const folders = async (id) => (await api.files.list(id)).filter((f) => f.kind === 'folder' && !f.shared && !f.name.startsWith('.'));
  let id = null;
  for (const name of root.split('/').filter(Boolean)) {
    id = (await folders(id)).find((f) => f.name === name)?.id;
    if (!id) return new Map();
  }
  const ids = new Map([[id ?? '', '']]);
  for (const [parent, category] of ids) { // grows while it is read
    for (const f of await folders(parent || null)) ids.set(f.id, category ? `${category}/${f.name}` : f.name);
  }
  return ids;
}

/** Is there a folder with this id anywhere in Files? One in the trash doesn't count. */
const isElsewhere = (api, id) => api.files.list(id).then(() => true, (err) => {
  if (/no file or folder with id/i.test(String(err?.message ?? err))) return false;
  throw err;
});

/**
 * The deleted notes, newest first, and whether there are older ones. When the
 * folder a file was in is gone, too, it may have been a category: `category`
 * is null then, and only Markdown files are taken for notes.
 */
export async function listTrash(api, dav, root) {
  const batches = ((await dav.list(TRASH)) ?? [])
    .map((e) => ({ ...parseBatch(e.name), path: e.path, folder: e.folder }))
    .filter((b) => b.folder && b.deleted)
    .sort((a, b) => b.deleted - a.deleted);
  if (!batches.length) return { notes: [], more: false };
  const ids = await categoryIds(api, root);
  const other = new Map();
  for (const { from } of batches) {
    if (!from || ids.has(from) || other.has(from)) continue;
    other.set(from, from !== NO_ID && await isElsewhere(api, from));
  }
  const ours = batches.filter((b) => ids.has(b.from) || other.get(b.from) === false);
  const queue = ours.slice(0, MAX_DELETES);
  const found = [];
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) {
      for (const f of (await dav.list(batch.path)) ?? []) {
        const category = ids.get(batch.from) ?? null;
        if (f.folder || !isNoteFile(f.name) || (category === null && !/\.(md|markdown)$/i.test(f.name))) continue;
        found.push({ path: f.path, etag: f.etag, modified: batch.deleted, title: titleOf(f.path), category });
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { notes: found.sort((a, b) => b.modified - a.modified || a.path.localeCompare(b.path)), more: ours.length > MAX_DELETES };
}

/**
 * Put a deleted note back with its images; resolves to its new path. Without
 * a known category it goes into the notes folder itself.
 */
export async function restoreNote(dav, root, { path, title, category }) {
  const batch = dirName(path);
  const dir = join(root, category ?? '');
  const file = await dav.read(path);
  if (!file) throw new DavError('gone');
  await dav.mkdirs(dir);
  const inBatch = ((await dav.list(batch)) ?? []).map((e) => e.name);
  const taken = ((await dav.list(dir)) ?? []).map((e) => e.name);
  // The images first: if this stops halfway, the note is still in the trash.
  for (const folder of attachmentFolders(file.text)) {
    if (inBatch.includes(folder) && !taken.includes(folder)) await dav.move(join(batch, folder), join(dir, folder));
  }
  const to = join(dir, freeName(title, extensionOf(path), taken));
  await dav.move(path, to);
  await dav.removeEmpty(batch).catch(() => {}); // an empty folder in the trash harms nothing
  return to;
}
