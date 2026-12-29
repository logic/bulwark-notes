import { describe, expect, it } from 'vitest';
import * as n from '../src/lib/notes.js';
import { render } from '../src/lib/markdown.js';
import { openSession } from '../src/lib/session.js';
import { DavError } from '../src/lib/dav.js';
import { listTrash, restoreNote } from '../src/lib/trash.js';

describe('names', () => {
  it('takes titles, categories and free names from paths', () => {
    expect(n.titleOf('/Notes/Work/a.b.md')).toBe('a.b');
    expect(n.categoryOf('/Notes/Work/Ideas/a.md', '/Notes')).toBe('Work/Ideas');
    expect(n.categoryOf('/Notes/a.md', '/Notes')).toBe('');
    expect(n.inCategory('Work/Ideas', 'Work')).toBe(true);
    expect(n.inCategory('Workshop', 'Work')).toBe(false);
    expect(n.freeName('a', '.md', ['a.md'])).toBe('a (2).md');
    expect(n.titleFromText('\n## **Hello** world\nmore')).toMatch(/Hello/);
  });
  it('keeps links inside the drive', () => {
    expect(n.resolveLink('/Notes/a.md', '.attachments.1/x%20y.png')).toBe('/Notes/.attachments.1/x y.png');
    expect(n.resolveLink('/Notes/a.md', '../../../etc/x.png') ?? '/').toMatch(/^\//);
  });
  it('ticks only the one task', () => {
    expect(n.toggleTask('- [ ] a\n- [x] b', 1)).toBe('- [ ] a\n- [ ] b');
    expect(n.toggleTask('- [ ] a\n- [x] b', 0)).toBe('- [x] a\n- [x] b');
  });
  it('groups by date with favorites first', () => {
    const now = new Date(2026, 11, 28, 12);
    const note = (path, modified) => ({ path, title: path, category: '', modified: modified.getTime() });
    const list = [note('a', new Date(2026, 11, 28, 9)), note('b', new Date(2026, 11, 27, 9)), note('c', new Date(2024, 3, 1)), note('f', new Date(2020, 3, 1))];
    const fav = new Set(['f']);
    const groups = n.groupNotes(n.sortNotes(list, fav), { selected: null, favorites: fav, now, t: (k) => k, locale: 'en' });
    expect(groups.map((g) => g.items.map((i) => i.path).join())).toEqual(['f', 'a', 'b', 'c']);
  });
});

describe('markdown as Nextcloud writes it', () => {
  const has = (text, ...parts) => { const html = render(text); for (const p of parts) expect(html).toContain(p); };
  it('basics', () => {
    has('a\nb', '<br>');
    has('~~x~~ **y** *z*', '<s>x</s>', '<strong>y</strong>', '<em>z</em>');
    has('| a | b |\n|---|---|\n| 1<br>2 | 3 |', '<table>', '1<br>\n2');
    has('see https://example.org', 'href="https://example.org"');
  });
  it('extras of Nextcloud Text', () => {
    has('__u__ and ==m==', '<u>u</u>', '<mark>m</mark>');
    has('::: warn\ncareful\n:::', 'class="callout warn"', 'careful');
    has('<details>\n<summary>More</summary>\n\n**in**\n\n</details>\n\nafter', '<details>', '<summary>More</summary>', '<strong>in</strong>', '<p>after</p>');
    has('x[^1]\n\n[^1]: foot', 'footnote');
    has('---\ntags: a\n---\n\n# T', 'front-matter', '<h1');
    has('[[Shopping|list]] ![[a.png]]', 'data-wiki="Shopping"', '>list</a>', 'data-src="a.png"');
  });
  it('tasks know their line', () => has('text\n\n- [ ] a\n- [x] b', 'data-line="2">', 'data-line="3" checked>'));
  it('images are placeholders, HTML is text, scripts have no way in', () => {
    has('![a](.attachments.12/b%20c.png)', '<img data-src=".attachments.12/b%20c.png"');
    has('![a](https://example.org/x.png)', 'data-kind="remote"');
    expect(render('<img src=x onerror=alert(1)><script>1</script>')).not.toMatch(/<img|<script/);
    expect(render('[x](javascript:alert(1))')).not.toContain('href');
    expect(render('[[a" onclick="x]]')).not.toContain('" onclick="x"');
  });
});

/** A file server of one drive, with versions. */
function fakeDav(files) {
  let v = 0;
  const store = new Map(Object.entries(files).map(([p, text]) => [p, { text, etag: `e${v++}` }]));
  const dav = {
    store, fail: null, puts: 0,
    read: async (p) => (store.has(p) ? { ...store.get(p) } : null),
    entry: async (p) => (store.has(p) ? { path: p, etag: store.get(p).etag } : null),
    mkdirs: async () => {},
    async write(p, text, { etag }) {
      dav.puts++;
      if (dav.fail) throw dav.fail;
      const now = store.get(p)?.etag ?? null;
      if (now !== etag) throw new DavError('changed');
      store.set(p, { text, etag: `e${v++}` });
      return store.get(p).etag;
    },
  };
  return dav;
}
const storage = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, set: async (k, x) => { m.set(k, x); }, remove: async (k) => { m.delete(k); } }; };
const start = async (dav, store = storage()) => ({ store, s: await openSession({ dav, storage: store, path: '/N/a.md', onChange() {} }) });

