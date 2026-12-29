# Notes for Bulwark

Markdown notes in the [Bulwark webmail](https://github.com/bulwarkmail/webmail),
kept as plain files in a folder (`Notes`) of your mail server's Files. It reads
a Nextcloud Notes folder as it is.

![A note in the editor, with the list by date and the categories](docs/editor.png)

- Subfolders are categories, nested as deep as you like. Drag a note onto one.
- "All notes" lists by date (today, yesterday, last week, months, years), favorites first.
- The editor shows the Markdown itself, styled in place, with working task boxes and the note's images.
- Preview (Ctrl+/) also reads what Nextcloud Text writes: callouts, details, `==marks==`, `__underline__`, footnotes, tables with line breaks, wiki links, front matter.
- Zen mode fills the screen.
- Paste, drop or pick images; they go to `.attachments.<number>/` next to the note, as in Nextcloud Notes.
- Saves by itself a moment after typing. A note that changed somewhere else is never overwritten: you see both versions and choose.
- Deleted notes go to the Files trash, with their images. Trash, below the categories, lists them, shows them, and puts them back.

Nothing reformats a note: the editor changes a file only where you type.

| Preview | Dark | Phone |
|---|---|---|
| ![Preview](docs/preview.png) | ![Dark theme](docs/dark.png) | <img src="docs/phone-note.png" alt="On a phone" width="260"> |

This is an early version, and an independent project: it isn't made or
endorsed by the Bulwark, Stalwart or Nextcloud projects.

## Install

It needs the full Bulwark (not Lite), 1.26 or newer, and Stalwart.

<a href="https://connector.bulwarkmail.org/admin_extension?slug=notes">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://connector.bulwarkmail.org/badges/admin_extension-dark.svg">
    <img alt="Install in Bulwark" src="https://connector.bulwarkmail.org/badges/admin_extension.svg">
  </picture>
</a>

The button opens Notes in your own Bulwark's marketplace, where an
administrator can install it. To install it by hand instead:

1. Download `notes.zip` from the [latest release](https://github.com/logic/bulwark-notes/releases/latest).
2. In Bulwark, as an administrator, open Admin > Plugins and upload it.
   Plugins are off by default, so turn them on there first.

Either way, each user then opens Notes, presses Connect once and enters a
password (an app password if they use two-factor sign-in). It stays on the
webmail server.

If the webmail reaches Stalwart at a private address, allow it in
`PLUGIN_PROXY_PRIVATE_ORIGINS`, and set the plugin's "Mail server address"
where it differs from the address users have.

It asks for a password because the plugin API's own file calls cut long texts
off, keep a trash copy of every save, and can't refuse to overwrite a newer
version. WebDAV does all three properly.

## Coming from Nextcloud Notes

Copy the Notes folder into Files any way you like, and it works. To keep the
dates and favorites too, use `import-from-nextcloud.py` (Python 3, nothing to
install). It copies the folder over WebDAV byte for byte and reads every file
back. It only reads from Nextcloud, and only shows what it would do until you
add `--do`.

## Permissions

| Permission | Why |
|---|---|
| `http:proxy` | Reads and writes the notes over WebDAV on your own mail server, through the webmail. It contacts no other server. |
| `files:read`, `files:write` | Finds, moves and renames notes in Files, so they keep their dates. |
| `account:read` | Knows whose notes to open when you have several accounts. |
| `ui:app-page` | The Notes page. |
| `ui:commands` | "New note" among the webmail's commands. |
| `ui:fullscreen` | Zen mode. |

## Not there

Offline editing, version history, sharing, and rendered math (shown as source).
Bulwark's mobile app has no plugins yet; the webmail in a phone's browser works.

## Build and test

```sh
npm ci
npm run build   # dist/ and notes.zip
npm test
```

`e2e/` drives a real webmail and Stalwart with the tools of
[bulwarkmail/plugins](https://github.com/bulwarkmail/plugins). Clone this
repository into a checkout of that one as `notes/`, build it, start its
`test-env/`, run `node notes/e2e/seed.mjs` (it replaces the test user's Notes
folder), then `npx playwright test -c e2e/playwright.config.mjs notes/`.

## Releasing

1. Describe the changes in `CHANGELOG.md` under the new version, and commit.
2. `npm version minor` (or `patch`, `major`) sets the version in `package.json`
   and `manifest.json`, commits and tags.
3. `git push --follow-tags`. GitHub Actions tests the tag, builds `notes.zip`
   publishes the release with the changelog's section, and submits it to
   [Bulwark's extension directory](https://extensions.bulwarkmail.org), where a
   reviewer approves it.

## License

[AGPL-3.0-only](LICENSE), like Bulwark. Parts are adapted from Nextcloud Text,
Nextcloud Notes and the Bulwark plugins; [NOTICE](NOTICE) says which, and
[THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) lists the bundled packages.
