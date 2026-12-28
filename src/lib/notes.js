// SPDX-FileCopyrightText: 2019-2026 Nextcloud GmbH and Nextcloud contributors
// SPDX-FileCopyrightText: the Bulwark plugins authors (https://github.com/bulwarkmail/plugins)
// SPDX-License-Identifier: AGPL-3.0-only
//
// Changed for this plugin in December 2026: the date groups and the word
// count come from Nextcloud Notes (https://github.com/nextcloud/notes,
// NotesView.vue and noteStats.js, AGPL-3.0-or-later), the path helpers from
// Bulwark's Nextcloud plugin (nextcloud/src/lib/paths.js).
//
// The rules of a notes folder, with no I/O: which files are notes, their
// titles and categories, the groups of the by-date list. They follow
// Nextcloud Notes, so a folder copied from there reads the same.

/** What Nextcloud Notes lists as a note. */
const NOTE_EXTENSIONS = ['.md', '.markdown', '.txt', '.org', '.note'];
const MAX_TITLE = 100;
/** Favorites. Nextcloud keeps them in its database, so here they get a file. */
export const META_FILE = '.notes.json';

export function normalize(path) {
  const out = [];
  for (const part of String(path ?? '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

export const join = (...parts) => normalize(parts.join('/'));
export const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);
export const dirName = (path) => path.slice(0, path.lastIndexOf('/')) || '/';

export function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : '';
}

export const titleOf = (path) => {
  const name = baseName(path);
  return name.slice(0, name.length - extensionOf(name).length);
};

export const isNoteFile = (name) => !name.startsWith('.') && NOTE_EXTENSIONS.includes(extensionOf(name).toLowerCase());

/** "Work/Ideas" for /Notes/Work/Ideas/x.md, "" for a note in the notes folder itself. */
export function categoryOf(path, root) {
  const dir = dirName(path);
  return dir === root ? '' : dir.slice(root.length + 1);
}

export const inCategory = (category, selected) => selected === null
  || category === selected || (selected !== '' && category.startsWith(`${selected}/`));

/** Characters Windows and Stalwart refuse in a name, and a leading dot, are left out. */
function safeName(text) {
  // eslint-disable-next-line no-control-regex
  return String(text).replace(/[*|/\\:"<>?\u0000-\u001f\u007f]/g, '').replace(/^[.\s]+/, '').replace(/[.\s]+$/, '').trim();
}

export const cleanCategory = (text) => String(text ?? '').split('/').map(safeName).filter(Boolean).join('/');

const shorten = (text, room) => [...text].slice(0, room).join('').trimEnd();

/** A file name (without extension) from what the user typed. */
export const safeTitle = (text) => shorten(safeName(String(text).replace(/\s+/g, ' ')), MAX_TITLE);

/** A new note is named after its first line with text, without the Markdown. */
export function titleFromText(text) {
  for (const line of String(text).split('\n')) {
    const plain = line
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .replace(/^\s*(?:#+|>)\s*/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*+|_{2,}|~~|`+)(.*?)\1/g, '$2');
    const title = safeTitle(plain);
    if (title && !/^[-=*_]+$/.test(title)) return title;
  }
  return '';
}

/** `title`, or "title (2)", "title (3)" when a file of that name is there. */
export function freeName(title, extension, taken) {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` (${n})`;
    const name = `${shorten(title, MAX_TITLE - suffix.length)}${suffix}${extension}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

export function sortNotes(notes, favorites) {
  return [...notes].sort((a, b) => (favorites.has(b.path) - favorites.has(a.path)) || (b.modified - a.modified) || a.path.localeCompare(b.path));
}

/** The label of the group a note belongs to in the by-date list. */
export function dateGroup(modified, now, t, locale) {
  const day = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset).getTime();
  const month = (offset) => new Date(now.getFullYear(), now.getMonth() - offset, 1).getTime();
  const slots = [
    [day(0), 'today'], [day(1), 'yesterday'], [day(now.getDay()), 'thisWeek'],
    [day(now.getDay() + 7), 'lastWeek'], [month(0), 'thisMonth'], [month(1), 'lastMonth'],
  ];
  const slot = slots.find(([start]) => modified >= start);
  if (slot) return t(slot[1]);
  const date = new Date(modified);
  return date.getFullYear() >= now.getFullYear() - 1
    ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date)
    : String(date.getFullYear());
}

/** Notes (sorted) in groups: by date for all notes, by category inside one. */
export function groupNotes(notes, { selected, favorites, now, t, locale }) {
  const groups = new Map();
  for (const note of notes) {
    let label;
    if (favorites.has(note.path)) label = t('favorites');
    else if (selected === null) label = dateGroup(note.modified, now, t, locale);
    else label = note.category === selected ? '' : note.category.slice(selected ? selected.length + 1 : 0);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(note);
  }
  const list = [...groups].map(([label, items]) => ({ label, items }));
  if (selected === null) return list;
  // The category's own notes first, then its subcategories by name.
  const rank = (g) => (g.label === t('favorites') ? 0 : g.label === '' ? 1 : 2);
  return list.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}

const ATTACHMENTS = /\.attachments\.(\d+)\//g;

/** The numbers of the `.attachments.<number>` folders a note's text points into. */
export const attachmentFolders = (text) => [...new Set([...String(text).matchAll(ATTACHMENTS)].map((m) => `.attachments.${m[1]}`))];

/** The file a relative link in a note means, or null when it leaves for the web. */
export function resolveLink(notePath, href) {
  if (/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href)) return null;
  let path = href.replace(/[?#].*$/, '');
  try { path = decodeURIComponent(path); } catch { /* a bare % in the name */ }
  return path ? join(path.startsWith('/') ? '' : dirName(notePath), path) : null;
}

export const encodeLink = (path) => path.split('/').map((s) => encodeURIComponent(s).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))).join('/');

/** The text with the task on `line` (from 0) ticked or cleared. */
export function toggleTask(text, line) {
  const lines = text.split('\n');
  lines[line] = lines[line]?.replace(/\[([ xX\u00a0])\]/, (m, c) => (/x/i.test(c) ? '[ ]' : '[x]'));
  return lines.join('\n');
}

export function wordCount(text) {
  return text.replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1').split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
