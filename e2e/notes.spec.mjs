// Runs against the test environment, with the notes of e2e/seed.mjs.
import { expect, test } from '@playwright/test';
import { BASE, adminApi, installPlugin, setPluginConfig } from '../../e2e/helpers.mjs';
import { openApp } from '../../e2e/app.mjs';
import { fillConnectDialog, frameWith } from '../../e2e/services.mjs';

const SERVER = process.env.NOTES_SERVER || 'http://localhost:18025';
const AUTH = `Basic ${Buffer.from('alice@example.org:test-pass-123').toString('base64')}`;
const SHOTS = process.env.NOTES_SHOTS;
const dav = (method, path, body, headers = {}) => fetch(`${SERVER}/dav/file/alice%40example.org/${path.split('/').map(encodeURIComponent).join('/')}`, { method, body, headers: { authorization: AUTH, ...headers } });
const fileText = async (path) => { const r = await dav('GET', path); return r.ok ? r.text() : `HTTP ${r.status}`; };

test.setTimeout(60_000);

// A production webmail only lets its page reach https mail servers; the one
// for tests has none. Only the webmail's own pages get the exception: the
// plugin's frame keeps its policy.
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/version-check|favicon/.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
  await page.route((url) => url.origin === new URL(BASE).origin && !/\/(?:api|_next)\/|sandbox/.test(url.pathname), async (route) => {
    if (route.request().resourceType() !== 'document' || route.request().frame().parentFrame()) return route.fallback();
    const response = await route.fetch({ maxRedirects: 0 });
    const headers = response.headers();
    if (headers['content-security-policy']) headers['content-security-policy'] = headers['content-security-policy'].replace('connect-src', `connect-src ${new URL(SERVER).origin}`);
    return route.fulfill({ response, headers });
  });
});

async function notes(page, options = {}) {
  await openApp(page, { plugin: 'notes', path: '/apps/notes/notes', width: 1280, ...options });
  let frame = await frameWith(page, 'notes', '.nb-item, button:has-text("Connect")');
  const connect = frame.getByRole('button', { name: 'Connect' });
  if (await connect.count()) {
    await connect.click();
    await fillConnectDialog(page, { title: 'Mail server files', key: 'test-pass-123', server: SERVER });
    frame = await frameWith(page, 'notes', '.nb-item');
  }
  await frame.locator('.nb-item').first().waitFor();
  return frame;
}
async function shoot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  const later = page.getByRole('button', { name: 'Not now' });
  if (await later.waitFor({ timeout: 8000 }).then(() => true, () => false)) { await later.click(); await page.waitForTimeout(400); }
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
const item = (frame, title) => frame.locator('.nb-item > button', { has: frame.locator('b', { hasText: new RegExp(`^${title}$`) }) });
const saved = (frame) => expect(frame.locator('.nb-status')).toContainText('Saved', { timeout: 15_000 });

test('install', async () => {
  const api = await adminApi();
  await installPlugin(api, 'notes');
  await setPluginConfig(api, 'notes', 'serverUrl', SERVER);
});

test('lists by date, by category; shows images; edits and saves', async ({ page }) => {
  const frame = await notes(page);
  await expect(frame.locator('.nb-group').first()).toHaveText('Favorites');
  await expect(frame.locator('.nb-item')).toHaveCount(9);
  await item(frame, 'Garden plan').click();
  await expect(frame.locator('.cm-image')).toHaveJSProperty('naturalWidth', 900);
  await shoot(page, '1-editor');
  const before = await fileText('Notes/Garden plan.md');
  await frame.locator('.cm-task').nth(2).click();
  await saved(frame);
  await expect.poll(() => fileText('Notes/Garden plan.md')).toBe(before.replace('- [ ] Start', '- [x] Start'));
  await frame.getByRole('button', { name: /^Preview/ }).click();
  await expect(frame.locator('.md img')).toHaveJSProperty('naturalWidth', 900);
  await shoot(page, '2-preview');
  await frame.locator('.md input').nth(2).click();
  await expect.poll(() => fileText('Notes/Garden plan.md'), { timeout: 15_000 }).toBe(before);
  await frame.locator('.nb-row', { hasText: 'Computers' }).click();
  await expect(frame.locator('.nb-item')).toHaveCount(2);
  await item(frame, 'Nextcloud flavour').click();
  await expect(frame.locator('.nb-title')).toContainText('Nextcloud flavour');
  await frame.getByRole('button', { name: /^Preview/ }).click();
  await frame.locator('.md details summary').click();
  await shoot(page, '3-flavour');
  await frame.locator('.md a[data-wiki]').click();
  await expect(frame.locator('.nb-title')).toContainText('Garden plan');
});

