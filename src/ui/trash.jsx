// A deleted note: its preview, and the button that brings it back.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Loading, ToolbarButton } from '@plugin-host/ui';
import { DavError } from '../lib/dav.js';
import { join, baseName } from '../lib/notes.js';
import { Preview, useImages } from './note.jsx';

export function DeletedNote({ api, t, dav, root, item, from, date, phone, onBack, onError, onRestore }) {
  const [text, setText] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    dav.read(item.path).then((file) => { if (!file) throw new DavError('gone'); if (live) setText(file.text); })
      .catch((err) => { if (live) { setText(''); onError(err); } });
    return () => { live = false; };
  }, [dav, item.path, onError]);

  // Files leaves the images where they were; this page puts them in the trash, too.
  const inTrash = useImages(dav, useMemo(() => ({ state: { path: item.path } }), [item.path]));
  const inPlace = useImages(dav, useMemo(() => ({ state: { path: join(root, item.category ?? '', baseName(item.path)) } }), [root, item]));
  const loadImage = useCallback((src) => inTrash(src).catch(() => inPlace(src)), [inTrash, inPlace]);

  const onLink = useCallback((href) => { if (/^https?:\/\//i.test(href)) void api.ui.openExternalUrl(href); }, [api]);

  return (
    <main className="nb-note">
      <div className="nb-bar">
        {phone && <ToolbarButton compact icon="arrow-left" label={t('back')} onClick={onBack} />}
        <div className="nb-title" title={item.title}>{item.title}{!phone && <small>{from}</small>}</div>
        {!phone && <span className="nb-status">{t('trash.deleted', { date })}</span>}
        <Button size="sm" disabled={busy} onClick={() => { setBusy(true); void onRestore().finally(() => setBusy(false)); }}>{t('trash.restore')}</Button>
      </div>
      {text === null ? <Loading /> : <Preview t={t} text={text} loadImage={loadImage} onLink={onLink} />}
    </main>
  );
}
