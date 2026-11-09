import { App, FuzzySuggestModal, Notice, Platform, TFile } from "obsidian";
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
 * File-name order as Finder and Explorer show it: "2.png" before "10.png".
 * File pickers and the clipboard hand files over in their own order - the
 * macOS picker returned a, b, c, d as d, c, b, a.
 */
const NAME_ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function byName<T extends { name: string }>(items: T[]): T[] {
	return [...items].sort((a, b) => NAME_ORDER.compare(a.name, b.name));
}

/**
 * "Note.png", then "Note-1.png", "Note-2.png"... in the attachment folder.
 * Rename plugins normally do this, but they look for a link in the note body,
 * and a gallery's links live in a code block and a property instead - so
 * Paste image rename 1.7 leaves gallery images with whatever name they came in.
 */
async function notePath(app: App, name: string, sourcePath: string): Promise<string> {
	const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "png";
	const stem = (sourcePath.split("/").pop() ?? "image").replace(/\.md$/i, "");
	// Ask Obsidian where attachments go for this note; only its folder is used.
	const probe = await app.fileManager.getAvailablePathForAttachment(`${stem}.${ext}`, sourcePath);
	const folder = probe.includes("/") ? probe.slice(0, probe.lastIndexOf("/") + 1) : "";
	for (let i = 0; ; i++) {
		const candidate = `${folder}${stem}${i ? "-" + i : ""}.${ext}`;
		if (!app.vault.getAbstractFileByPath(candidate)) return candidate;
	}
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
	nameAfterNote = false,
): Promise<TFile[]> {
	const saved: TFile[] = [];
	for (const { name, blob } of blobs) {
		try {
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const path = nameAfterNote
				? await notePath(app, name, sourcePath)
				: await app.fileManager.getAvailablePathForAttachment(name, sourcePath);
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
export function pickFromDisk(app: App, sourcePath: string, nameAfterNote = false): Promise<TFile[]> {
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
					byName(Array.from(files)).map((f) => ({ name: f.name, blob: f })),
					nameAfterNote,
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

interface ElectronClipboard {
	read?: (format: string) => string;
	readBuffer?: (format: string) => Uint8Array;
	readImage?: () => NativeImageLike;
}

function electronClipboard(): ElectronClipboard | null {
	try {
		const req = (window as unknown as { require?: (m: string) => unknown }).require;
		return (req?.("electron") as { clipboard?: ElectronClipboard } | undefined)?.clipboard ?? null;
	} catch {
		return null;
	}
}

function decodeXml(s: string): string {
	return s
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, "&");
}

/**
 * Paths of files copied in Finder or Explorer. Copying a file puts a reference
 * to it on the clipboard, plus a picture of its *icon* - which is all the image
 * routes below can see, so pasting a copied JPEG used to add a generic JPEG
 * icon to the gallery.
 */
function copiedFilePaths(): string[] {
	const clip = electronClipboard();
	if (!clip?.read) return [];
	const read = (format: string): string => {
		try {
			return clip.read?.(format) ?? "";
		} catch {
			return "";
		}
	};

	// macOS: every copied file, as a property list of paths.
	const plist = read("NSFilenamesPboardType");
	const listed = Array.from(plist.matchAll(/<string>([^<]*)<\/string>/g), (m) => decodeXml(m[1]));
	if (listed.length) return listed;

	// macOS (one file), Linux: file:// URLs.
	const urls = [read("public.file-url"), ...read("text/uri-list").split(/\r?\n/)]
		.map((u) => u.trim())
		.filter((u) => u.startsWith("file://"));
	if (urls.length) {
		return urls.map((u) => {
			try {
				return decodeURIComponent(new URL(u).pathname);
			} catch {
				return "";
			}
		}).filter(Boolean);
	}

	// Windows: one path, UTF-16 with a trailing NUL.
	try {
		const buf = clip.readBuffer?.("FileNameW");
		if (buf?.length) {
			const path = new TextDecoder("utf-16le").decode(buf).replace(/\0+$/, "");
			if (path) return [path];
		}
	} catch {
		// Not on Windows, or nothing there.
	}
	return [];
}

/**
 * GET a local resource URL. requestUrl only handles http(s), so it cannot read
 * Obsidian's app:// URLs; this is not a network request.
 */
function readLocal(url: string): Promise<Blob | null> {
	return new Promise((resolve) => {
		const xhr = new XMLHttpRequest();
		xhr.open("GET", url);
		xhr.responseType = "blob";
		xhr.onload = () => resolve(xhr.status === 0 || xhr.status === 200 ? (xhr.response as Blob) : null);
		xhr.onerror = () => resolve(null);
		xhr.send();
	});
}

/**
 * Read copied image files through Obsidian's local resource URL, the same one
 * it uses to show vault images. This keeps the original bytes, name and format,
 * and needs no direct filesystem access.
 */
async function copiedImageFiles(): Promise<{ name: string; blob: Blob }[]> {
	const out: { name: string; blob: Blob }[] = [];
	for (const path of copiedFilePaths()) {
		const name = path.split(/[\\/]/).pop() ?? "";
		const ext = name.split(".").pop()?.toLowerCase() ?? "";
		if (!IMAGE_EXTS.includes(ext)) continue;
		try {
			const url = Platform.resourcePathPrefix + path.replace(/\\/g, "/").replace(/^\//, "").split("/").map(encodeURIComponent).join("/");
			const blob = await readLocal(url);
			if (blob?.size) out.push({ name, blob });
		} catch {
			// Unreadable - leave it out rather than paste its icon.
		}
	}
	return out;
}

/**
 * Electron's clipboard sees formats the web API does not - a macOS screenshot
 * often sits on the clipboard as TIFF, which `navigator.clipboard.read()` will
 * not hand over. Absent on mobile, hence the guarded lookup.
 */
function nativeClipboardImage(): Blob | null {
	try {
		const image = electronClipboard()?.readImage?.();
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
export async function pasteFromClipboard(app: App, sourcePath: string, nameAfterNote = false): Promise<TFile[] | null> {
	// Copied files first: when there are any, the image on the clipboard is
	// only their icon.
	const copied = await copiedImageFiles();
	if (copied.length) return saveImages(app, sourcePath, byName(copied), nameAfterNote);
	if (copiedFilePaths().length) {
		new Notice("The copied file is not an image.");
		return [];
	}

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
	return saveImages(app, sourcePath, blobs, nameAfterNote);
}

/** Images out of a paste event, for the keyboard fallback path. */
export async function imagesFromPasteEvent(
	app: App,
	sourcePath: string,
	e: ClipboardEvent,
	nameAfterNote = false,
): Promise<TFile[]> {
	const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
	if (!files.length) return [];
	return saveImages(
		app,
		sourcePath,
		byName(files.map((f, i) => ({ name: f.name || nameFor(f, i), blob: f }))),
		nameAfterNote,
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
