// SPDX-FileCopyrightText: the Bulwark plugins authors (https://github.com/bulwarkmail/plugins)
// SPDX-License-Identifier: AGPL-3.0-only
//
// Changed for this plugin in December 2026: parts of the WebDAV handling
// follow Bulwark's Nextcloud and email-to-task plugins.
//
// The notes' files over WebDAV, through the webmail's secret proxy: it adds
// the app password, which this code never sees.
//
// WebDAV and not api.files for the text: api.files cuts a text at 100,000
// characters, keeps a copy in the trash on every save, and can't refuse to
// overwrite a version it hasn't seen. If-Match does that here.

import { baseName, dirName, join, normalize } from './notes.js';

export const CREDENTIAL = 'files';
export const TRASH = '/.Trash';
/** In the trash, for the id of a folder too new for the webmail to know. No real id has a _. */
export const NO_ID = '_';
const LIST = '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><getetag/><getlastmodified/><getcontentlength/></prop></propfind>';

export class DavError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}

const STATUS = { 401: 'auth', 404: 'gone', 409: 'gone', 412: 'changed', 413: 'too_large', 423: 'locked', 507: 'quota' };
const PROXY = { no_credential: 'not_connected', unreachable: 'unreachable', timeout: 'unreachable', rate_limited: 'rate_limited', too_large: 'too_large' };

export function decodeXml(text) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => (
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : names[name] ?? m));
}

