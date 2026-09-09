import { App, FileSystemAdapter, TFile, requestUrl } from "obsidian";

const MIME: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	bmp: "image/bmp",
	svg: "image/svg+xml",
};

/** Decode anything the browser can draw and re-encode it as PNG. */
async function toPng(blob: Blob): Promise<Blob | null> {
	if (blob.type === "image/png") return blob;

	const url = URL.createObjectURL(blob);
	try {
		const img = new Image();
		img.src = url;
		await img.decode();

		const canvas = createEl("canvas");
		canvas.width = img.naturalWidth;
		canvas.height = img.naturalHeight;
		const ctx = canvas.getContext("2d");
		if (!ctx) return null;
		ctx.drawImage(img, 0, 0);

		return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
	} catch {
		return null;
	} finally {
		URL.revokeObjectURL(url);
	}
}

/**
 * Put the image on the system clipboard as a bitmap.
 *
 * A bitmap rather than a file reference on purpose: it is the form every target
 * understands, and on macOS the two cannot share one clipboard anyway.
 */
export async function copyImage(app: App, file: TFile | null, src: string): Promise<boolean> {
	let blob: Blob | null = null;

	try {
		if (file) {
			const bytes = await app.vault.readBinary(file);
			blob = new Blob([bytes], { type: MIME[file.extension.toLowerCase()] ?? "image/png" });
		} else {
			const res = await requestUrl({ url: src });
			blob = new Blob([res.arrayBuffer], { type: res.headers["content-type"] ?? "image/png" });
		}
	} catch (e) {
		console.error("Image Scroll Gallery: could not read image", e);
	}

	if (blob) {
		const png = await toPng(blob);
		if (png && navigator.clipboard?.write) {
			try {
				await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
				return true;
			} catch (e) {
				console.error("Image Scroll Gallery: clipboard.write failed, trying Electron", e);
			}
		}
	}

	return copyViaElectron(app, file);
}

/**
 * Desktop fallback. Takes the path from the vault adapter rather than poking at
 * the filesystem, which would flag the plugin for direct filesystem access.
 */
function copyViaElectron(app: App, file: TFile | null): boolean {
	if (!file) return false;
	const adapter = app.vault.adapter;
	if (!(adapter instanceof FileSystemAdapter)) return false;

	try {
		const req = (window as unknown as { require?: (m: string) => unknown }).require;
		const electron = req?.("electron") as {
			clipboard?: { writeImage(image: unknown): void };
			nativeImage?: { createFromPath(p: string): { isEmpty(): boolean } };
		};
		const image = electron?.nativeImage?.createFromPath(adapter.getFullPath(file.path));
		if (!image || image.isEmpty() || !electron.clipboard) return false;
		electron.clipboard.writeImage(image);
		return true;
	} catch (e) {
		console.error("Image Scroll Gallery: Electron clipboard failed", e);
		return false;
	}
}

/**
 * Show the image in Finder / Explorer.
 *
 * The path comes from the vault adapter rather than `fs`, which the plugin
 * review flags as direct filesystem access. Desktop only: there is no file
 * manager to hand off to on mobile, and no Electron shell either.
 */
export function revealImage(app: App, file: TFile | null): boolean {
	if (!file) return false;
	const adapter = app.vault.adapter;
	if (!(adapter instanceof FileSystemAdapter)) return false;

	try {
		const req = (window as unknown as { require?: (m: string) => unknown }).require;
		const electron = req?.("electron") as { shell?: { showItemInFolder(path: string): void } };
		if (!electron?.shell) return false;
		// showItemInFolder is harmless when the path is gone, so no existence check.
		electron.shell.showItemInFolder(adapter.getFullPath(file.path));
		return true;
	} catch (e) {
		console.error("Image Scroll Gallery: could not reveal the image", e);
		return false;
	}
}