describe('editing a note', () => {
  it('saves the text exactly, and Windows line ends stay', async () => {
    const dav = fakeDav({ '/N/a.md': 'one\r\ntwo  \r\n' });
    const { s } = await start(dav);
    expect(s.state.text).toBe('one\ntwo  \n');
    s.edit('one\ntwo  \n* three\n');
    await s.save();
    expect(dav.store.get('/N/a.md').text).toBe('one\r\ntwo  \r\n* three\r\n');
    await s.close();
  });
  it('opening and closing writes nothing', async () => {
    const dav = fakeDav({ '/N/a.md': 'one' });
    const { s } = await start(dav);
    await s.close();
    expect(dav.puts).toBe(0);
  });
  it('never overwrites a version it has not seen', async () => {
    for (const [choice, result] of [['mine', 'mine'], ['theirs', 'theirs']]) {
      const dav = fakeDav({ '/N/a.md': 'one' });
      const { s } = await start(dav);
      dav.store.set('/N/a.md', { text: 'theirs', etag: 'other' });
      s.edit('mine');
      await s.save();
      expect(s.state.conflict?.text).toBe('theirs');
      expect(dav.store.get('/N/a.md').text).toBe('theirs');
      await s.resolve(choice);
      await s.save();
      expect(dav.store.get('/N/a.md').text).toBe(result);
      expect(s.state.text).toBe(result);
      expect(s.state.conflict).toBeFalsy();
      await s.close();
    }
  });
  it('keeps a draft when saving fails, and gets it back', async () => {
    const dav = fakeDav({ '/N/a.md': 'one' });
    const { s, store } = await start(dav);
    dav.fail = new DavError('unreachable');
    s.edit('one more');
    await s.save();
    expect(s.state.status).toBe('error');
    await s.close();
    expect(dav.store.get('/N/a.md').text).toBe('one');
    dav.fail = null;
    const again = await start(dav, store);
    expect(again.s.state.text).toBe('one more');
    await again.s.save();
    expect(dav.store.get('/N/a.md').text).toBe('one more');
    await again.s.close();
    expect([...store.m.keys()]).toEqual([]);
  });
  it('takes a newer version when nothing is unsaved', async () => {
    const dav = fakeDav({ '/N/a.md': 'one' });
    const { s } = await start(dav);
    dav.store.set('/N/a.md', { text: 'newer', etag: 'other' });
    await s.refresh();
    expect(s.state.text).toBe('newer');
    await s.close();
  });
});