/** Only properties the server has: a second propstat lists the missing ones as empty. */
export function parseList(xml) {
  const tag = (body, name) => new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`).exec(body)?.[1];
  return [...xml.matchAll(/<(?:[\w-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?response>/g)].map(([, body]) => ({
    href: decodeXml(tag(body, 'href') ?? '').trim(),
    folder: /<(?:[\w-]+:)?collection\b/.test(body),
    etag: decodeXml(tag(body, 'getetag') ?? ''),
    modified: Date.parse(tag(body, 'getlastmodified') ?? '') || 0,
    size: Number(tag(body, 'getcontentlength')) || 0,
  }));
}

/** @param home the path of the user's drive on the server, "/dav/file/alex%40example.com" */
export function createDav(api, { origin, home }) {
  const url = (path) => `${origin}${home}${normalize(path).split('/').map(encodeURIComponent).join('/')}`;

  async function request(method, path, { headers, body, responseType = 'text', allow = [] } = {}) {
    let res;
    try {
      res = await api.proxy.fetch(CREDENTIAL, url(path), { method, headers, body, responseType });
    } catch (err) {
      const text = String(err?.message ?? err);
      if (err?.code) throw err;
      throw new DavError(/at most|rate/i.test(text) ? 'rate_limited' : /fetch|network|timed out/i.test(text) ? 'unreachable' : 'unknown', text);
    }
    if (res.proxyError) throw new DavError(PROXY[res.proxyError] ?? 'unknown', res.proxyError);
    if (!res.ok && !allow.includes(res.status)) throw new DavError(STATUS[res.status] ?? 'unknown', `${method} ${res.status}`);
    return res;
  }

  const dav = {
    async entry(path) {
      const res = await request('PROPFIND', path, { headers: { Depth: '0', 'Content-Type': 'application/xml' }, body: LIST, allow: [404] });
      return res.status === 404 ? null : parseList(res.body)[0] ?? null;
    },

    /** What is directly in a folder, or null when it isn't there. */
    async list(path) {
      const self = normalize(path);
      const res = await request('PROPFIND', self, { headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: LIST, allow: [404] });
      if (res.status === 404) return null;
      const depth = new URL(url(self)).pathname.split('/').filter(Boolean).length;
      return parseList(res.body).flatMap((e) => {
        const parts = new URL(e.href, origin).pathname.split('/').filter(Boolean);
        if (parts.length !== depth + 1) return [];
        const name = decodeURIComponent(parts[depth]);
        return [{ ...e, name, path: join(self, name) }];
      });
    },

    /** Everything below a folder, dot folders left out. A few folders at a time. */
    async walk(root) {
      const files = [];
      const folders = [];
      let queue = [normalize(root)];
      while (queue.length) {
        const lists = await Promise.all(queue.splice(0, 4).map((p) => dav.list(p)));
        for (const entry of lists.flatMap((l) => l ?? [])) {
          if (entry.name.startsWith('.')) continue;
          (entry.folder ? folders : files).push(entry);
          if (entry.folder) queue.push(entry.path);
        }
      }
      return { files, folders };
    },

    /** `{ text, etag }`, or null when the file is gone. */
    async read(path) {
      const res = await request('GET', path, { responseType: 'arraybuffer', allow: [404] });
      if (res.status === 404) return null;
      const etag = res.headers?.etag || (await dav.entry(path))?.etag || '';
      try {
        return { text: new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(res.body), etag };
      } catch {
        // Shown with replacement characters it would be saved with them, too.
        throw new DavError('encoding');
      }
    },

    async readBytes(path) {
      return (await request('GET', path, { responseType: 'arraybuffer' })).body;
    },

    /**
     * Write a file; resolves to its new etag. `etag` is the version it
     * replaces, null when there must be none. Otherwise: DavError "changed".
     */
    async write(path, body, { etag, type = 'text/markdown; charset=utf-8' }) {
      const res = await request('PUT', path, { body, headers: { 'Content-Type': type, ...(etag === null ? { 'If-None-Match': '*' } : { 'If-Match': etag }) } });
      return res.headers?.etag || (await dav.entry(path))?.etag || '';
    },

    async mkdirs(path) {
      const p = normalize(path);
      if (p === '/' || await dav.entry(p)) return;
      await dav.mkdirs(dirName(p));
      await request('MKCOL', p, { allow: [405] });
    },

    /** Move or rename; never onto something that is there (DavError "changed"). */
    async move(from, to) {
      await request('MOVE', from, { headers: { Destination: url(to), Overwrite: 'F' } });
    },

    /**
     * Rename or move as the Files app does, which keeps the file's date.
     * Over WebDAV Stalwart sets it to now, and the note would jump to the top
     * of the list. The webmail knows a file only a minute after WebDAV made
     * it, so a very new one still goes over WebDAV.
     */
    async relocate(from, to) {
      if (from === to) return;
      try {
        const [file, folder] = [await fileInfo(from), dirName(to) === '/' ? { id: null } : await fileInfo(dirName(to), 'folder')];
        if (file && folder && !(await dav.entry(to))) {
          if (dirName(from) !== dirName(to)) await api.files.move(file.id, folder.id);
          if (baseName(from) !== baseName(to)) await api.files.rename(file.id, baseName(to));
          return;
        }
      } catch { /* its limits, or an older webmail: WebDAV does it too */ }
      if (await dav.entry(from)) await dav.move(from, to);
    },

    /** Into the Files app's trash, in the form its Restore reads. */
    async trash(paths) {
      const parent = dirName(paths[0]);
      const id = parent === '/' ? '' : (await fileInfo(parent, 'folder').catch(() => null))?.id ?? NO_ID;
      const batch = `${TRASH}/${Date.now()}~${id}`;
      await dav.mkdirs(batch);
      for (const path of paths) await dav.move(path, join(batch, baseName(path)));
    },

    /** Delete a folder that nothing is left in. */
    async removeEmpty(path) {
      if ((await dav.list(path))?.length === 0) await request('DELETE', path, { allow: [404] });
    },
  };

  async function fileInfo(path, kind) {
    const dir = dirName(path);
    const found = await api.files.find({ text: baseName(path), limit: 50, ...(kind ? { kind } : {}) });
    return found.find((f) => !f.shared && f.name === baseName(path) && normalize(f.path) === dir) ?? null;
  }

  return dav;
}

/**
 * The connected drive, or null. The server lists the drives the login may
 * see; the user's own is the one named like the login.
 */
export async function findDrive(api) {
  const account = (await api.proxy.accounts()).find((a) => a.credentialId === CREDENTIAL && a.connected);
  if (!account) return null;
  const res = await api.proxy.fetch(CREDENTIAL, `${account.origin}/dav/file/`, {
    method: 'PROPFIND', headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: LIST, responseType: 'text',
  });
  if (res.proxyError === 'no_credential') return null;
  if (res.proxyError) throw new DavError(PROXY[res.proxyError] ?? 'unknown', res.proxyError);
  if (!res.ok) throw new DavError(STATUS[res.status] ?? 'unknown', `PROPFIND ${res.status}`);
  const homes = parseList(res.body).map((e) => new URL(e.href, account.origin).pathname.replace(/\/$/, '')).filter((p) => p.split('/').length === 4);
  const own = homes.find((p) => decodeURIComponent(baseName(p)).toLowerCase() === account.username?.toLowerCase());
  if (!own && homes.length !== 1) throw new DavError('unknown', 'no drive for this login');
  return { origin: account.origin, home: own ?? homes[0] };
}
