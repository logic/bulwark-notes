// The open note: editor or preview, images, zen mode, and the choice
// between two versions when the note changed somewhere else.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ToolbarButton } from '@plugin-host/ui';
import { commands, createEditor } from '../lib/editor.js';
import { render } from '../lib/markdown.js';
import { PageMenu } from './menu.jsx';
import { attachmentFolders, dirName, encodeLink, extensionOf, isNoteFile, join, resolveLink, titleOf, toggleTask, wordCount } from '../lib/notes.js';

const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.avif': 'image/avif' };
const typeOf = (path) => TYPES[extensionOf(path).toLowerCase()] ?? 'application/octet-stream';

/** Images of the open note as blob: addresses, each fetched once. */
export function useImages(dav, session) {
  const cache = useRef(new Map());
  useEffect(() => () => { for (const p of cache.current.values()) p.then((url) => URL.revokeObjectURL(url), () => {}); cache.current.clear(); }, []);
  return useCallback((src) => {
    if (/^data:image\//i.test(src)) return Promise.resolve(src);
    const path = resolveLink(session.state.path, src);
    if (!path) return Promise.reject(new Error('not a file'));
    // By its link and not its place: a note moves together with its images.
    if (!cache.current.has(src)) {
      const load = dav.readBytes(path).then((bytes) => URL.createObjectURL(new Blob([bytes], { type: typeOf(path) })));
      load.catch(() => cache.current.delete(src));
      cache.current.set(src, load);
    }
    return cache.current.get(src);
  }, [dav, session]);
}

export function NoteView({ api, t, dav, session, note, category, zen, setZen, phone, startInPreview, menu, onBack, onEdit, onError, onKeepBoth, notes, onOpen }) {
  const [preview, setPreview] = useState(startInPreview);
  const main = useRef(null);
  const host = useRef(null);
  const editor = useRef(null);
  const picker = useRef(null);
  const loadImage = useImages(dav, session);

  const followLink = useCallback((href, wiki) => {
    if (/^https?:\/\//i.test(href)) { void api.ui.openExternalUrl(href); return; }
    const byName = wiki && notes.find((n) => [n.title, n.path.slice(n.path.lastIndexOf('/') + 1), n.category ? `${n.category}/${n.title}` : n.title].some((x) => x.toLowerCase() === wiki.toLowerCase()));
    const path = byName ? byName.path : wiki ? null : resolveLink(note.path, href);
    if (path && isNoteFile(path.slice(path.lastIndexOf('/') + 1))) void onOpen(path);
    else if (path) {
      dav.readBytes(path).then((content) => api.ui.openExternalUrl && triggerDownload(content, path)).catch(onError);
    }
  }, [api, dav, note.path, notes, onOpen, onError]);

  /** Put files into the note's .attachments folder and link them where the cursor is. */
  const addFiles = useCallback(async (files, at) => {
    try {
      const dir = dirName(session.state.path);
      // Named as Nextcloud Notes names them, so a folder also moves back there.
      const folder = attachmentFolders(session.state.text)[0] ?? `.attachments.${Date.now()}`;
      await dav.mkdirs(join(dir, folder));
      let links = '';
      for (const file of files) {
        const ext = extensionOf(file.name || '') || `.${(file.type.split('/')[1] || 'bin').replace(/\W.*$/, '')}`;
        const stem = (titleOf(`/${file.name || 'image'}`).replace(/[\\/:*?"<>|\[\]]/g, '') || 'image').slice(0, 80);
        const bytes = await file.arrayBuffer();
        for (let n = 1; ; n++) {
          const name = `${stem}${n > 1 ? ` (${n})` : ''}${ext}`;
          try {
            await dav.write(join(dir, folder, name), bytes, { etag: null, type: file.type || typeOf(name) });
            links += `![${stem}](${folder}/${encodeLink(name)})\n`;
            break;
          } catch (err) { if (err.code !== 'changed' || n > 50) throw err; }
        }
      }
      const { view } = editor.current;
      const pos = Math.min(at ?? view.state.selection.main.to, view.state.doc.length);
      editor.current.insert((view.state.doc.lineAt(pos).from === pos ? '' : '\n') + links, pos);
    } catch (err) { onError(err); }
  }, [dav, session, onError]);

  const togglePreview = useCallback(() => setPreview((p) => !p), []);
  const on = useRef({});
  on.current = { change: onEdit, save: () => session.save(), preview: togglePreview, files: addFiles, link: (href) => followLink(href), loadImage };
  useEffect(() => {
    const call = (name) => (...args) => on.current[name](...args);
    const ed = createEditor(host.current, { text: session.state.text, hint: t('write'), on: Object.fromEntries(['change', 'save', 'preview', 'files', 'link', 'loadImage'].map((n) => [n, call(n)])) });
    editor.current = ed;
    if (!startInPreview && !phone) ed.view.focus();
    return () => ed.destroy();
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  // Text that came from elsewhere: a newer version, a task ticked in the preview.
  useEffect(() => { editor.current?.setText(note.text); }, [note.text]);
  useEffect(() => { editor.current?.setReadOnly(!!note.conflict); }, [note.conflict]);
  useEffect(() => { if (!preview && !phone) editor.current?.view.focus(); }, [preview, phone]);

  useEffect(() => {
    const keys = (e) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey)) { if (e.key === 'Escape' && zen && !document.fullscreenElement) setZen(false); return; }
      if (e.key === '/') { e.preventDefault(); togglePreview(); }
      if (e.key === 's') { e.preventDefault(); void session.save(); }
    };
    // Escape and the browser's own button leave full screen without asking us.
    const screen = () => { if (!document.fullscreenElement) setZen(false); };
    document.addEventListener('keydown', keys);
    document.addEventListener('fullscreenchange', screen);
    return () => { document.removeEventListener('keydown', keys); document.removeEventListener('fullscreenchange', screen); };
  }, [zen, setZen, togglePreview, session]);

  const toggleZen = async () => {
    if (zen) {
      if (document.fullscreenElement) await document.exitFullscreen();
      setZen(false);
    } else {
      setZen(true);
      // Where full screen isn't allowed the note still fills the page.
      await main.current.requestFullscreen?.().catch(() => {});
    }
    if (!preview) editor.current?.view.focus();
  };

  const words = useMemo(() => wordCount(note.text), [note.text]);
  const format = (name) => <ToolbarButton key={name} compact icon={{ heading: 'h-1', strike: 'strikethrough', ordered: 'list-numbers', task: 'checklist' }[name] ?? name} label={t(`f.${name}`)} onClick={() => commands[name](editor.current.view)} />;

  return (
    <main ref={main} className={`nb-note${zen ? ' zen' : ''}`}>
      <div className="nb-bar">
        {phone && !zen && <ToolbarButton compact icon="arrow-left" label={t('back')} onClick={onBack} />}
        <div className="nb-title" title={titleOf(note.path)}>{titleOf(note.path)}{!phone && !zen && category && <small>{category}</small>}</div>
        <span className={`nb-status ${note.status}`} role="status" title={note.error ? String(note.error.message) : undefined}>
          {!phone && note.status === 'saved' ? `${words === 1 ? t('words.one') : t('words', { count: words })} · ` : ''}{t(`status.${note.status}`)}
        </span>
        <ToolbarButton compact icon={preview ? 'pencil' : 'eye'} label={t(preview ? 'edit' : 'preview')} onClick={togglePreview} />
        <ToolbarButton compact icon={zen ? 'minimize' : 'maximize'} label={t(zen ? 'zen.exit' : 'zen')} onClick={toggleZen} />
        {!zen && <PageMenu label={t('more')} items={menu} />}
      </div>
      {!preview && !note.conflict && (
        <div className="nb-format" role="toolbar">
          {['heading', 'bold', 'italic', 'strike', 'list', 'ordered', 'task', 'quote', 'code', 'link'].map(format)}
          <ToolbarButton compact icon="photo" label={t('image.insert')} onClick={() => picker.current.click()} />
          <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) void addFiles(files); }} />
        </div>
      )}
      {note.status === 'error' && <div className="nb-banner" role="alert"><span>{errorLine(t, note.error)}</span><Button size="sm" variant="secondary" onClick={() => session.save()}>{t('retry')}</Button></div>}
      {note.conflict && <Conflict t={t} note={note} session={session} onKeepBoth={onKeepBoth} onClose={onBack} onError={onError} />}
      <div ref={host} className="nb-body" hidden={preview || !!note.conflict} />
      {preview && !note.conflict && <Preview t={t} text={note.text} loadImage={loadImage} onLink={followLink} onTask={(line) => onEdit(toggleTask(note.text, line))} />}
    </main>
  );
}

const errorLine = (t, err) => {
  const text = t(`error.${err?.code}`);
  return text === `error.${err?.code}` || err?.code === 'unknown' ? t('error.unknown', { detail: err?.detail || String(err?.message ?? err) }) : text;
};

function triggerDownload(content, path) {
  const url = URL.createObjectURL(new Blob([content]));
  const a = Object.assign(document.createElement('a'), { href: url, download: path.slice(path.lastIndexOf('/') + 1) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function Preview({ t, text, loadImage, onLink, onTask }) {
  const root = useRef(null);
  const html = useMemo(() => ({ __html: render(text) }), [text]);
  useEffect(() => {
    let live = true;
    for (const img of root.current.querySelectorAll('img[data-src]')) {
      loadImage(img.dataset.src).then((url) => { if (live) img.src = url; }, () => {
        if (live) img.replaceWith(Object.assign(document.createElement('span'), { className: 'missing', textContent: t('image.missing', { name: img.alt || img.dataset.src }) }));
      });
    }
    return () => { live = false; };
  }, [html, loadImage, t]);
  const click = (e) => {
    const box = e.target.closest('input[data-line]');
    if (box) { if (onTask) onTask(Number(box.dataset.line)); else e.preventDefault(); return; }
    const link = e.target.closest('a[href]');
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute('href');
    if (link.dataset.wiki) onLink(href, link.dataset.wiki);
    else if (href.startsWith('#')) root.current.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"], [id="h-${CSS.escape(decodeURIComponent(href.slice(1)))}"]`)?.scrollIntoView();
    else onLink(href);
  };
  return <div className="nb-body"><div ref={root} className="nb-preview" onClick={click}><article className="md" dangerouslySetInnerHTML={html} /></div></div>;
}

/** The lines only one of the two versions has are marked. */
function Version({ title, text, other }) {
  const known = new Set(other.split('\n'));
  return <div><h3>{title}</h3><pre>{text.split('\n').map((line, i) => (known.has(line) ? `${line}\n` : <mark key={i}>{`${line}\n`}</mark>))}</pre></div>;
}

function Conflict({ t, note, session, onKeepBoth, onClose, onError }) {
  const { gone, text = '' } = note.conflict;
  const choose = (choice) => session.resolve(choice).catch(onError);
  return (
    <div className="nb-conflict" role="alertdialog" aria-label={t('conflict.title')}>
      <h2>{t('conflict.title')}</h2>
      <p>{t(gone ? 'conflict.goneText' : 'conflict.text')}</p>
      <div className="nb-versions">
        <Version title={t('conflict.mine')} text={note.text} other={gone ? note.text : text} />
        {!gone && <Version title={t('conflict.theirs')} text={text} other={note.text} />}
      </div>
      <div className="nb-buttons">
        <Button onClick={() => choose('mine')}>{t(gone ? 'conflict.saveAgain' : 'conflict.keepMine')}</Button>
        {!gone && <Button variant="secondary" onClick={() => choose('theirs')}>{t('conflict.keepTheirs')}</Button>}
        {!gone && <Button variant="secondary" onClick={onKeepBoth}>{t('conflict.keepBoth')}</Button>}
        {gone && <Button variant="secondary" onClick={onClose}>{t('conflict.close')}</Button>}
      </div>
    </div>
  );
}
