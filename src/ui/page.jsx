// The Notes page: categories, the list, and the open note.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, ErrorState, Icon, Loading, RowAction, SearchInput } from '@plugin-host/ui';
import { CREDENTIAL, DavError, TRASH, createDav, findDrive } from '../lib/dav.js';
import { ownApi } from '../lib/login.js';
import {
  META_FILE, baseName, categoryOf, cleanCategory, attachmentFolders, dirName, extensionOf, freeName,
  groupNotes, inCategory, isNoteFile, join, normalize, safeTitle, sortNotes, titleFromText, titleOf,
} from '../lib/notes.js';
import { openSession } from '../lib/session.js';
import { MAX_DELETES, listTrash, restoreNote } from '../lib/trash.js';
import { NoteView } from './note.jsx';
import { CSS } from './styles.js';
import { DeletedNote } from './trash.jsx';

const REFRESH_MS = 60_000;
const LIST_KEY = 'list';

const toNote = (root) => (f) => ({ path: f.path, etag: f.etag, modified: f.modified, title: titleOf(f.path), category: categoryOf(f.path, root) });

export function errorText(t, err) {
  const known = ['auth', 'unreachable', 'locked', 'quota', 'too_large', 'encoding', 'rate_limited', 'gone', 'changed', 'not_connected'];
  return known.includes(err?.code) ? t(`error.${err.code}`) : t('error.unknown', { detail: String(err?.detail || err?.message || err) });
}

