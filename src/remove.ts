import { App, MarkdownView, Notice, TAbstractFile, TFile, getLanguage, requireApiVersion } from "obsidian";
import { syncNote } from "./property";
import { IMAGE_EXTS } from "./settings";

const REFERENCE_TYPES = new Set(["md", "canvas", "base", "excalidraw"]);

function mayContainReferences(file: TAbstractFile): file is TFile {
	return file instanceof TFile && REFERENCE_TYPES.has(file.extension.toLowerCase());
}

function mentionsImage(text: string, filename: string): boolean {
	const matches = (value: string) => value.normalize("NFC").toLowerCase().includes(filename);
	if (matches(text)) return true;

	// Match paths as written in Markdown, YAML, HTML and Canvas JSON, including
	// escaped spaces and Unicode. A mention of the same filename is enough to
	// keep the file when a link can't be resolved with certainty.
	const decoded = text
		.replace(/(?:%[0-9a-f]{2})+/gi, (encoded) => {
			try {
				return decodeURIComponent(encoded);
			} catch {
				return encoded;
			}
		})
		.replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
		.replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (entity, value: string) => {
			const code = value.toLowerCase().startsWith("x") ? parseInt(value.slice(1), 16) : Number(value);
			return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
		})
		.replace(/&amp;/g, "&")
		.replace(/\\([\p{P}\p{S}])/gu, "$1");
	return matches(decoded);
}

function notify(en: string, zh: string): void {
	new Notice(requireApiVersion("1.8.7") && getLanguage().startsWith("zh") ? zh : en);
}

export async function removeGalleryImage(
	app: App,
	note: TFile,
	image: TFile | null,
	propertyName: string,
	removeLink: () => Promise<boolean>,
): Promise<void> {
	const imagePath = image?.path;
	let removed = false;
	try {
		removed = await removeLink();
		if (!removed) return;
		if (!image || !IMAGE_EXTS.includes(image.extension.toLowerCase())) {
			notify("Removed from the gallery.", "已从画廊移除。");
			return;
		}

		const property = propertyName.trim();
		if (property) {
			await syncNote(app, note, property);
			// The derived property can be updated in CodeMirror after the gallery
			// edit was saved. Flush it before checking the saved note for links.
			for (const leaf of app.workspace.getLeavesOfType("markdown")) {
				const view = leaf.view;
				if (view instanceof MarkdownView && view.file === note && view.getMode() === "source") {
					await view.save();
					break;
				}
			}
		}

		const moved = image.path === imagePath && await trashIfUnused(app, note, image);
		if (moved) {
			notify("Removed from the gallery and moved the image to the trash.", "已从画廊移除，并将图片移到废纸篓。");
		} else {
			notify("Removed from the gallery. The image was kept because it may still be in use.", "已从画廊移除。图片可能仍在使用，已保留。");
		}
	} catch (error) {
		console.error("Image Scroll Gallery: could not remove image", image?.path, error);
		if (removed) {
			notify("Removed from the gallery. Could not move the image to the trash.", "已从画廊移除。图片未能移到废纸篓。");
		} else {
			notify("Could not finish removing the image from the gallery.", "未能完成从画廊移除图片的操作。");
		}
	}
}

async function trashIfUnused(app: App, note: TFile, image: TFile): Promise<boolean> {
	const { vault, metadataCache, workspace } = app;
	const path = image.path;
	const filename = image.name.normalize("NFC").toLowerCase();
	let changed = false;
	const trackChange = (file: TAbstractFile) => {
		if (file === image || mayContainReferences(file)) changed = true;
	};
	const watchers = [
		vault.on("create", trackChange),
		vault.on("delete", trackChange),
		vault.on("modify", trackChange),
		vault.on("rename", (file) => {
			// Renaming a folder can change where relative or short links resolve.
			if (!(file instanceof TFile)) changed = true;
			trackChange(file);
		}),
	];
	try {
		for (const [source, links] of Object.entries(metadataCache.resolvedLinks)) {
			// Our own note's cache can still include the link just removed.
			if (source !== note.path && links[path] > 0) return false;
		}
		// The index misses links inside code blocks and some Canvas and Bases
		// references. Read the saved documents as well, including our own note.
		for (const file of vault.getFiles()) {
			if (!mayContainReferences(file)) continue;
			const text = file === note ? await vault.read(file) : await vault.cachedRead(file);
			if (changed || mentionsImage(text, filename)) return false;
		}

		// Read open views after the async scan. Unsaved edits can contain
		// references that the vault and its metadata cache have never seen.
		let inEditor = false;
		workspace.iterateAllLeaves(({ view }) => {
			if (view instanceof MarkdownView && view.getMode() === "source") {
				inEditor ||= mentionsImage(view.editor.getValue(), filename);
			} else if (view.getViewType() === "canvas") {
				const canvas = (view as unknown as { canvas?: { getData?: () => unknown } }).canvas;
				// If the host does not expose live data, retain the image while the
				// canvas cannot be checked for unsaved references.
				inEditor ||= !canvas?.getData || mentionsImage(JSON.stringify(canvas.getData()) ?? "", filename);
			}
		});
		if (inEditor || changed || vault.getAbstractFileByPath(path) !== image) return false;

		// Always use a recoverable trash location, even if Obsidian is configured
		// to permanently delete files when using the file manager.
		await vault.trash(image, true);
		return true;
	} finally {
		for (const watcher of watchers) vault.offref(watcher);
	}
}
