// SPDX-FileCopyrightText: 2022-2026 Nextcloud GmbH and Nextcloud contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Changed for this plugin in December 2026: the rules for callouts,
// <details>, __underline__, <br> and wiki links are shortened from the ones
// in Nextcloud Text (https://github.com/nextcloud/text, src/markdownit/,
// AGPL-3.0-or-later).
//
// The preview. Nextcloud Notes has two views of the same files: its plain
// preview (markdown-it, single line breaks kept) and Nextcloud Text for rich
// editing (callouts, details, ==marks==, footnotes, __underline__, wiki
// links). This reads both. Only the preview interprets anything: the editor
// works on the text itself, so a note's Markdown is never rewritten.

import MarkdownIt from 'markdown-it';
import container from 'markdown-it-container';
import footnote from 'markdown-it-footnote';
import frontMatter from 'markdown-it-front-matter';
import mark from 'markdown-it-mark';

const CALLOUTS = ['info', 'warn', 'error', 'success', 'question'];
const IMAGE = /\.(?:jpe?g|png|gif|webp|bmp|svg|avif)$/i;

function taskLists(md) {
  md.core.ruler.after('inline', 'tasks', ({ tokens, Token }) => {
    for (let i = 2; i < tokens.length; i++) {
      const [item, , inline] = [tokens[i - 2], tokens[i - 1], tokens[i]];
      const box = inline.type === 'inline' && item.type === 'list_item_open' && /^\[([ xX\u00a0])\][ \u00a0]/.exec(inline.content);
      const first = inline.children?.[0];
      if (!box || first?.type !== 'text') continue;
      first.content = first.content.slice(box[0].length);
      const token = new Token('task', 'input', 0);
      token.meta = { line: inline.map[0], done: /x/i.test(box[1]) };
      inline.children.unshift(token);
      item.attrJoin('class', 'task');
    }
  });
  md.renderer.rules.task = (tokens, i) => `<input type="checkbox" data-line="${tokens[i].meta.line}"${tokens[i].meta.done ? ' checked' : ''}> `;
}

/** Nextcloud Text writes underline as __text__ (and bold as **text**). */
function underline(md) {
  md.inline.ruler2.after('emphasis', 'underline', ({ tokens }) => {
    for (const token of tokens) {
      if (token.markup === '__' && token.type.startsWith('strong_')) token.tag = 'u';
    }
    return false;
  });
}

/** <br>, which Nextcloud Text writes inside tables; other HTML stays text. */
function lineBreakTag(md) {
  md.inline.ruler.after('html_inline', 'br_tag', (state, silent) => {
    const m = /^<br\s*\/?>/i.exec(state.src.slice(state.pos, state.pos + 10));
    if (!m) return false;
    if (!silent) state.push('hardbreak', 'br', 0);
    state.pos += m[0].length;
    return true;
  });
}

/** [[Note]], [[Note|text]] and ![[image.png]] */
function wikiLinks(md) {
  md.inline.ruler.before('link', 'wiki', (state, silent) => {
    const m = /^(!?)\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/.exec(state.src.slice(state.pos, state.pos + 500));
    if (!m) return false;
    if (!silent) {
      const [, image, target, label] = m;
      if (image) {
        const token = state.push('image', 'img', 0);
        token.attrs = [['src', encodeURI(target)], ['alt', '']];
        token.content = target;
        token.children = [Object.assign(new state.Token('text', '', 0), { content: target })];
      } else {
        state.push('link_open', 'a', 1).attrs = [['href', '#'], ['data-wiki', target]];
        state.push('text', '', 0).content = label || target;
        state.push('link_close', 'a', -1);
      }
    }
    state.pos += m[0].length;
    return true;
  });
}

/** <details><summary>…</summary> … </details>, each tag on lines of its own. */
function details(md) {
  md.block.ruler.before('fence', 'details', (state, start, end, silent) => {
    const line = (n) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]).trim();
    const open = /^<details(\s+open(?:=(?:""|''|open))?)?>\s*(?:<summary>(.*)<\/summary>)?$/.exec(line(start));
    if (!open) return false;
    let body = start + 1;
    let summary = open[2];
    if (summary === undefined && body < end) {
      summary = /^<summary>(.*)<\/summary>$/.exec(line(body))?.[1];
      body++;
    }
    if (summary === undefined) return false;
    let depth = 1;
    let close = body;
    for (; close < end; close++) {
      if (/^<details[\s>]/.test(line(close))) depth++;
      else if (line(close) === '</details>' && --depth === 0) break;
    }
    if (close >= end) return false;
    if (silent) return true;
    const { parentType, lineMax } = state;
    state.parentType = 'reference';
    state.lineMax = close;
    const token = state.push('details_open', 'details', 1);
    if (open[1]) token.attrSet('open', '');
    state.push('summary_open', 'summary', 1);
    Object.assign(state.push('inline', '', 0), { content: summary, map: [start, start + 1], children: [] });
    state.push('summary_close', 'summary', -1);
    state.md.block.tokenize(state, body, close);
    state.push('details_close', 'details', -1);
    Object.assign(state, { parentType, lineMax, line: close + 1 });
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.use(frontMatter, () => {}).use(footnote).use(mark).use(details).use(taskLists).use(underline).use(lineBreakTag).use(wikiLinks);
for (const type of CALLOUTS) {
  md.use(container, type, { render: (tokens, i) => (tokens[i].nesting === 1 ? `<div class="callout ${type}">` : '</div>') });
}
const { escapeHtml } = md.utils;
md.renderer.rules.front_matter = (tokens, i) => `<pre class="front-matter"><code>${escapeHtml(String(tokens[i].meta))}</code></pre>`;
md.renderer.rules.heading_open = (tokens, i, options, env, self) => {
  const id = tokens[i + 1].content.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
  tokens[i].attrSet('id', `h-${id}`);
  return self.renderToken(tokens, i, options);
};
// The page fills these in: it has the files, the frame has no network.
md.renderer.rules.image = (tokens, i, options, env, self) => {
  const token = tokens[i];
  const src = token.attrGet('src') ?? '';
  const alt = self.renderInlineAsText(token.children ?? [], options, env);
  const kind = /^(?:https?:)?\/\//i.test(src) ? 'remote' : /^data:image\//i.test(src) || IMAGE.test(src.split(/[?#]/)[0]) ? 'image' : 'file';
  if (kind === 'image') return `<img data-src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`;
  return `<a class="attachment" href="${escapeHtml(src)}" data-kind="${kind}">${escapeHtml(alt || src)}</a>`;
};

export const render = (text) => md.render(text);
