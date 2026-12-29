// SPDX-FileCopyrightText: 2019-2026 Nextcloud GmbH and Nextcloud contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Written in December 2026; the preview's typography follows Nextcloud Notes
// (EditorMarkdownIt.vue, AGPL-3.0-or-later).
//
// Layout and the preview's typography; colours are the app's own variables.
export const CSS = `
html, body { height: 100%; }
.notes { display: grid; grid-template-columns: 13rem 19rem minmax(0, 1fr); height: 100%; overflow: hidden; color: var(--color-foreground); font-size: var(--font-size-base, 14px); }
.notes > * { min-width: 0; min-height: 0; }
.nb-cats, .nb-list { display: flex; flex-direction: column; border-inline-end: 1px solid var(--color-border); overflow: hidden; }
.nb-cats { background: var(--color-sidebar, transparent); padding: 0.75rem 0.5rem; gap: 0.75rem; }
.nb-scroll { overflow-y: auto; flex: 1; min-height: 0; }
.nb-new { display: flex; padding: 0 0.25rem; } .nb-new > button { flex: 1; }
.nb-caption { display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 0.5rem 0.25rem; font-size: 0.85em; font-weight: 600; color: var(--color-muted-foreground); }
.nb-row { display: flex; align-items: center; gap: 0.5rem; width: 100%; box-sizing: border-box; min-height: 2.25rem; padding: 0.25rem 0.5rem; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.nb-row:hover, .nb-row.drop { background: var(--color-muted); }
.nb-row.on { background: var(--color-accent); color: var(--color-accent-foreground); }
.nb-row.drop { outline: 2px dashed var(--color-primary); outline-offset: -2px; }
.nb-row > span.grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nb-count { color: var(--color-muted-foreground); font-size: 0.85em; }
.nb-head { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem; border-bottom: 1px solid var(--color-border); }
.nb-head > div { width: 100%; }
.nb-group { padding: 0.75rem 0.75rem 0.25rem; margin: 0; font-size: 0.85em; font-weight: 600; color: var(--color-primary); }
.nb-item { position: relative; margin: 0 0.25rem; border-radius: 6px; }
.nb-item > button { display: block; width: 100%; padding: 0.5rem 0.6rem; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.nb-item > button:hover { background: var(--color-muted); }
.nb-item.on > button { background: var(--color-accent); color: var(--color-accent-foreground); }
.nb-line { display: flex; align-items: baseline; justify-content: space-between; gap: 0.75rem; }
.nb-item b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nb-item small { font-size: 0.85em; color: var(--color-muted-foreground); white-space: nowrap; }
.nb-item .nb-in { display: block; overflow: hidden; text-overflow: ellipsis; }
.nb-hint { padding: 0.5rem 0.75rem; font-size: 0.85em; color: var(--color-muted-foreground); }
.nb-note { display: flex; flex-direction: column; background: var(--color-background); position: relative; }
.nb-bar { display: flex; align-items: center; gap: 0.25rem; padding: 0.35rem 0.75rem; border-bottom: 1px solid var(--color-border); min-height: 2.75rem; box-sizing: border-box; }
.nb-title { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nb-title small { font-weight: 400; color: var(--color-muted-foreground); margin-inline-start: 0.6rem; }
.nb-status { font-size: 0.85em; color: var(--color-muted-foreground); white-space: nowrap; margin-inline-end: 0.35rem; }
.nb-status.error, .nb-status.conflict { color: var(--color-destructive); }
.nb-menu { position: relative; display: inline-flex; }
.nb-menulist { position: absolute; top: 100%; inset-inline-end: 0; z-index: 20; margin-top: 0.25rem; padding: 0.25rem 0; width: max-content; min-width: 11rem; max-width: min(22rem, 90vw); max-height: calc(100vh - 4rem); overflow-y: auto; background: var(--color-background); border: 1px solid var(--color-border); border-radius: 6px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.18); }
.nb-menulist button { display: flex; align-items: center; gap: 0.5rem; width: 100%; box-sizing: border-box; padding: 0.4rem 0.75rem; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; } .nb-menulist button > span { overflow-wrap: anywhere; min-width: 0; }
.nb-menulist button:hover, .nb-menulist button:focus-visible { background: var(--color-muted); outline: none; } .nb-menulist .danger:hover, .nb-menulist .danger:focus-visible, .nb-menulist .danger svg { color: var(--color-destructive); }
.nb-menulist hr { height: 1px; margin: 0.25rem 0; border: 0; background: var(--color-border); } .nb-menuhead { padding: 0.5rem 0.75rem 0.25rem; font-size: 0.85em; font-weight: 600; color: var(--color-muted-foreground); }
.notes.phone .nb-menulist button { min-height: 2.75rem; }
.nb-format { display: flex; gap: 0.1rem; padding: 0.2rem 0.6rem; border-bottom: 1px solid var(--color-border); overflow-x: auto; flex-shrink: 0; }
.nb-body { flex: 1; min-height: 0; overflow: hidden; font-size: 1.05em; }
.nb-body[hidden] { display: none; }
.nb-banner { display: flex; align-items: center; gap: 0.75rem; padding: 0.5rem 1rem; background: var(--color-muted); font-size: 0.9em; }
.nb-empty { height: 100%; display: flex; align-items: center; justify-content: center; }
.nb-conflict { flex: 1; min-height: 0; overflow: auto; padding: 1.25rem; box-sizing: border-box; }
.nb-conflict h2 { font-size: 1.2em; margin: 0 0 0.25rem; } .nb-conflict p { margin: 0 0 1rem; color: var(--color-muted-foreground); }
.nb-versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); gap: 1rem; margin-bottom: 1rem; }
.nb-versions h3 { font-size: 0.9em; margin: 0 0 0.35rem; }
.nb-versions pre { margin: 0; padding: 0.75rem; border: 1px solid var(--color-border); border-radius: 6px; max-height: 45vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
.nb-versions mark { background: color-mix(in srgb, var(--color-warning, orange) 35%, transparent); color: inherit; }
.nb-buttons { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.notes.zen { display: block; }
.notes.zen > :not(.nb-note) { display: none; }
.notes.zen .nb-note { height: 100%; }
.nb-note:fullscreen { background: var(--color-background); font-size: 1.1em; }
.zen .nb-bar { border: 0; opacity: 0.25; transition: opacity 0.2s; } .zen .nb-bar:hover, .zen .nb-bar:focus-within { opacity: 1; }
.zen .nb-format { display: none; }
.zen .nb-body { font-size: 1.15em; }
.notes.phone { display: block; }
.notes.phone > .nb-cats { display: none; }
.notes.phone > .nb-list, .notes.phone > .nb-note { height: 100%; border: 0; }
.notes.phone.reading > .nb-list, .notes.phone:not(.reading) > .nb-note { display: none; }
.notes.narrow { grid-template-columns: 17rem minmax(0, 1fr); } .notes.narrow > .nb-cats { display: none; }
.nb-headrow { display: flex; gap: 0.5rem; align-items: center; } .nb-headrow > :first-child { flex: 1; min-width: 0; }
.nb-headrow select { width: 100%; height: 2.25rem; border-radius: 6px; border: 1px solid var(--color-input); background: var(--color-background); color: inherit; font: inherit; padding: 0 0.5rem; }

.md { max-width: 46rem; margin: 0 auto; padding: 1.25rem 1.25rem 30vh; box-sizing: border-box; line-height: 1.6; overflow-wrap: break-word; }
.nb-preview { height: 100%; overflow-y: auto; }
.md > :first-child { margin-top: 0; }
.md h1, .md h2, .md h3, .md h4, .md h5, .md h6 { margin: 1.4em 0 0.5em; line-height: 1.3; font-weight: 700; } .md h1 { font-size: 1.65em; } .md h2 { font-size: 1.4em; } .md h3 { font-size: 1.2em; } .md h4 { font-size: 1.1em; }
.md a { color: var(--color-primary); } .md p, .md ul, .md ol, .md pre, .md blockquote, .md table { margin: 0 0 1em; }
.md ul, .md ol { padding-inline-start: 1.75em; } .md li > ul, .md li > ol, .md li > p { margin-bottom: 0.25em; }
.md li.task { list-style: none; margin-inline-start: -1.5em; } .md li.task input { width: 1em; height: 1em; margin: 0 0.35em 0 0; vertical-align: -0.12em; cursor: pointer; accent-color: var(--color-primary); }
.md img { display: block; max-width: 75%; border-radius: 6px; } .md .missing { color: var(--color-muted-foreground); font-style: italic; }
.md code { font-family: ui-monospace, monospace; font-size: 0.88em; background: var(--color-muted); border-radius: 4px; padding: 0.1em 0.35em; }
.md pre { background: var(--color-muted); border-radius: 6px; padding: 0.8em 1em; overflow-x: auto; } .md pre code { background: none; padding: 0; }
.md blockquote { border-inline-start: 4px solid var(--color-border); padding-inline-start: 1em; margin-inline: 0; color: var(--color-muted-foreground); }
.md table { border-collapse: collapse; display: block; overflow-x: auto; } .md th, .md td { border: 1px solid var(--color-border); padding: 0.35em 0.7em; text-align: start; } .md th { background: var(--color-muted); }
.md hr { border: 0; border-top: 1px solid var(--color-border); margin: 1.5em 0; }
.md mark { background: color-mix(in srgb, var(--color-warning, gold) 40%, transparent); color: inherit; border-radius: 2px; }
.md .callout { border-inline-start: 4px solid var(--color-info, var(--color-primary)); background: color-mix(in srgb, var(--color-info, var(--color-primary)) 10%, transparent); padding: 0.75em 1em; border-radius: 0 6px 6px 0; margin: 0 0 1em; }
.md .callout > :last-child { margin-bottom: 0; }
.md .callout.warn { border-color: var(--color-warning, orange); background: color-mix(in srgb, var(--color-warning, orange) 12%, transparent); } .md .callout.error { border-color: var(--color-destructive); background: color-mix(in srgb, var(--color-destructive) 10%, transparent); } .md .callout.success { border-color: var(--color-success, green); background: color-mix(in srgb, var(--color-success, green) 10%, transparent); }
.md details { border: 1px solid var(--color-border); border-radius: 6px; padding: 0.5em 1em; margin: 0 0 1em; } .md details > :last-child { margin-bottom: 0.25em; } .md summary { cursor: pointer; font-weight: 600; }
.md .attachment { display: inline-block; padding: 0.3em 0.7em; border: 1px solid var(--color-border); border-radius: 6px; text-decoration: none; }
.md .footnotes { font-size: 0.9em; } .md .front-matter { font-size: 0.85em; color: var(--color-muted-foreground); }
`;
