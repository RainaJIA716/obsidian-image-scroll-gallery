import { App, FuzzySuggestModal, Notice, TFile } from "obsidian";
import { GalleryItem, parseItem, wikiItem } from "./block";

import { IMAGE_EXTS } from "./settings";

/** Build the source line for a vault file, honouring the user's link settings. */
export function itemForFile(app: App, file: TFile, sourcePath: string): GalleryItem {
	const link = app.fileManager.generateMarkdownLink(file, sourcePath);
	return parseItem("!" + link) ?? wikiItem(file.path);
}

/**
 * No waiting here on purpose. Another plugin may rename the file moments after
 * it is created, and polling for that lost the race in practice; the vault's
 * rename event does not, so registerRenameSync repairs the link instead.
 */
export function itemsForFiles(app: App, files: TFile[], sourcePath: string): GalleryItem[] {
	return files.map((f) => itemForFile(app, f, sourcePath));
}

/**
 * Write dropped/pasted/picked binary data into the vault's attachment folder.
 * Uses only vault APIs - no `require("fs")`, which would both break on mobile
 * and flag the plugin for direct filesystem access during review.
 */
export async function saveImages(
	app: App,
	sourcePath: string,
	blobs: { name: string; blob: Blob }[],
): Promise<TFile[]> {
	const saved: TFile[] = [];
	for (const { name, blob } of blobs) {
		try {
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const path = await app.fileManager.getAvailablePathForAttachment(name, sourcePath);
			// bytes.buffer is exact here (arrayBuffer() allocates a fresh buffer),
			// unlike a Node Buffer, which is a view into a shared pool.
			const file = await app.vault.createBinary(path, bytes.buffer);
			saved.push(file);
		} catch (e) {
			console.error("Image Scroll Gallery: failed to save image", name, e);
			new Notice(`Could not save ${name}.`);
		}
	}
	return saved;
}

function nameFor(blob: Blob, fallbackIndex: number): string {
	const type = blob.type.split("/")[1] ?? "png";
	const d = new Date();
	const p = (n: number, w = 2) => String(n).padStart(w, "0");
	const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
	return `Pasted image ${stamp}${fallbackIndex ? "-" + fallbackIndex : ""}.${type === "jpeg" ? "jpg" : type}`;
}

/** Open the OS file picker (the photo library on mobile) and return saved files. */
export function pickFromDisk(app: App, sourcePath: string): Promise<TFile[]> {
	return new Promise((resolve) => {
		const input = createEl("input", { type: "file" });
		input.accept = "image/*";
		input.multiple = true;
		// Hidden through CSS rather than an inline style, which the plugin
		// review flags as a static style assignment.
		input.addClass("isg-file-input");
		activeDocument.body.appendChild(input);

		let settled = false;
		const finish = async (files: FileList | null) => {
			if (settled) return;
			settled = true;
			window.clearTimeout(sweep);
			input.remove();
			if (!files?.length) return resolve([]);
			resolve(
				await saveImages(
					app,
					sourcePath,
					Array.from(files).map((f) => ({ name: f.name, blob: f })),
				),
			);
		};

		input.addEventListener("change", () => void finish(input.files));
		// Modern engines fire this when the dialog is dismissed. Guessing at
		// cancellation from window focus, as this used to, cut the photo library
		// off on mobile, where a pick can land well after the app regains focus.
		input.addEventListener("cancel", () => void finish(null));
		// Last resort, so a stray input never lives forever.
		const sweep = window.setTimeout(() => void finish(null), 5 * 60 * 1000);

		input.click();
	});
}

/**
 * Electron's clipboard sees formats the web API does not - a macOS screenshot
 * often sits on the clipboard as TIFF, which `navigator.clipboard.read()` will
 * not hand over. Absent on mobile, hence the guarded lookup.
 */
function nativeClipboardImage(): Blob | null {
	try {
		const req = (window as unknown as { require?: (m: string) => unknown }).require;
		const electron = req?.("electron") as { clipboard?: { readImage?: () => NativeImageLike } };
		const image = electron?.clipboard?.readImage?.();
		if (!image || image.isEmpty()) return null;
		// toPNG returns a Node Buffer, a view into a shared pool; copy it out
		// before it becomes anything else.
		return new Blob([new Uint8Array(image.toPNG())], { type: "image/png" });
	} catch {
		return null;
	}
}

interface NativeImageLike {
	isEmpty(): boolean;
	toPNG(): Uint8Array;
}

/**
 * Read images off the system clipboard. Returns null when nothing image-like
 * was found by either route, which is the caller's cue to fall back to a real
 * paste keystroke.
 */
export async function pasteFromClipboard(app: App, sourcePath: string): Promise<TFile[] | null> {
	const blobs: { name: string; blob: Blob }[] = [];

	if (navigator.clipboard?.read) {
		try {
			for (const item of await navigator.clipboard.read()) {
				const type = item.types.find((t) => t.startsWith("image/"));
				if (!type) continue;
				const blob = await item.getType(type);
				blobs.push({ name: nameFor(blob, blobs.length), blob });
			}
		} catch {
			// Blocked, unfocused, or unsupported - the native route may still work.
		}
	}

	if (!blobs.length) {
		const native = nativeClipboardImage();
		if (native) blobs.push({ name: nameFor(native, 0), blob: native });
	}

	if (!blobs.length) return null;
	return saveImages(app, sourcePath, blobs);
}

/** Images out of a paste event, for the keyboard fallback path. */
export async function imagesFromPasteEvent(
	app: App,
	sourcePath: string,
	e: ClipboardEvent,
): Promise<TFile[]> {
	const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
	if (!files.length) return [];
	return saveImages(
		app,
		sourcePath,
		files.map((f, i) => ({ name: f.name || nameFor(f, i), blob: f })),
	);
}

/**
 * Fuzzy picker over the images already in the vault, most recently modified
 * first. One pick, one insert: batching several picks behind an Escape looked
 * like nothing was happening.
 */
export class ImagePicker extends FuzzySuggestModal<TFile> {
	constructor(app: App, private onPick: (file: TFile) => void) {
		super(app);
		this.setPlaceholder("Search images in this vault\u2026");
	}

	getItems(): TFile[] {
		return this.app.vault
			.getFiles()
			.filter((f) => IMAGE_EXTS.includes(f.extension.toLowerCase()))
			.sort((a, b) => b.stat.mtime - a.stat.mtime);
	}

	getItemText(file: TFile): string {
		return file.path;
	}

	onChooseItem(file: TFile): void {
		this.onPick(file);
	}
}