test('new note is named after its first line; image upload; move; delete', async ({ page }) => {
  const frame = await notes(page);
  await frame.locator('.nb-row', { hasText: 'Travel' }).click();
  await frame.getByRole('button', { name: 'New note' }).click();
  await frame.locator('.cm-content').click();
  await page.keyboard.type('# Train ideas\nNight train to Vienna\n', { delay: 15 });
  await expect(frame.locator('.nb-title')).toContainText('Train ideas', { timeout: 15_000 });
  await page.keyboard.type('and back', { delay: 15 });
  await expect.poll(() => fileText('Notes/Travel/Train ideas.md'), { timeout: 15_000 }).toBe('# Train ideas\nNight train to Vienna\nand back');
  const bytes = Buffer.from(await (await dav('GET', 'Notes/.attachments.4711/Bed layout.png')).arrayBuffer());
  await frame.locator('input[type=file]').setInputFiles({ name: 'map of (it).png', mimeType: 'image/png', buffer: bytes });
  await expect(frame.locator('.cm-image')).toHaveJSProperty('naturalWidth', 900);
  await saved(frame);
  const text = await fileText('Notes/Travel/Train ideas.md');
  const folder = /\.attachments\.\d+/.exec(text)[0];
  expect((await dav('GET', `Notes/Travel/${folder}/map of (it).png`)).status).toBe(200);

  await frame.getByRole('button', { name: 'More' }).click();
  await frame.getByRole('menuitem', { name: 'Recipes', exact: true }).click();
  await expect.poll(async () => (await dav('GET', `Notes/Recipes/${folder}/map of (it).png`)).status, { timeout: 15_000 }).toBe(200);
  expect(await fileText('Notes/Recipes/Train ideas.md')).toBe(text);
  expect((await dav('GET', 'Notes/Travel/Train ideas.md')).status).toBe(404);

  await frame.locator('.nb-row', { hasText: 'All notes' }).click();
  await frame.getByRole('button', { name: 'More' }).click();
  await frame.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Delete' }).click();
  await expect(item(frame, 'Train ideas')).toHaveCount(0);
  await expect.poll(async () => (await dav('GET', 'Notes/Recipes/Train ideas.md')).status).toBe(404);
  const trash = await (await dav('PROPFIND', '.Trash', undefined, { Depth: '1' })).text();
  expect(trash).toContain('.Trash/');
});

test('a change from elsewhere is never overwritten', async ({ page }) => {
  const frame = await notes(page);
  await item(frame, 'Shopping').click();
  await expect(frame.locator('.cm-content')).toContainText('Olive oil');
  await dav('PUT', 'Notes/Shopping.md', '- [ ] Coffee\n- [x] Flour\n- [ ] Olive oil\n- [ ] Lemons (from the phone)\n');
  await frame.locator('.cm-line').nth(2).click();
  await page.keyboard.press('End');
  await page.keyboard.type(', the good one');
  await expect(frame.locator('.nb-conflict')).toBeVisible({ timeout: 15_000 });
  await shoot(page, '5-conflict');
  expect(await fileText('Notes/Shopping.md')).toContain('Lemons');
  await frame.getByRole('button', { name: 'Keep both' }).click();
  await expect(frame.locator('.nb-title')).not.toHaveText(/^Shopping/ , { timeout: 100 }).catch(() => {});
  await expect.poll(async () => frame.locator('.nb-item b', { hasText: 'Shopping' }).count(), { timeout: 15_000 }).toBe(2);
  expect(await fileText('Notes/Shopping.md')).toContain('Lemons');
  await expect(frame.locator('.cm-content')).toContainText('the good one');
});

