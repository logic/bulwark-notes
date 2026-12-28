// One open note: autosave that never overwrites a version it hasn't seen,
// and a copy of unsaved text in the browser until the server has it.

import { dirName } from './notes.js';

const IDLE_MS = 1500;
const MAX_WAIT_MS = 10_000;
const RETRY_MS = 15_000;
const DRAFT_MS = 300;
/** Plugin storage holds 1 MB for everything. */
const DRAFT_LIMIT = 200_000;

export const draftKey = (path) => `draft:${path}`;

async function readNote(dav, path) {
  const file = await dav.read(path);
  return file && { etag: file.etag, text: file.text.replace(/\r\n?/g, '\n'), crlf: /\r\n/.test(file.text) && !/[^\r]\n/.test(file.text) };
}

export async function openSession({ dav, storage, path, onChange, timers = globalThis }) {
  const file = await readNote(dav, path);
  if (!file) return null;
  // The editor works with \n; a file from Windows gets its \r\n back.
  const { crlf } = file;

  let state = { path, text: file.text, status: 'saved', error: null, conflict: null, recovered: false };
  // The version on the server this text started from.
  let base = { text: file.text, etag: file.etag };
  let running = null;
  let timer = null;
  let draftTimer = null;
  let dirtySince = 0;
  let closed = false;

  const set = (patch) => { state = { ...state, ...patch }; onChange?.(state); };
  const dirty = () => state.text !== base.text;

  async function putDraft() {
    timers.clearTimeout(draftTimer);
    draftTimer = null;
    try {
      if (dirty() && state.text.length <= DRAFT_LIMIT) await storage.set(draftKey(state.path), { text: state.text, etag: base.etag });
      else await storage.remove(draftKey(state.path));
    } catch { /* storage full or blocked: the save still runs */ }
  }

  function schedule(delay) {
    timers.clearTimeout(timer);
    timer = timers.setTimeout(() => { void session.save(); }, delay);
  }

  async function writeOnce() {
    const text = state.text;
    set({ status: 'saving' });
    try {
      base = { text, etag: await dav.write(state.path, crlf ? text.replace(/\n/g, '\r\n') : text, { etag: base.etag }) };
    } catch (err) {
      if (err.code !== 'changed' && err.code !== 'gone') throw err;
      const theirs = await readNote(dav, state.path);
      // Only the version number moved (a rename), or an answer to our own save got lost.
      if (theirs && (theirs.text === base.text || theirs.text === text)) {
        base = theirs;
        return;
      }
      set({ status: 'conflict', conflict: theirs ? { text: theirs.text, etag: theirs.etag } : { gone: true } });
    }
  }

  const session = {
    get state() { return state; },
    dirty,

    edit(text) {
      if (closed || text === state.text) return;
      if (!dirty()) dirtySince = Date.now();
      set({ text, ...(state.conflict ? {} : { status: 'unsaved', error: null }) });
      if (!draftTimer) draftTimer = timers.setTimeout(putDraft, DRAFT_MS);
      if (!state.conflict) schedule(Math.min(IDLE_MS, Math.max(0, dirtySince + MAX_WAIT_MS - Date.now())));
    },

    /** Saves what isn't saved; resolves when that is done or has failed. */
    save() {
      timers.clearTimeout(timer);
      running ??= (async () => {
        try {
          for (let i = 0; i < 20 && dirty() && !state.conflict; i++) await writeOnce();
          if (!state.conflict) set({ status: 'saved', error: null });
          await putDraft();
        } catch (error) {
          set({ status: 'error', error });
          await putDraft();
          if (!closed) schedule(RETRY_MS);
        } finally {
          running = null;
        }
      })();
      return running;
    },

    /** Takes a newer version from the server while nothing is unsaved here. */
    async refresh() {
      if (closed || running || dirty() || state.conflict) return;
      const entry = await dav.entry(state.path);
      if (entry?.etag === base.etag) return;
      const theirs = entry && await readNote(dav, state.path);
      if (closed || running || dirty() || state.conflict) return;
      if (!theirs) set({ status: 'conflict', conflict: { gone: true } });
      else {
        base = theirs;
        set({ text: theirs.text });
      }
    },

    /** "mine" keeps this text, "theirs" the server's. */
    async resolve(choice) {
      const { conflict } = state;
      if (!conflict) return;
      if (choice === 'theirs') {
        base = { text: conflict.text, etag: conflict.etag };
        set({ text: conflict.text, conflict: null });
      } else {
        // Exactly the version the user was shown, or none where it was gone.
        if (conflict.gone) await dav.mkdirs(dirName(state.path)).catch(() => {});
        base = conflict.gone ? { text: null, etag: null } : { text: conflict.text, etag: conflict.etag };
        set({ conflict: null });
      }
      await session.save();
    },

    /** Runs `move(path)` with everything saved; it resolves to the new path. */
    async relocate(move) {
      await session.save();
      if (state.status !== 'saved') return false;
      const from = state.path;
      const to = await move(from);
      if (to === from) return true;
      await storage.remove(draftKey(from)).catch(() => {});
      base.etag = (await dav.entry(to))?.etag ?? base.etag;
      set({ path: to });
      if (dirty()) schedule(IDLE_MS);
      return true;
    },

    async close() {
      if (closed) return;
      closed = true;
      if (dirty()) {
        void putDraft();
        await session.save();
      }
      timers.clearTimeout(timer);
      timers.clearTimeout(draftTimer);
    },
  };

  const draft = await storage.get(draftKey(path)).catch(() => null);
  if (typeof draft?.text === 'string' && draft.text !== file.text) {
    set({ text: draft.text, recovered: true });
    if (draft.etag === file.etag) schedule(IDLE_MS);
    else set({ status: 'conflict', conflict: { text: file.text, etag: file.etag } });
  } else if (draft) await storage.remove(draftKey(path)).catch(() => {});

  return session;
}
