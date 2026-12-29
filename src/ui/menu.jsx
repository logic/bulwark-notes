// The open note's menu, drawn inside the page.
//
// The kit's Menu is drawn by the app around the page, which refuses it, and
// says nothing, once the window came back to the front with the focus still
// in the page. This one has the whole page to open in, so nothing cuts it off.

import { useEffect, useRef, useState } from 'react';
import { Icon, ToolbarButton } from '@plugin-host/ui';

/** @param items { id, label, icon, danger, onSelect }, or { kind: 'header', label } or { kind: 'separator' } */
export function PageMenu({ label, items }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const list = useRef(null);

  const close = (refocus) => {
    setOpen(false);
    if (refocus) root.current?.querySelector('button')?.focus();
  };

  useEffect(() => {
    if (!open) return;
    list.current.querySelector('button')?.focus();
    const outside = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const away = () => setOpen(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', away);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('blur', away); };
  }, [open]);

  const onKeyDown = (e) => {
    const rows = [...list.current.querySelectorAll('button')];
    const at = rows.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to !== undefined) rows[(to + rows.length) % rows.length].focus();
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') { close(false); return; }
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <span className="nb-menu" ref={root}>
      <ToolbarButton compact icon="dots-vertical" label={label} active={open} onClick={() => setOpen((o) => !o)} />
      {open && (
        <div className="nb-menulist" role="menu" aria-label={label} ref={list} onKeyDown={onKeyDown}>
          {items.map((item, i) => {
            if (item.kind === 'separator') return <hr key={i} />;
            if (item.kind === 'header') return <div key={i} className="nb-menuhead">{item.label}</div>;
            return (
              <button key={item.id} type="button" role="menuitem" tabIndex={-1} className={item.danger ? 'danger' : undefined} onClick={() => { close(true); item.onSelect(); }}>
                <Icon name={item.icon} /><span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}