describe('the trash', () => {
  const folder = (id, name) => ({ id, name, kind: 'folder' });
  const TREE = { '': [folder('n', 'Notes'), folder('d', 'Documents')], n: [folder('w', 'Work')], w: [folder('i', 'Ideas')], i: [], d: [] };
  const api = { files: { list: async (id) => { const l = TREE[id ?? '']; if (!l) throw new Error(`files.list: no file or folder with id "${id}"`); return l; } } };
  /** A drive in memory: `files` maps paths to texts. */
  const drive = (files) => {
    const list = async (dir) => {
      const below = Object.keys(files).filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1).split('/'));
      const names = new Map(below.map(([name, ...rest]) => [name, rest.length > 0]));
      return [...names].map(([name, isDir]) => ({ name, path: `${dir}/${name}`, folder: isDir, etag: 'e' }));
    };
    const dav = {
      emptied: [],
      list,
      read: async (p) => (p in files ? { text: files[p], etag: 'e' } : null),
      mkdirs: async () => {},
      move: async (from, to) => {
        for (const p of Object.keys(files)) if (p === from || p.startsWith(`${from}/`)) { files[to + p.slice(from.length)] = files[p]; delete files[p]; }
      },
      removeEmpty: async (p) => { if (!(await list(p)).length) dav.emptied.push(p); },
    };
    return dav;
  };

  it('lists only what came from the notes folder', async () => {
    const { notes } = await listTrash(api, drive({
      '/.Trash/1000000000001~n/Top.md': '',
      '/.Trash/1000000000002~i/Deep.txt': '',
      '/.Trash/1000000000002~i/photo.jpg': '',
      '/.Trash/1000000000003~d/Letter.md': '',
      '/.Trash/1000000000004~/Root.md': '',
      '/.Trash/1000000000005~gone/Lost.md': '',
      '/.Trash/1000000000005~gone/Lost.txt': '',
      '/.Trash/1000000000006~_/New.md': '',
      '/.Trash/other/x.md': '',
    }), '/Notes');
    expect(notes.map((x) => [x.title, x.category])).toEqual([['New', null], ['Lost', null], ['Deep', 'Work/Ideas'], ['Top', '']]);
    expect(notes[2].modified).toBe(1000000000002);
  });

  it('reads only the newest deletes', async () => {
    const files = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`/.Trash/${1000000000000 + i}~n/${i}.md`, '']));
    const { notes, more } = await listTrash(api, drive(files), '/Notes');
    expect([notes.length, notes[0].title, more]).toEqual([100, '100', true]);
  });

  it('puts a note back with its images, beside one of the same name', async () => {
    const files = {
      '/.Trash/1000000000001~w/A.md': '![x](.attachments.1/x.png)', '/.Trash/1000000000001~w/.attachments.1/x.png': 'image', '/Notes/Work/A.md': 'another',
    };
    const dav = drive(files);
    expect(await restoreNote(dav, '/Notes', { path: '/.Trash/1000000000001~w/A.md', title: 'A', category: 'Work' })).toBe('/Notes/Work/A (2).md');
    expect(files).toEqual({ '/Notes/Work/A.md': 'another', '/Notes/Work/A (2).md': '![x](.attachments.1/x.png)', '/Notes/Work/.attachments.1/x.png': 'image' });
    expect(dav.emptied).toEqual(['/.Trash/1000000000001~w']);
  });

  it('puts a note without a known category at the top, and leaves the rest of its delete alone', async () => {
    const files = { '/.Trash/1000000000001~gone/A.md': '', '/.Trash/1000000000001~gone/B.pdf': '' };
    const dav = drive(files);
    expect(await restoreNote(dav, '/Notes', { path: '/.Trash/1000000000001~gone/A.md', title: 'A', category: null })).toBe('/Notes/A.md');
    expect(Object.keys(files).sort()).toEqual(['/.Trash/1000000000001~gone/B.pdf', '/Notes/A.md']);
    expect(dav.emptied).toEqual([]);
  });
});
