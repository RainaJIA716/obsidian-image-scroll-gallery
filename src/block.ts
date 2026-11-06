import { App, MarkdownPostProcessorContext, MarkdownView, Notice, TFile } from "obsidian";

export const FENCE = "gallery";
export const FENCE_OPEN = new RegExp("^\\s*(?:```|~~~)\\s*" + FENCE + "\\s*$");
export const FENCE_CLOSE = /^\s*(?:```|~~~)\s*$/;

export type ItemKind = "wiki" | "md" | "url";

export interface GalleryItem {
	/** The exact source line, so a round trip through parse/serialize is lossless. */
	raw: string;
	kind: ItemKind;
	/** Link target: a vault linkpath, a relative path, or an absolute URL. */
	target: string;
	/** Alt text / display text, when the source carried one. */
	alt: string;
}

export interface GalleryDoc {
	items: GalleryItem[];
	/** `key: value` lines, e.g. `height: 240`. */
	opts: Record<string, string>;
	/** Anything we did not recognise, kept so we never eat the user's text. */
	extras: string[];
}

const WIKI = /^!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]$/;
const MD = /^!\[([^\]]*)\]\(\s*<?([^)>]+?)>?\s*\)$/;
const OPT = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/;

function isUrl(s: string): boolean {
	return /^(https?:|data:|app:)/i.test(s);
}

/** `%20` in a markdown path is an escape, but a URL's percent escapes are its own. */
function decodeWhenPath(target: string): string {
	if (isUrl(target)) return target;
	try {
		return decodeURIComponent(target);
	} catch {
		return target;
	}
}

export function parseItem(line: string): GalleryItem | null {
	const t = line.trim();

	const wiki = t.match(WIKI);
	if (wiki) return { raw: t, kind: "wiki", target: wiki[1].trim(), alt: wiki[2] ?? "" };

	const md = t.match(MD);
	if (md) {
		const target = md[2].trim();
		return { raw: t, kind: isUrl(target) ? "url" : "md", target: decodeWhenPath(target), alt: md[1] };
	}
	return null;
}

export function parseGallery(source: string): GalleryDoc {
	const doc: GalleryDoc = { items: [], opts: {}, extras: [] };
	for (const line of source.split("\n")) {
		const t = line.trim();
		if (!t) continue;

		const item = parseItem(t);
		if (item) {
			doc.items.push(item);
			continue;
		}
		const opt = t.match(OPT);
		if (opt) {
			doc.opts[opt[1].toLowerCase()] = opt[2].trim();
			continue;
		}
		doc.extras.push(t);
	}
	return doc;
}

export function serializeGallery(doc: GalleryDoc): string {
	const lines: string[] = [];
	for (const [k, v] of Object.entries(doc.opts)) lines.push(`${k}: ${v}`);
	lines.push(...doc.extras);
	lines.push(...doc.items.map((i) => i.raw));
	return lines.join("\n");
}

export function wikiItem(linkpath: string): GalleryItem {
	return { raw: `![[${linkpath}]]`, kind: "wiki", target: linkpath, alt: "" };
}

/**
 * The Markdown view that shows `el` as part of its own note, or null. A gallery
 * inside an embedded note (`![[other note]]`) belongs to that other note, not to
 * the view around it, so it does not count.
 */
function hostView(app: App, el: HTMLElement): MarkdownView | null {
	let found: MarkdownView | null = null;
	app.workspace.iterateAllLeaves((leaf) => {
		if (found || !(leaf.view instanceof MarkdownView) || !leaf.view.file) return;
		if (!leaf.view.containerEl.contains(el)) return;
		const embed = el.closest(".markdown-embed, .internal-embed");
		if (embed && leaf.view.containerEl.contains(embed)) return;
		found = leaf.view;
	});
	return found;
}

/**
 * The note this gallery sits in, right now. `ctx.sourcePath` is fixed when the
 * block is rendered, and Live Preview keeps the rendered block when the note is
 * renamed - a note made from a template as "Untitled" and renamed afterwards
 * still reports "Untitled.md". The view that shows `el` always knows its file.
 */
export function notePath(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext): string {
	return hostView(app, el)?.file?.path ?? ctx.sourcePath;
}

/** The note file, or null with a Notice when it cannot be found. */
export function noteFile(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext): TFile | null {
	const file = app.vault.getAbstractFileByPath(notePath(app, el, ctx));
	if (file instanceof TFile) return file;
	new Notice("Cannot find the note this gallery belongs to.");
	return null;
}

/**
 * Apply `fn` to the gallery block that rendered `el` and write the result back
 * into the note. Returns false (with a Notice) when the block cannot be located
 * or the file changed underneath us.
 */
export async function mutateBlock(
	app: App,
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
	source: string,
	fn: (doc: GalleryDoc) => void,
): Promise<boolean> {
	// Null in hover popovers, exports and other detached renders - there is no
	// real position to edit, so bail loudly rather than guess at line numbers.
	const info = ctx.getSectionInfo(el);
	if (!info) {
		new Notice("Cannot locate this gallery. Open the note in a normal editor view and try again.");
		return false;
	}

	const file = noteFile(app, el, ctx);
	if (!file) return false;

	const doc = parseGallery(source);
	fn(doc);
	const body = serializeGallery(doc);

	const replace = (lines: string[]): string[] | null => {
		// Both fences must still be where the section info says. An empty
		// gallery has an empty body, which any run of blank lines would match,
		// so the body comparison alone cannot tell a moved block from this one.
		if (!FENCE_OPEN.test(lines[info.lineStart] ?? "")) return null;
		if (!FENCE_CLOSE.test(lines[info.lineEnd] ?? "")) return null;
		const current = lines.slice(info.lineStart + 1, info.lineEnd).join("\n");
		if (current.trim() !== source.trim()) return null;
		return body ? body.split("\n") : [];
	};

	let stale = false;
	const view = hostView(app, el);
	// Reading view renders the saved file, and editing its hidden editor does
	// not reach the disk, so it keeps writing the file directly below.
	if (view && view.file === file && view.getMode() === "source") {
		// In the editor the section info counts lines in the editor's text,
		// which may hold edits that are not saved yet - a property just added,
		// say. Writing those line numbers into the file on disk put the image
		// below the gallery. Edit the text they came from instead; it is also
		// undoable.
		const editor = view.editor;
		const next = replace(editor.getValue().split("\n"));
		if (next === null) stale = true;
		else {
			const text = next.length ? next.join("\n") + "\n" : "";
			editor.replaceRange(text, { line: info.lineStart + 1, ch: 0 }, { line: info.lineEnd, ch: 0 });
			// Write it out now rather than on the editor's own delay, so the file -
			// and the gallery property that follows it - catches up straight away.
			await view.save();
		}
	} else {
		await app.vault.process(file, (data) => {
			const lines = data.split("\n");
			const next = replace(lines);
			if (next === null) {
				stale = true;
				return data;
			}
			lines.splice(info.lineStart + 1, info.lineEnd - info.lineStart - 1, ...next);
			return lines.join("\n");
		});
	}

	if (stale) {
		new Notice("The note changed while the gallery was open. Nothing was written - try again.");
		return false;
	}
	return true;
}
