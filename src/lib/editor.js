// The editor: CodeMirror on the Markdown text itself, styled in place like
// Nextcloud Notes' plain editor (big headings, faded marks, tick boxes that
// work), with the images of the note shown below their line.

import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands';
import { markdownKeymap, markdownLanguage, pasteURLAsLink } from '@codemirror/lang-markdown';
import { HighlightStyle, LanguageSupport, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, drawSelection, keymap, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';

const highlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.65em', fontWeight: '700', lineHeight: '1.3' },
  { tag: tags.heading2, fontSize: '1.4em', fontWeight: '700', lineHeight: '1.3' },
  { tag: tags.heading3, fontSize: '1.2em', fontWeight: '700' },
  { tag: tags.heading, fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--color-primary)' },
  { tag: tags.monospace, fontFamily: 'ui-monospace, monospace', fontSize: '0.9em' },
  { tag: tags.quote, color: 'var(--color-muted-foreground)' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName], opacity: '0.45' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--color-foreground)', backgroundColor: 'transparent', fontSize: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { maxWidth: '46rem', margin: '0 auto', padding: '1.25rem 1.25rem 30vh', width: '100%', boxSizing: 'border-box', caretColor: 'var(--color-foreground)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--color-foreground)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--color-primary) 25%, transparent)' },
  '.cm-placeholder': { color: 'var(--color-muted-foreground)' },
  '.cm-codeline': { backgroundColor: 'var(--color-muted)' },
  '.cm-task': { margin: '0 0.35em 0 0', width: '1em', height: '1em', verticalAlign: '-0.12em', cursor: 'pointer', accentColor: 'var(--color-primary)' },
  '.cm-task-done': { opacity: '0.55', textDecoration: 'line-through' },
  '.cm-image': { display: 'block', maxWidth: '75%', maxHeight: '24rem', borderRadius: '6px', margin: '0.4em 0' },
  '.cm-panels': { backgroundColor: 'var(--color-background)', color: 'inherit', borderColor: 'var(--color-border)' },
  '.cm-panels input, .cm-panels button': { font: 'inherit', fontSize: '0.85em', color: 'inherit', background: 'var(--color-background)', border: '1px solid var(--color-input)', borderRadius: '4px' },
});

class TaskWidget extends WidgetType {
  constructor(done) { super(); this.done = done; }
  eq(other) { return other.done === this.done; }
  toDOM(view) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-task';
    box.checked = this.done;
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      if (view.state.readOnly) return;
      const from = view.posAtDOM(box);
      if (/^\[[ xX]\]$/.test(view.state.sliceDoc(from, from + 3))) view.dispatch({ changes: { from, to: from + 3, insert: this.done ? '[ ]' : '[x]' } });
    });
    return box;
  }
  ignoreEvent() { return true; }
}

class ImageWidget extends WidgetType {
  constructor(src, load) { super(); this.src = src; this.load = load; }
  eq(other) { return other.src === this.src; }
  toDOM(view) {
    const img = document.createElement('img');
    img.className = 'cm-image';
    img.alt = '';
    img.addEventListener('load', () => view.requestMeasure());
    this.load(this.src).then((url) => { if (url) img.src = url; else img.remove(); }, () => img.remove());
    return img;
  }
}

const IMAGE = /\.(?:jpe?g|png|gif|webp|bmp|svg|avif)$/i;

function decorate(view, loadImage) {
  const found = [];
  const { state } = view;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter(node) {
        if (node.name === 'TaskMarker') {
          const done = /x/i.test(state.sliceDoc(node.from, node.to));
          found.push(Decoration.replace({ widget: new TaskWidget(done) }).range(node.from, node.to));
          const line = state.doc.lineAt(node.from);
          if (done && line.to > node.to + 1) found.push(Decoration.mark({ class: 'cm-task-done' }).range(node.to + 1, line.to));
        } else if (node.name === 'FencedCode') {
          for (let pos = Math.max(node.from, from); pos <= Math.min(node.to, to);) {
            const line = state.doc.lineAt(pos);
            found.push(Decoration.line({ class: 'cm-codeline' }).range(line.from));
            pos = line.to + 1;
          }
        } else if (node.name === 'Image') {
          const url = node.node.getChild('URL');
          const src = url && state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
          if (src && IMAGE.test(src.split(/[?#]/)[0]) && !/^(?:https?:)?\/\//i.test(src)) {
            found.push(Decoration.widget({ widget: new ImageWidget(src, loadImage), side: 1 }).range(state.doc.lineAt(node.to).to));
          }
        }
      },
    });
  }
  return Decoration.set(found, true);
}

/** Put `mark` around each selection, or take it away again. */
const wrap = (mark, end = mark) => (view) => {
  const { state } = view;
  view.dispatch(state.update(state.changeByRange((range) => {
    const { from, to } = range;
    const outside = state.sliceDoc(from - mark.length, from) === mark && state.sliceDoc(to, to + end.length) === end
      // The * next to a selection inside **bold** isn't italic.
      && !(mark === '*' && state.sliceDoc(from - 2, from) === '**' && state.sliceDoc(from - 3, from) !== '***');
    return outside
      ? { changes: [{ from: from - mark.length, to: from }, { from: to, to: to + end.length }], range: EditorSelection.range(from - mark.length, to - mark.length) }
      : { changes: [{ from, insert: mark }, { from: to, insert: end }], range: EditorSelection.range(from + mark.length, to + mark.length) };
  }), { userEvent: 'input', scrollIntoView: true }));
  view.focus();
  return true;
};