test('search looks inside notes; zen mode and dark theme', async ({ page }) => {
  const frame = await notes(page, { theme: 'dark' });
  await frame.getByRole('searchbox').or(frame.getByPlaceholder(/search/i)).first().fill('vienna');
  await expect(frame.locator('.nb-item')).toHaveCount(0, { timeout: 20_000 });
  await frame.getByPlaceholder(/search/i).fill('san marzano');
  await expect(frame.locator('.nb-item')).toHaveCount(1, { timeout: 20_000 });
  await item(frame, 'Garden plan').click();
  await expect(frame.locator('.cm-image')).toBeVisible();
  await frame.getByPlaceholder(/search/i).fill('');
  await shoot(page, '6-dark');
  await frame.getByRole('button', { name: /zen|distraction|full/i }).click();
  await expect(frame.locator('.nb-note.zen')).toBeVisible();
  expect(await frame.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await shoot(page, '4-zen');
  await frame.evaluate(() => document.exitFullscreen());
  await expect(frame.locator('.nb-note.zen')).toHaveCount(0);
});

test('phone', async ({ page }) => {
  const frame = await notes(page, { width: 390 });
  await shoot(page, '7-phone-list');
  await item(frame, 'Garden plan').click();
  await expect(frame.locator('.cm-image')).toBeVisible();
  await shoot(page, '8-phone-note');
  await frame.getByRole('button', { name: 'Back' }).click();
  await expect(frame.locator('.nb-item').first()).toBeVisible();
});

test('dragging a note to a category, pasting an image, restoring from the trash', async ({ page }) => {
  const frame = await notes(page);
  await item(frame, 'Lisbon').dragTo(frame.locator('.nb-row', { hasText: 'Recipes' }));
  await expect.poll(async () => (await dav('GET', 'Notes/Recipes/Lisbon.md')).status, { timeout: 15_000 }).toBe(200);
  await item(frame, 'Lisbon').click();
  await expect(frame.locator('.cm-content')).toContainText('Tram 28');
  const bytes = [...new Uint8Array(await (await dav('GET', 'Notes/.attachments.4711/Bed layout.png')).arrayBuffer())];
  await frame.locator('.cm-content').evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([new Uint8Array(data)], 'image.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(frame.locator('.cm-image')).toHaveJSProperty('naturalWidth', 900);
  await saved(frame);
  const text = await fileText('Notes/Recipes/Lisbon.md');
  const image = /\((\.attachments\.\d+\/image\.png)\)/.exec(text)[1];
  await frame.getByRole('button', { name: 'More' }).click();
  await frame.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => (await dav('GET', `Notes/Recipes/${image}`)).status, { timeout: 15_000 }).toBe(404);

  await page.goto(`${BASE}/files`);
  await page.getByText('Notes', { exact: true }).last().waitFor();
  await page.waitForTimeout(1500);
  await page.getByText('Trash', { exact: true }).last().click();
  await page.getByText('Lisbon.md', { exact: true }).last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Restore' }).click();
  await expect.poll(() => fileText('Notes/Recipes/Lisbon.md'), { timeout: 15_000 }).toBe(text);
  // The trash doesn't show the hidden image folder; opening the note brings it back.
  expect((await dav('GET', `Notes/Recipes/${image}`)).status).toBe(404);
  await page.goto(`${BASE}/apps/notes/notes`);
  const again = await frameWith(page, 'notes', '.nb-item');
  // The remembered list shows first, with the note where it was before the move.
  await expect(again.locator('.nb-item', { hasText: 'Lisbon' })).toContainText('Recipes');
  await item(again, 'Lisbon').click();
  await expect(again.locator('.cm-image')).toHaveJSProperty('naturalWidth', 900, { timeout: 15_000 });
  expect((await dav('GET', `Notes/Recipes/${image}`)).status).toBe(200);
});

test('the menu opens when the window came back with the focus in the page', async ({ page }) => {
  // Playwright's pages always count as focused, so say otherwise.
  await page.addInitScript(() => {
    if (window.top !== window) return;
    let away = false;
    const focused = Document.prototype.hasFocus;
    Document.prototype.hasFocus = function hasFocus() { return !away && focused.call(this); };
    window.leaveWindow = (left) => { away = left; window.dispatchEvent(new Event(left ? 'blur' : 'focus')); };
  });
  const frame = await notes(page);
  await item(frame, 'Garden plan').click();
  await frame.locator('.cm-content').click();
  await page.evaluate(() => window.leaveWindow(true));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.leaveWindow(false));
  await frame.getByRole('button', { name: 'More' }).click();
  await expect(frame.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(frame.getByRole('menuitem')).toHaveCount(0);
});

test('the trash shows only deleted notes, and restores one with its images', async ({ page }) => {
  // Made before the webmail lists the files, so it knows their folders.
  const png = Buffer.from(await (await dav('GET', 'Notes/.attachments.4711/Bed layout.png')).arrayBuffer());
  for (const dir of ['Letters', 'Notes/Trips', 'Notes/Trips/.attachments.77', 'Notes/Short lived']) await dav('MKCOL', dir);
  await dav('PUT', 'Notes/Trips/.attachments.77/map.png', png);
  await dav('PUT', 'Notes/Trips/Porto.md', '# Porto\n\n![map](.attachments.77/map.png)\n\n- [ ] Book\n');
  await dav('PUT', 'Notes/Short lived/Orphan.md', 'My category goes, too.\n');
  await dav('PUT', 'Letters/Private letter.md', 'Not a note.\n');
  const frame = await notes(page);
  const remove = async (title) => {
    await item(frame, title).click();
    await expect(frame.locator('.nb-title')).toContainText(title);
    await frame.getByRole('button', { name: 'More' }).click();
    await frame.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Delete' }).click();
    await expect(item(frame, title)).toHaveCount(0);
  };
  await remove('Porto');
  await remove('Orphan');
  await expect.poll(async () => (await dav('GET', 'Notes/Short lived/Orphan.md')).status).toBe(404);
  await dav('DELETE', 'Notes/Short lived');
  // The other file, deleted in Files.
  await page.goto(`${BASE}/files`);
  await page.getByText('Letters', { exact: true }).last().dblclick();
  await page.getByText('Private letter.md', { exact: true }).last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Delete|trash/i }).click();
  const sure = page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /Delete|trash/i });
  if (await sure.waitFor({ timeout: 3000 }).then(() => true, () => false)) await sure.click();
  await expect.poll(async () => (await dav('GET', 'Letters/Private letter.md')).status).toBe(404);

  await page.goto(`${BASE}/apps/notes/notes`);
  const again = await frameWith(page, 'notes', '.nb-item');
  await again.locator('.nb-row', { hasText: 'Trash' }).click();
  await expect(item(again, 'Porto')).toContainText('Trips');
  await expect(item(again, 'Orphan')).toContainText('Unknown category');
  await expect(item(again, 'Private letter')).toHaveCount(0);
  await expect(item(again, 'Garden plan')).toHaveCount(0);

  await item(again, 'Porto').click();
  await expect(again.locator('.md img')).toHaveJSProperty('naturalWidth', 900);
  await again.locator('.md input').click();
  await expect(again.locator('.md input')).not.toBeChecked();
  await shoot(page, '9-trash');
  await again.getByRole('button', { name: 'Restore' }).click();
  await expect(item(again, 'Porto')).toHaveCount(0);
  expect(await fileText('Notes/Trips/Porto.md')).toContain('# Porto');
  expect((await dav('GET', 'Notes/Trips/.attachments.77/map.png')).status).toBe(200);

  await item(again, 'Orphan').click();
  await again.getByRole('button', { name: 'Restore' }).click();
  await expect.poll(() => fileText('Notes/Orphan.md')).toContain('My category');
  await again.locator('.nb-row', { hasText: 'All notes' }).click();
  await item(again, 'Porto').click();
  await expect(again.locator('.cm-image')).toHaveJSProperty('naturalWidth', 900);
});
