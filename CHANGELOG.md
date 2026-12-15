# Changelog

## 1.3.0

Removing the last reference from a gallery now moves the image file to the system trash, with the vault trash as a fallback.

- Images with remaining references stay in the vault. The check includes note text, properties, other galleries, unsaved edits, Canvas and Bases. The image is also kept when its usage cannot be verified.
- Clearing the final image also clears its automatically mirrored gallery property in Live Preview.

## 1.2.1

Clears the store review for 1.2.0; no change in behaviour.

- The two property settings save through the plugin itself instead of
  overriding `setControlValue`, an Obsidian 1.13 API the plugin's minimum
  version (1.5.7) does not have.
- Dropped an unneeded type assertion on the window object.

## 1.2.0

The gallery property can now be hidden in notes, with no CSS snippet needed.

- New setting **Hide the property in notes** (on by default). When a gallery
  images property is set, it no longer shows in Live Preview or Reading view;
  if it is a note's only property, the whole properties block is hidden too.
- The property stays in the file, so Bases, backlinks and reference counts
  still work. Source mode and the File properties side panel still show it.
- The rule is added as a constructed stylesheet in each window, not a
  `<style>` element, and is removed when the plugin is disabled.

## 1.1.3

Several images added at once now keep their file-name order.

- **Before:** select a, b, c and d in the file picker and they landed in the
  gallery as d, c, b, a.
- **Why:** the gallery added files in whatever order the file picker returned
  them, and the macOS picker does not return them in name order.
- **Now:** uploads, copied files and Cmd/Ctrl+V pastes are sorted by file name
  the way Finder and Explorer sort them, so `img2` comes before `img10`. With
  **Name new images after the note** on, `-1`, `-2`... follow the same order.

## 1.1.2

Pasting a file copied in Finder or Explorer now adds the image itself, not a
picture of its file icon, and new images can be named after their note.

### Paste copies the real file

- **Before:** copy a JPEG in Finder, click Paste, and the gallery got a 1024 x
  1024 generic "JPEG" document icon.
- **Why:** copying a file puts a reference to it on the clipboard, together
  with an image of its icon. The Paste button read clipboard images, so the icon
  was all it saw.
- **Now:** when the clipboard holds copied files, Paste reads those files -
  original bytes, name and format - through Obsidian's own local resource URL,
  with no direct filesystem access. Several copied images are added in order; a
  copied file that is not an image gets a notice instead of its icon.
  Screenshots and images copied from apps still paste as before.

### Name new images after the note

- **Before:** an image added through a gallery kept the name it came with
  (`file-0532fe3f….jpeg`, `Pasted image 2026….png`). Paste image rename 1.7
  only renames an attachment once the note body links to it, and a gallery's
  links sit in a code block and a property, so it never stepped in.
- **Now:** a new **Name new images after the note** setting (off by default)
  saves them as `Note name.png`, `Note name-1.png` and so on, in your
  attachment folder.

### Smaller fixes

- When an image is renamed while its note is open, the gallery link is updated
  in the editor instead of on disk, so Obsidian no longer reports the note as
  "modified externally".

## 1.1.1

Pasting or uploading into a gallery right after editing the note no longer puts
the image below the gallery, and Cmd/Ctrl+Z now undoes the gallery edit.

### Images land inside the gallery

- **Before:** edit the note - add a property, say - and click Paste or Upload
  before Obsidian has saved. The image went in a few lines too low, outside the
  gallery, and Obsidian reported the note "modified externally".
- **Why:** the gallery's position was counted in the editor's text, which held
  the unsaved edit, but the image was written into the file on disk, which did
  not. An empty gallery has nothing to compare against, so the check that should
  have caught it passed.
- **Now:** in the editor, the gallery is edited through the editor itself, using
  the same text its position came from. Both fences must also still be where
  they were, or nothing is written.

### Undo

- Gallery edits made in the editor are ordinary editor changes, so Cmd/Ctrl+Z
  takes them back.
- The gallery images property is updated through the editor too, outside the
  undo history: undo reverts the gallery edit, not the property that follows it.

### Smaller fixes

- A gallery inside an embedded note is edited in that note, never in the note
  that embeds it.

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
