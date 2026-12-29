# Changelog

## 0.1.3

- Trash, below the categories: the notes you deleted, with their date and the category they were in. Open one to read it, and restore it together with its images. It shows only notes, also those deleted in Files. A note whose category is gone, too, is listed under "Unknown category" and goes back to the top of the notes folder. To delete for good, use the trash in Files.

## 0.1.2

- The menu of an open note (the three dots) always opens. Bulwark drew it before, and refused it without a message in some cases, for example when you came back to its window from another one.

## 0.1.1

- A smaller plugin: the parsers for HTML, CSS and JavaScript are gone. HTML inside a note is no longer coloured or completed in the editor.

## 0.1.0

The first release. Needs the full Bulwark, 1.26 or newer, and Stalwart.

- Notes as plain Markdown files in a folder of the mail server's Files, with subfolders as categories.
- A list by date with favorites first, and search inside notes.
- An editor that styles the Markdown in place, a preview, and zen mode.
- Images by paste, drop or file picker.
- Automatic saving that never overwrites a change made somewhere else.
- `import-from-nextcloud.py`, which copies a Nextcloud Notes folder with its dates and favorites.

To install it, upload `notes.zip` in Bulwark under Admin > Plugins.