/** Start the selected lines with what `next` gives for them. */
const lines = (next) => (view) => {
  const { state } = view;
  const changes = [];
  const { from, to } = state.selection.main;
  let n = 0;
  for (let pos = from; pos <= to;) {
    const line = state.doc.lineAt(pos);
    const [, indent, mark] = /^(\s*)((?:#{1,6}\s+|>\s?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?)/.exec(line.text);
    const start = line.from + indent.length;
    changes.push({ from: start, to: start + mark.length, insert: next(mark, n++) });
    pos = line.to + 1;
  }
  view.dispatch({ changes, userEvent: 'input', scrollIntoView: true });
  view.focus();
  return true;
};

export const commands = {
  heading: lines((m) => { const level = /^#+/.exec(m)?.[0].length ?? 0; return level >= 3 ? '' : `${'#'.repeat(level + 1)} `; }),
  bold: wrap('**'),
  italic: wrap('*'),
  strike: wrap('~~'),
  code: wrap('`'),
  quote: lines((m) => (m.startsWith('>') ? '' : '> ')),
  list: lines((m) => (/^[-*+]\s+$/.test(m) ? '' : '- ')),
  ordered: lines((m, n) => (/^\d/.test(m) ? '' : `${n + 1}. `)),
  task: lines((m) => (/\[[ xX]\]/.test(m) ? '' : '- [ ] ')),
  link(view) {
    const { from, to } = view.state.selection.main;
    const text = view.state.sliceDoc(from, to);
    const isUrl = /^https?:\/\/\S+$/.test(text);
    const insert = isUrl ? `[](${text})` : `[${text}]()`;
    const cursor = isUrl ? from + 1 : from + text.length + 3;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: cursor }, userEvent: 'input' });
    view.focus();
    return true;
  },
  find: openSearchPanel,
};

/**
 * @param on { change(text), save(), preview(), files(files, pos), link(href), loadImage(src) }
 */
export function createEditor(parent, { text, hint, on }) {
  const readOnly = new Compartment();
  let setting = false;
  const images = ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = decorate(view, on.loadImage); }
    update(u) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorate(u.view, on.loadImage);
    }
  }, { decorations: (p) => p.decorations });

  const takeFiles = (list, view, pos) => {
    const files = [...(list ?? [])];
    if (!files.length || view.state.readOnly) return false;
    on.files(files, pos);
    return true;
  };

  const extensions = [
    Prec.highest(keymap.of([
      { key: 'Mod-s', run: () => { on.save(); return true; }, preventDefault: true },
      { key: 'Mod-/', run: () => { on.preview(); return true; } },
      { key: 'Mod-b', run: commands.bold },
      { key: 'Mod-i', run: commands.italic },
      { key: 'Mod-k', run: commands.link },
      { key: 'Mod-l', run: commands.list },
      { key: 'Mod-Alt-l', run: commands.ordered },
      { key: 'Mod-h', run: commands.heading },
      { key: 'Mod-Alt-c', run: commands.code },
      { key: 'Tab', run: (view) => /^\s*(?:[-*+]|\d+[.)])\s/.test(view.state.doc.lineAt(view.state.selection.main.head).text) && indentMore(view), shift: indentLess },
    ])),
    history(), drawSelection(), search({ top: true }),
    keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap]),
    // Not markdown(): that brings the parsers for HTML, CSS and JavaScript.
    new LanguageSupport(markdownLanguage, [Prec.high(keymap.of(markdownKeymap)), pasteURLAsLink]),
    indentUnit.of('    '),
    syntaxHighlighting(highlight), images, theme, placeholder(hint),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences', 'aria-label': hint }),
    readOnly.of(EditorState.readOnly.of(false)),
    EditorView.updateListener.of((u) => { if (u.docChanged && !setting) on.change(u.state.doc.toString()); }),
    EditorView.domEventHandlers({
      paste: (e, view) => takeFiles(e.clipboardData?.files, view, view.state.selection.main.to) && (e.preventDefault(), true),
      drop: (e, view) => takeFiles(e.dataTransfer?.files, view, view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.doc.length) && (e.preventDefault(), true),
      click(e, view) {
        if (!e.ctrlKey && !e.metaKey) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        for (let node = pos !== null && syntaxTree(view.state).resolveInner(pos); node; node = node.parent) {
          const url = node.name === 'URL' ? node : node.getChild('URL');
          if (url) { on.link(view.state.sliceDoc(url.from, url.to)); return true; }
          if (node.name === 'Paragraph') break;
        }
        return false;
      },
    }),
  ];

  const view = new EditorView({ parent, state: EditorState.create({ doc: text, extensions }) });
  return {
    view,
    /** Text from outside (another device); the cursor stays where it can. */
    setText(next) {
      const old = view.state.doc.toString();
      if (next === old) return;
      let start = 0;
      while (start < next.length && next[start] === old[start]) start++;
      let end = 0;
      while (end < next.length - start && end < old.length - start && next[next.length - 1 - end] === old[old.length - 1 - end]) end++;
      setting = true;
      view.dispatch({ changes: { from: start, to: old.length - end, insert: next.slice(start, next.length - end) } });
      setting = false;
    },
    insert(insert, at) {
      const pos = Math.min(at ?? view.state.selection.main.to, view.state.doc.length);
      view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length }, userEvent: 'input', scrollIntoView: true });
      view.focus();
    },
    setReadOnly(value) { view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(value)) }); },
    destroy: () => view.destroy(),
  };
}