/** The Notes folder as the page needs it, on top of WebDAV. */
function useNotebook(api, t, root, extension) {
  const [phase, setPhase] = useState({ name: 'loading' });
  const [notes, setNotes] = useState([]);
  const [folders, setFolders] = useState([]);
  const [favorites, setFavorites] = useState(new Set());
  const dav = useRef(null);
  const meta = useRef({ etag: null, data: {} });
  const running = useRef(null);

  const refresh = useCallback(() => {
    running.current ??= (async () => {
      try {
        if (!dav.current) {
          const drive = await findDrive(api);
          if (!drive) { setPhase({ name: 'connect' }); return; }
          dav.current = createDav(api, drive);
        }
        const [{ files, folders: dirs }, stored] = await Promise.all([dav.current.walk(root), dav.current.read(join(root, META_FILE)).catch(() => null)]);
        const list = files.filter((f) => isNoteFile(f.name)).map(toNote(root));
        let data = {};
        try { data = JSON.parse(stored?.text ?? '{}') ?? {}; } catch { /* not ours to repair: favorites stay off */ }
        meta.current = { etag: stored?.etag ?? null, data };
        const names = dirs.map((d) => d.path.slice(root.length + 1)).sort((a, b) => a.localeCompare(b));
        const starred = new Set((Array.isArray(data.favorites) ? data.favorites : []).map((p) => join(root, p)));
        setNotes(list); setFolders(names); setFavorites(starred);
        setPhase({ name: 'ready' });
        api.storage.set(LIST_KEY, { root, notes: list.slice(0, 1000), folders: names, favorites: [...starred] }).catch(() => {});
      } catch (error) {
        if (error?.code === 'not_connected') { dav.current = null; setPhase({ name: 'connect' }); }
        // A list that is already there stays; the next refresh tries again.
        else setPhase((p) => (p.name === 'ready' && error.code !== 'auth' ? p : { name: 'error', error }));
      } finally {
        running.current = null;
      }
    })();
    return running.current;
  }, [api, root]);

  useEffect(() => {
    let live = true;
    dav.current = null;
    api.storage.get(LIST_KEY).then((seen) => {
      if (!live || seen?.root !== root) return;
      setNotes((now) => (now.length ? now : seen.notes));
      setFolders((now) => (now.length ? now : seen.folders));
      setFavorites((now) => (now.size ? now : new Set(seen.favorites)));
    }).catch(() => {});
    void refresh();
    const tick = setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH_MS);
    const seen = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', seen);
    return () => { live = false; clearInterval(tick); document.removeEventListener('visibilitychange', seen); };
  }, [api, root, refresh]);

  /** Change the favorites in the file the other devices read, too. */
  const updateFavorites = useCallback(async (change) => {
    setFavorites((now) => { const next = new Set(now); change(next); return next; });
    for (let tries = 0; tries < 3; tries++) {
      const { etag, data } = meta.current;
      const next = new Set((Array.isArray(data.favorites) ? data.favorites : []).map((p) => join(root, p)));
      change(next);
      const updated = { ...data, favorites: [...next].map((p) => p.slice(root.length + 1)).sort() };
      try {
        await dav.current.mkdirs(root);
        meta.current = { data: updated, etag: await dav.current.write(join(root, META_FILE), `${JSON.stringify(updated, null, 2)}\n`, { etag, type: 'application/json' }) };
        return;
      } catch (err) {
        if (err.code !== 'changed') throw err;
        const fresh = await dav.current.read(join(root, META_FILE));
        meta.current = { etag: fresh?.etag ?? null, data: fresh ? JSON.parse(fresh.text) : {} };
      }
    }
  }, [root]);

  const put = useCallback((note, oldPath = note.path) => {
    setNotes((list) => [...list.filter((n) => n.path !== oldPath && n.path !== note.path), note]);
  }, []);

  const taken = async (dir) => ((await dav.current.list(dir)) ?? []).map((e) => e.name);

  return {
    phase, notes, folders, favorites, dav, refresh, put, updateFavorites,

    async connect() {
      // The files are on the mail server the user is signed in to: only the
      // password is left to type.
      const account = (await api.user.getAccounts().catch(() => [])).find((a) => a.isActive);
      const server = (await api.config.get().catch(() => null))?.serverUrl || account?.serverUrl;
      const res = await api.proxy.connect(CREDENTIAL, { mode: 'password', ...(server && { server }), ...(account?.username && { username: account.username }) });
      if (!res?.connected) return;
      dav.current = null;
      setPhase({ name: 'loading' });
      await refresh();
    },

    async create(category, title = '', text = '') {
      if (!dav.current) await refresh();
      if (!dav.current) throw new DavError('not_connected');
      const dir = join(root, category);
      await dav.current.mkdirs(dir);
      const path = join(dir, freeName(safeTitle(title) || t('newNote'), extension, await taken(dir)));
      const etag = await dav.current.write(path, text, { etag: null });
      put({ path, etag, modified: Date.now(), title: titleOf(path), category });
      return path;
    },

    async addCategory(name) {
      await dav.current.mkdirs(join(root, name));
      setFolders((list) => [...new Set([...list, ...name.split('/').map((_, i, all) => all.slice(0, i + 1).join('/'))])].sort((a, b) => a.localeCompare(b)));
    },

    /** Move a note's file, its favorite mark, and the folders with its images. */
    async relocate(from, to, text) {
      if (from === to) return to;
      const dirs = [dirName(from), dirName(to)];
      if (dirs[0] !== dirs[1]) await dav.current.mkdirs(dirs[1]);
      await dav.current.relocate(from, to);
      if (dirs[0] !== dirs[1]) {
        for (const folder of attachmentFolders(text)) {
          await dav.current.move(join(dirs[0], folder), join(dirs[1], folder)).catch((err) => { if (err.code !== 'gone') throw err; });
        }
      }
      if (favorites.has(from)) await updateFavorites((set) => { if (set.delete(from)) set.add(to); });
      const entry = await dav.current.entry(to);
      put({ ...toNote(root)({ path: to, etag: entry?.etag, modified: entry?.modified ?? Date.now() }) }, from);
      return to;
    },

    async freePath(dir, title, ext) {
      return join(dir, freeName(title, ext, await taken(dir)));
    },

    /**
     * Files' trash lists a note without its (hidden) image folder. When the
     * note was restored alone, bring its images back, too.
     */
    async restoreImages(path, text) {
      const wanted = attachmentFolders(text);
      if (!wanted.length) return false;
      const dir = dirName(path);
      const there = await taken(dir);
      const missing = new Set(wanted.filter((f) => !there.includes(f)));
      if (!missing.size) return false;
      const batches = ((await dav.current.list(TRASH)) ?? []).map((e) => e.name).filter((n) => /^\d{10,}~/.test(n)).sort().reverse().slice(0, 50);
      let restored = false;
      for (const batch of batches) {
        if (!missing.size) break;
        for (const name of await taken(join(TRASH, batch))) {
          if (!missing.delete(name)) continue;
          await dav.current.move(join(TRASH, batch, name), join(dir, name));
          restored = true;
        }
      }
      return restored;
    },

    async remove(path, text) {
      const dir = dirName(path);
      const there = new Set(await taken(dir));
      const images = attachmentFolders(text).filter((f) => there.has(f)).map((f) => join(dir, f));
      await dav.current.trash([path, ...images]);
      setNotes((list) => list.filter((n) => n.path !== path));
      if (favorites.has(path)) await updateFavorites((set) => set.delete(path));
    },
  };
}

