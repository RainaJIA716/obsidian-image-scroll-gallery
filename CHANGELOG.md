# Changelog

## 1.1.0

Gallery images can now show up as Bases card covers, in backlinks and in the
graph, and uploading into a freshly renamed note no longer fails.

![What's new in 1.1.0](https://raw.githubusercontent.com/RainaJIA716/obsidian-image-scroll-gallery/1.1.0/docs/whats-new-1.1.0.png)

### Gallery images can be seen outside the gallery

- **Before:** Obsidian does not index anything inside a code block, so to it a
  gallery held no images at all. A Bases cover formula built on `file.embeds`
  came up empty, an image's backlinks missed the note, and tools that count
  references before deleting an image treated it as unused.
- **Now:** a new **Gallery images property** setting (off while empty). Name a
  property and every note's gallery images are kept in it as `[[links]]`, which
  Obsidian indexes and updates on rename by itself. The property follows the
  gallery automatically: toolbar buttons, typing in the block, image renames,
  and removing the gallery all keep it in step.
- Run **Update the gallery property in all notes** once after turning it on to
  fill it in for existing galleries. The README shows a Bases cover formula that
  falls back to the property.

### Uploading after renaming a note

- **Before:** create a note (say from a template, as "Untitled"), rename it, then
  click Upload or Paste in its gallery, and you got "Cannot find the note this
  gallery belongs to." The image had already been saved to the attachment
  folder, so each try left a stray file behind.
- **Why:** Live Preview keeps a rendered block when its note is renamed, and the
  block was still holding the note's old path.
- **Now:** every edit looks up the note from the view the gallery is shown in,
  and the note is found before any image is saved, so a gallery that cannot be
  written to no longer leaves files behind.

### Smaller fixes

- Dragging to reorder sets its offset through a CSS variable instead of an inline
  transform, and the file picker attaches to the active window's document, so it
  works in popout windows. Both clear the store's code review.
- The README described a `> [!gallery]` callout and captions that were never
  built. It now documents the `gallery` code block the plugin actually uses.

## 1.0.2

- Show an image in Finder or Explorer from its gallery bar (desktop only).

## 1.0.1

- Changes to clear the community plugin review.

## 1.0.0

- First release.
