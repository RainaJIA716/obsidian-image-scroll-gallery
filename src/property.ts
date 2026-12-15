import { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { App, MarkdownView, Notice, Plugin, TFile, getFrontMatterInfo, parseYaml, stringifyYaml } from "obsidian";
import { FENCE, FENCE_CLOSE, FENCE_OPEN, parseItem } from "./block";
import { GallerySettings } from "./settings";


/**
 * Mirror every gallery image into a list property, as `[[links]]`.
 *
 * Obsidian does not index anything inside a code block, so to it a gallery
 * holds no images at all: Bases' `file.embeds` is empty, the image's backlinks
 * miss the note, and plugins that count references before deleting an image
 * think it is unused. Links in a property are indexed like any other link, and
 * Obsidian keeps them up to date on rename by itself.
 *
 * The note text is the source of truth; the property is derived from it. One
 * listener covers every way a gallery changes - the gallery's own buttons,
 * typing in the code block, and the rename sync - because each of them ends in
 * a write that the metadata cache reports.
 */
export function registerPropertySync(plugin: Plugin, settings: () => GallerySettings): void {
	plugin.registerEvent(
		plugin.app.metadataCache.on("changed", (file, data, cache) => {
			const key = settings().propertyName.trim();
			if (!key || file.extension !== "md") return;
			const has = cache.frontmatter?.[key] !== undefined;
			// Cheap exit for the vast majority of notes.
			if (!has && !data.includes(FENCE)) return;
			void syncNote(plugin.app, file, key, data);
		}),
	);
}

/** The CodeMirror view editing `file`, when it is open in an editing view. */
export function openEditor(app: App, file: TFile): EditorView | null {
	for (const leaf of app.workspace.getLeavesOfType("markdown")) {
		const view = leaf.view;
		if (!(view instanceof MarkdownView) || view.file !== file || view.getMode() !== "source") continue;
		const cm = (view.editor as unknown as { cm?: EditorView }).cm;
		if (cm) return cm;
	}
	return null;
}

/**
 * Set the property through the open editor. Writing the file instead makes
 * Obsidian merge it into the editor, which can misplace lines when the editor
 * holds unsaved edits, and puts the merge on top of the undo stack - Cmd+Z
 * would take back the property instead of the gallery edit. Kept out of the
 * undo history: the property follows the gallery, it is not an edit of its own.
 */
function syncInEditor(cm: EditorView, key: string, next: string[]): boolean {
	const text = cm.state.doc.toString();
	const info = getFrontMatterInfo(text);
	let fm: Record<string, unknown> = {};
	if (info.exists) {
		try {
			const parsed: unknown = parseYaml(info.frontmatter);
			if (parsed && typeof parsed === "object") fm = parsed as Record<string, unknown>;
		} catch {
			return false; // Broken YAML is the user's to fix; leave it alone.
		}
	}

	if (next.length === 0) {
		if (!(key in fm)) return false;
		delete fm[key];
	} else {
		if (same(fm[key], next)) return false;
		fm[key] = next;
	}

	const insert = Object.keys(fm).length ? `---\n${stringifyYaml(fm)}---\n` : "";
	cm.dispatch({
		changes: { from: 0, to: info.exists ? info.contentStart : 0, insert },
		// Live Preview can filter changes to the rendered Properties region.
		// This range comes from the current editor text and is already validated.
		filter: false,
		annotations: Transaction.addToHistory.of(false),
	});
	return true;
}

/** Gallery images in document order, without repeats, as property values. */
export function galleryValues(app: App, notePath: string, text: string): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	let inside = false;

	for (const line of text.split("\n")) {
		if (!inside) {
			if (FENCE_OPEN.test(line)) inside = true;
			continue;
		}
		if (FENCE_CLOSE.test(line)) {
			inside = false;
			continue;
		}
		const item = parseItem(line);
		if (!item) continue;

		let value: string;
		if (item.kind === "url") {
			value = item.target;
		} else {
			const file = app.metadataCache.getFirstLinkpathDest(item.target, notePath);
			// A missing image stays listed as an unresolved link rather than
			// silently dropping out, the same way a broken embed would.
			const linktext = file ? app.metadataCache.fileToLinktext(file, notePath, false) : item.target;
			value = `[[${linktext}]]`;
		}
		if (seen.has(value)) continue;
		seen.add(value);
		out.push(value);
	}
	return out;
}

function same(current: unknown, next: string[]): boolean {
	if (!Array.isArray(current)) return false;
	return current.length === next.length && current.every((v, i) => v === next[i]);
}

/**
 * Bring one note's property in line with its galleries. Returns true when it
 * wrote. No gallery images and no property means nothing to do; a property left
 * over from a gallery that was removed is taken out.
 */
export async function syncNote(app: App, file: TFile, key: string, text?: string): Promise<boolean> {
	const cm = openEditor(app, file);
	// The editor's text is the newest version of the note, saved or not.
	if (cm) return syncInEditor(cm, key, galleryValues(app, file.path, cm.state.doc.toString()));

	const data = text ?? (await app.vault.cachedRead(file));
	const next = galleryValues(app, file.path, data);
	const current: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.[key];

	if (next.length === 0 && current === undefined) return false;
	if (next.length && same(current, next)) return false;

	let wrote = false;
	await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		// Decide again on what is on disk now, not on what the cache said.
		if (next.length === 0) {
			if (key in fm) {
				delete fm[key];
				wrote = true;
			}
			return;
		}
		if (!same(fm[key], next)) {
			fm[key] = next;
			wrote = true;
		}
	});
	return wrote;
}

/** One pass over the vault, for notes that had galleries before syncing was on. */
export async function syncAllNotes(app: App, key: string): Promise<void> {
	if (!key) {
		new Notice("Set a property name in the Image Scroll Gallery settings first.");
		return;
	}
	const notes = app.vault.getMarkdownFiles();
	let updated = 0;
	for (let i = 0; i < notes.length; i++) {
		if (i % 50 === 0) await new Promise((r) => window.setTimeout(r, 0));
		const note = notes[i];
		const has = app.metadataCache.getFileCache(note)?.frontmatter?.[key] !== undefined;
		const text = await app.vault.cachedRead(note);
		if (!has && !text.includes(FENCE)) continue;
		try {
			if (await syncNote(app, note, key, text)) updated++;
		} catch (e) {
			console.error("Image Scroll Gallery: could not update the property of", note.path, e);
		}
	}
	new Notice(updated === 1 ? "Updated 1 note." : `Updated ${updated} notes.`);
}