/** Search in titles at once, and in the texts as they come in (kept by version). */
function useTextSearch(dav, notes, query) {
  const texts = useRef(new Map());
  const [, redraw] = useState(0);
  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const missing = words.length ? notes.filter((n) => !texts.current.has(`${n.path} ${n.etag}`)) : [];
  const pending = useRef([]);
  pending.current = missing;
  const active = words.length > 0;
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    const worker = async () => {
      while (live && pending.current.length) {
        const note = pending.current.shift();
        const key = `${note.path} ${note.etag}`;
        if (texts.current.has(key)) continue;
        texts.current.set(key, '');
        try {
          texts.current.set(key, (await dav.current.read(note.path))?.text.toLowerCase() ?? '');
        } catch (err) {
          if (err.code === 'rate_limited' || err.code === 'unreachable') {
            texts.current.delete(key);
            await new Promise((r) => { setTimeout(r, 5000); });
          }
        }
        if (live) redraw((n) => n + 1);
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]);
    return () => { live = false; };
  }, [active, notes, dav]);
  const matches = (note) => {
    const text = `${note.title}\n${note.category ?? ''}\n`.toLowerCase() + (texts.current.get(`${note.path} ${note.etag}`) ?? '');
    return words.every((w) => text.includes(w));
  };
  return { matches, missing: missing.length };
}

const NONE = [];

const layoutFor = (width) => (width < 640 ? 'phone' : width < 1000 ? 'narrow' : '');

