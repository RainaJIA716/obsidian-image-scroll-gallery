import { App, MarkdownPostProcessorContext, Notice, TFile } from "obsidian";

export const FENCE = "gallery";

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
 * The note this gallery sits in, right now. `ctx.sourcePath` is fixed when the
 * block is rendered, and Live Preview keeps the rendered block when the note is
 * renamed - a note made from a template as "Untitled" and renamed afterwards
 * still reports "Untitled.md". The view that shows `el` always knows its file.
 */
export function notePath(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext): string {
	let found: string | null = null;
	app.workspace.iterateAllLeaves((leaf) => {
		if (found) return;
		const view = leaf.view as { containerEl?: HTMLElement; file?: TFile | null };
		if (view.file instanceof TFile && view.containerEl?.contains(el)) found = view.file.path;
	});
	return found ?? ctx.sourcePath;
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

	let stale = false;
	await app.vault.process(file, (data) => {
		const lines = data.split("\n");
		// The fences are lineStart/lineEnd; the body is what sits between them.
		const current = lines.slice(info.lineStart + 1, info.lineEnd).join("\n");
		if (current.trim() !== source.trim()) {
			stale = true;
			return data;
		}
		lines.splice(info.lineStart + 1, info.lineEnd - info.lineStart - 1, ...(body ? body.split("\n") : []));
		return lines.join("\n");
	});

	if (stale) {
		new Notice("The note changed while the gallery was open. Nothing was written - try again.");
		return false;
	}
	return true;
}
