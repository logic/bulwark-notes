// Notes for Bulwark: Markdown files in a folder of the mail server's Files.
// The background part only registers the page and the command; the page
// (ui/page.jsx) does the rest in a frame of its own.

import { noteLogin } from './lib/login.js';
import { NotesPage } from './ui/page.jsx';

const getApi = () => require('@plugin-host');

async function register(api) {
  const { t } = api.i18n;
  await api.ui.setPages([{ id: 'notes', title: t('page.title'), icon: 'notebook' }]);
  await api.ui.setActions('command-palette', [{ id: 'new', label: t('command.new'), icon: 'edit' }]);
}

export async function activate(api) {
  await noteLogin(api);
  await register(api);
  api.i18n.onLocaleChange?.(() => { void register(api); });
}

export const hooks = {
  async onAccountSwitch() {
    await noteLogin(getApi(), { switched: true });
  },
  onAction({ actionId }) {
    if (actionId === 'new') void getApi().ui.openPage('notes', 'new');
  },
};

export const slots = { 'app-page': { component: NotesPage, fill: true } };