export function NotesPage({ path: route }) {
  // One api for the life of the page: it belongs to the account active now.
  const [api] = useState(() => ownApi(require('@plugin-host')));
  const { t } = api.i18n;
  const settings = api.plugin.settings ?? {};
  const root = normalize(settings.folder || 'Notes');
  const extension = settings.extension || '.md';
  const book = useNotebook(api, t, root, extension);
  const { notes, folders, favorites, phase, dav } = book;

  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [session, setSession] = useState(null);
  const [note, setNote] = useState(null);
  const [opening, setOpening] = useState(null);
  const [reading, setReading] = useState(false);
  const [zen, setZen] = useState(false);
  const [drop, setDrop] = useState(null);
  const [layout, setLayout] = useState(() => layoutFor(window.innerWidth));
  // Null while the notes are shown, `notes` null while the trash is read.
  const [trash, setTrash] = useState(null);
  const [deleted, setDeleted] = useState(null);
  const current = useRef(null);
  const turn = useRef(0);
  const wantsNew = useRef(false);

  useEffect(() => {
    const onResize = () => setLayout(layoutFor(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const fail = useCallback((err) => { if (err?.code !== 'switched') void api.toast.error(errorText(t, err)); }, [api, t]);
  const run = (work) => Promise.resolve().then(work).catch(fail);

  const open = useCallback(async (path, { isNew = false } = {}) => {
    const mine = ++turn.current;
    setDeleted(null);
    setOpening(path);
    setReading(true);
    try {
      await current.current?.close();
      // The remembered list is there before the connection is.
      if (!dav.current) await book.refresh();
      if (!dav.current || mine !== turn.current) return;
      const next = await openSession({
        dav: dav.current, storage: api.storage, path,
        onChange: (state) => { if (current.current?.id === mine) setNote(state); },
      });
      if (mine !== turn.current) { await next?.close(); return; }
      if (!next) { fail(new DavError('gone')); current.current = null; setSession(null); setNote(null); void book.refresh(); return; }
      next.id = mine;
      next.isNew = isNew;
      current.current = next;
      setNote(next.state);
      setSession(next);
      void book.restoreImages(path, next.state.text).then((restored) => { if (restored && mine === turn.current) void open(path); }, () => {});
      if (next.state.recovered) void api.toast.info(t('draft.recovered'));
    } catch (err) {
      if (mine === turn.current) { current.current = null; setSession(null); setNote(null); }
      fail(err);
    } finally {
      if (mine === turn.current) setOpening(null);
    }
  }, [api, dav, fail, t, book.refresh]);

  const closeNote = useCallback(async () => {
    turn.current++;
    const old = current.current;
    current.current = null;
    setSession(null); setNote(null); setDeleted(null); setReading(false); setZen(false);
    await old?.close();
  }, []);

  // Leaving the page or hiding the tab saves at once instead of in a moment.
  useEffect(() => {
    const hidden = () => { if (document.hidden) void current.current?.save(); else void current.current?.refresh().catch(() => {}); };
    document.addEventListener('visibilitychange', hidden);
    const tick = setInterval(() => { if (!document.hidden) void current.current?.refresh().catch(() => {}); }, 30_000);
    return () => { document.removeEventListener('visibilitychange', hidden); clearInterval(tick); void current.current?.close(); };
  }, []);

  // The list shows a note's new date as soon as it is saved.
  useEffect(() => {
    if (note?.status !== 'saved' || !session?.edited) return;
    session.edited = false;
    book.put({ path: note.path, etag: `saved ${Date.now()}`, modified: Date.now(), title: titleOf(note.path), category: categoryOf(note.path, root) });
  }, [note, session, root, book.put]);

  const newNote = useCallback(() => run(async () => {
    setQuery('');
    setTrash(null);
    await open(await book.create(selected ?? ''), { isNew: true });
  }), [selected, open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (route === 'new') wantsNew.current = true; }, [route]);
  useEffect(() => {
    if (phase.name !== 'ready' || !wantsNew.current) return;
    wantsNew.current = false;
    void newNote();
  }, [phase, route, newNote]);

  /** Rename or move: through the open session where it is the open note, so no save goes to the old name. */
  const relocate = (path, target) => run(async () => {
    const move = async (from, text) => {
      const to = await target(from);
      return book.relocate(from, to, text);
    };
    if (current.current?.state.path === path) {
      const { text } = current.current.state;
      if (!(await current.current.relocate((from) => move(from, text)))) throw current.current.state.error ?? new DavError('changed');
    } else await move(path, (await dav.current.read(path))?.text ?? '');
  });

  // A new note takes its name from its first line, once the user has left it.
  const firstLine = session?.isNew && note ? titleFromText(note.text.split('\n').length > 1 ? note.text : '') : '';
  useEffect(() => {
    if (!firstLine || !session?.isNew || firstLine === titleOf(session.state.path)) return undefined;
    const timer = setTimeout(() => {
      const { path } = session.state;
      if (session.isNew && current.current === session) void relocate(path, (from) => book.freePath(dirName(from), firstLine, extensionOf(from)));
    }, 1500);
    return () => clearTimeout(timer);
  }, [firstLine, session]); // eslint-disable-line react-hooks/exhaustive-deps

  const askRename = (path) => run(async () => {
    const values = await api.ui.prompt({ title: t('rename.title'), confirmLabel: t('rename'), cancelLabel: t('cancel'), fields: [{ name: 'title', label: t('name'), type: 'text', placeholder: titleOf(path), required: true }] });
    const title = safeTitle(values?.title ?? '');
    if (!title || title === titleOf(path)) return;
    if (current.current) current.current.isNew = false;
    await relocate(path, (from) => join(dirName(from), title + extensionOf(from)));
  });

  const moveTo = (path, category) => relocate(path, async (from) => (
    dirName(from) === join(root, category) ? from : book.freePath(join(root, category), titleOf(from), extensionOf(from))));

  const askCategory = (path) => run(async () => {
    const values = await api.ui.prompt({ title: t('move'), message: t('move.text'), confirmLabel: t('move'), cancelLabel: t('cancel'), fields: [{ name: 'category', label: t('category'), type: 'text', placeholder: categoryOf(path, root) || t('uncategorized') }] });
    if (!values) return;
    const category = cleanCategory(values.category);
    if (category) await book.addCategory(category);
    await moveTo(path, category);
  });

  const addCategory = () => run(async () => {
    const values = await api.ui.prompt({ title: t('newCategory'), message: t('newCategory.text'), confirmLabel: t('create'), cancelLabel: t('cancel'), fields: [{ name: 'category', label: t('category'), type: 'text', placeholder: 'Work/Ideas', required: true }] });
    const category = cleanCategory(values?.category);
    if (!category) return;
    await book.addCategory(category);
    setSelected(category);
  });

  const remove = (path) => run(async () => {
    if (!(await api.ui.confirm({ title: t('delete.title', { title: titleOf(path) }), message: t('delete.text'), confirmLabel: t('delete'), cancelLabel: t('cancel'), danger: true }))) return;
    const isOpen = current.current?.state.path === path;
    const text = isOpen ? current.current.state.text : (await dav.current.read(path))?.text ?? '';
    if (isOpen) await closeNote();
    await book.remove(path, text);
    if (trash) void readTrash();
  });

  const pick = (category) => { setTrash(null); setDeleted(null); setSelected(category); };

  const readTrash = () => run(async () => {
    if (!dav.current) await book.refresh();
    if (!dav.current) throw new DavError('not_connected');
    const found = await listTrash(api, dav.current, root);
    setTrash((now) => now && found); // unless the user left it meanwhile
  }).then(() => setTrash((now) => (now && !now.notes ? null : now)));

  const openTrash = () => {
    setSelected(null);
    setTrash((now) => now ?? { notes: null, more: false });
    void readTrash();
  };

  const openDeleted = (item) => run(async () => {
    await closeNote();
    setDeleted(item);
    setReading(true);
  });

  const restore = (item) => run(async () => {
    try {
      const path = await restoreNote(dav.current, root, item);
      void api.toast.success(t('trash.restored', { title: titleOf(path), category: item.category || t('uncategorized') }));
      setDeleted(null);
      setReading(false);
    } finally {
      await Promise.all([readTrash(), book.refresh()]);
    }
  });

  const toggleFavorite = (path) => run(() => book.updateFavorites((set) => { if (!set.delete(path)) set.add(path); }));

  const noteMenu = (path) => [
    { id: 'favorite', label: t(favorites.has(path) ? 'favorite.remove' : 'favorite.add'), icon: 'star', onSelect: () => toggleFavorite(path) },
    { id: 'rename', label: t('rename'), icon: 'pencil', onSelect: () => askRename(path) },
    { kind: 'separator' },
    { kind: 'header', label: t('move') },
    ...['', ...folders].slice(0, 12).filter((c) => c !== categoryOf(path, root)).map((c, i) => ({ id: `to-${i}`, label: c || t('uncategorized'), icon: 'folder', onSelect: () => moveTo(path, c) })),
    { id: 'move', label: `${t('newCategory')}…`, icon: 'folder-plus', onSelect: () => askCategory(path) },
    { kind: 'separator' },
    { id: 'delete', label: t('delete'), icon: 'trash', danger: true, onSelect: () => remove(path) },
  ];

  const listed = trash ? trash.notes ?? NONE : notes;
  const search = useTextSearch(dav, listed, query);
  const locale = document.documentElement.lang || undefined;
  const shown = sortNotes(listed.filter((n) => (trash || inCategory(n.category, selected)) && search.matches(n)), favorites);
  const groups = groupNotes(shown, { selected, favorites, now: new Date(), t, locale });
  const hasLoose = notes.some((n) => n.category === '');
  const count = (category) => notes.filter((n) => inCategory(n.category, category)).length;
  const shortDate = (modified) => {
    const date = new Date(modified);
    return date.toDateString() === new Date().toDateString()
      ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date)
      : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(date);
  };

  const whereFrom = (item) => (item.category === null ? t('trash.unknown') : item.category || t('uncategorized'));

  const dropOn = (category) => ({
    onDragOver: (e) => { if (e.dataTransfer.types.includes('text/x-note')) { e.preventDefault(); setDrop(category); } },
    onDragLeave: () => setDrop(null),
    onDrop: (e) => { e.preventDefault(); setDrop(null); const path = e.dataTransfer.getData('text/x-note'); if (path) void moveTo(path, category); },
  });

  if (phase.name === 'connect') return <EmptyState icon="notebook" title={t('connect.title')} description={t('connect.text')} actions={<Button onClick={() => run(() => book.connect())}>{t('connect.button')}</Button>} />;
  if (phase.name === 'error') {
    return (
      <ErrorState title={t('error.title')} description={errorText(t, phase.error)} onRetry={() => { void book.refresh(); }}
        actions={phase.error?.code === 'auth' ? <Button variant="secondary" onClick={() => run(() => book.connect())}>{t('connect.button')}</Button> : null} />
    );
  }
  if (phase.name === 'loading' && !notes.length) return <Loading />;

  const categoryRow = (category, label, icon) => (
    <button key={category ?? '*'} type="button" className={`nb-row${!trash && selected === category ? ' on' : ''}${drop === category && category !== null ? ' drop' : ''}`}
      aria-current={(!trash && selected === category) || undefined} style={category ? { paddingInlineStart: `${0.5 + category.split('/').length * 0.9 - 0.9}rem` } : undefined}
      onClick={() => pick(category)} {...(category === null ? {} : dropOn(category))}>
      <Icon name={icon} /><span className="grow">{label}</span><span className="nb-count">{count(category)}</span>
    </button>
  );

  return (
    <div className={`notes ${zen ? 'zen' : layout}${reading ? ' reading' : ''}`}>
      <style>{CSS}</style>
      <nav className="nb-cats" aria-label={t('categories')}>
        <div className="nb-new"><Button icon="plus" onClick={newNote}>{t('newNote')}</Button></div>
        <div className="nb-scroll">
          {categoryRow(null, t('all'), 'clock')}
          <div className="nb-caption"><span>{t('categories')}</span><RowAction icon="folder-plus" label={t('newCategory')} onClick={addCategory} /></div>
          {hasLoose && categoryRow('', t('uncategorized'), 'folder')}
          {folders.map((c) => categoryRow(c, baseName(`/${c}`), 'folder'))}
        </div>
        <button type="button" className={`nb-row${trash ? ' on' : ''}`} aria-current={!!trash || undefined} onClick={openTrash}><Icon name="trash" /><span className="grow">{t('trash')}</span></button>
      </nav>

      <section className="nb-list" aria-label={t('page.title')}>
        <div className="nb-head">
          {layout !== '' && (
            <div className="nb-headrow">
              <select aria-label={t('categories')} value={trash ? '/' : selected ?? '*'} onChange={(e) => (e.target.value === '/' ? openTrash() : pick(e.target.value === '*' ? null : e.target.value))}>
                <option value="*">{t('all')}</option>
                {hasLoose && <option value="">{t('uncategorized')}</option>}
                {folders.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value="/">{t('trash')}</option>
              </select>
              <Button icon="plus" size="icon" aria-label={t('newNote')} title={t('newNote')} onClick={newNote} />
            </div>
          )}
          <SearchInput value={query} onChange={setQuery} placeholder={t('search')} label={t('search')} className="w-full" />
        </div>
        <div className="nb-scroll">
          {query && search.missing > 0 && <div className="nb-hint" role="status">{t('searching', { left: search.missing })}</div>}
          {groups.map((group) => (
            <div key={group.label || '-'}>
              {group.label && <h2 className="nb-group">{group.label}</h2>}
              {group.items.map((n) => (
                <div key={n.path} className={`nb-item${(opening ?? deleted?.path ?? note?.path) === n.path ? ' on' : ''}`}>
                  <button type="button" draggable={!trash} aria-current={(deleted ?? note)?.path === n.path || undefined}
                    onDragStart={(e) => { e.dataTransfer.setData('text/x-note', n.path); e.dataTransfer.effectAllowed = 'move'; }}
                    onClick={() => { if (trash) void openDeleted(n); else if (note?.path === n.path) setReading(true); else void open(n.path); }}>
                    <span className="nb-line"><b>{n.title}</b><small>{shortDate(n.modified)}</small></span>
                    {trash && <small className="nb-in">{whereFrom(n)}</small>}
                    {!trash && selected === null && n.category && <small className="nb-in">{n.category}</small>}
                  </button>
                </div>
              ))}
            </div>
          ))}
          {trash?.more && <div className="nb-hint">{t('trash.more', { count: MAX_DELETES })}</div>}
          {trash && !trash.notes && <Loading />}
          {!shown.length && !(query && search.missing) && !(trash && !trash.notes) && (query
            ? <EmptyState compact icon="search" title={t('empty.search')} />
            : trash ? <EmptyState compact icon="trash" title={t('trash.empty')} description={t('trash.text')} />
            : <EmptyState compact icon="notebook" title={t('empty.title')} description={t('empty.text', { folder: root })} />)}
        </div>
      </section>

      {deleted
        ? (
          <DeletedNote key={deleted.path} api={api} t={t} dav={dav.current} root={root} item={deleted} from={whereFrom(deleted)}
            date={shortDate(deleted.modified)} phone={layout === 'phone'} onBack={closeNote} onError={fail} onRestore={() => restore(deleted)} />
        )
        : session && note
        ? (
          <NoteView key={session.id} api={api} t={t} dav={dav.current} session={session} note={note} category={categoryOf(note.path, root)}
            zen={zen} setZen={setZen} phone={layout === 'phone'} startInPreview={settings.openIn === 'settings.preview' && !session.isNew}
            menu={noteMenu(note.path)} onBack={closeNote} onError={fail} notes={notes} onOpen={open}
            onEdit={(text) => { session.edited = true; session.edit(text); }}
            onKeepBoth={() => run(async () => {
              const mine = session.state.text;
              const copy = await book.create(categoryOf(note.path, root), t('conflict.copy', { title: titleOf(note.path) }), mine);
              await session.resolve('theirs');
              await open(copy);
            })} />
        )
        : <main className="nb-note"><div className="nb-empty">{opening ? <Loading /> : <EmptyState icon="edit" title={t('pick')} />}</div></main>}
    </div>
  );
}
