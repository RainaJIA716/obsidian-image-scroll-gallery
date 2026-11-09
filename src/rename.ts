import { Transaction } from "@codemirror/state";
import { App, Plugin, TAbstractFile, TFile } from "obsidian";
import { FENCE, FENCE_CLOSE, FENCE_OPEN, parseItem } from "./block";
import { openEditor } from "./property";
import { IMAGE_EXTS } from "./settings";


/** Debounce window: pasting several images fires a burst of renames. */
const BATCH_MS = 300;

/**
 * Keep gallery blocks pointing at the right file when an image is renamed.
 *
 * Obsidian cannot do this itself: embeds inside a fenced code block are not
 * links as far as it is concerned, so its own "update links on rename" never
 * sees them. It also means the rename can arrive *after* an upload wrote the
 * link - other plugins (Paste image rename, for one) rename from their own
 * handler for the create event - so this doubles as the fix for that race.
 */
export function registerRenameSync(plugin: Plugin): void {
	let pending: { from: string; file: TFile }[] = [];
	let timer = 0;

	plugin.registerEvent(
		plugin.app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
			if (!(file instanceof TFile)) return;
			if (!IMAGE_EXTS.includes(file.extension.toLowerCase())) return;

			pending.push({ from: oldPath, file });
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				const batch = pending;
				pending = [];
				void syncGalleries(plugin.app, batch);
			}, BATCH_MS);
		}),
	);
}

/** Does this gallery line point at `oldPath`? Links may be shortest-path. */
function pointsAt(target: string, oldPath: string): boolean {
	if (target === oldPath) return true;
	if (oldPath.endsWith("/" + target)) return true;
	// Markdown links percent-encode; parseItem already decoded them.
	return decodeURIComponent(target) === oldPath;
}

async function syncGalleries(app: App, batch: { from: string; file: TFile }[]): Promise<void> {
	// Only notes that actually hold a gallery are worth rewriting, and there is
	// no index of those - code-block contents are not in the metadata cache - so
	// this reads the vault's markdown. A rename is rare enough to afford it.
	const notes = app.vault.getMarkdownFiles();
	for (let i = 0; i < notes.length; i++) {
		// A vault can hold thousands of notes; yield regularly so this never
		// blocks the interface, which is far more noticeable on a phone.
		if (i % 50 === 0) await new Promise((r) => window.setTimeout(r, 0));

		const note = notes[i];

		// Open in an editor: change the lines there, so Obsidian has no file
		// to merge into the editor behind the user's back. Kept out of the undo
		// history - undoing would point the link back at the old name.
		const cm = openEditor(app, note);
		if (cm) {
			const current = cm.state.doc.toString();
			if (!current.includes(FENCE)) continue;
			const next = rewrite(app, note, current, batch);
			if (next === null) continue;
			const before = current.split("\n");
			const after = next.split("\n");
			const changes = [];
			for (let l = 0; l < before.length; l++) {
				if (before[l] === after[l]) continue;
				const line = cm.state.doc.line(l + 1);
				changes.push({ from: line.from, to: line.to, insert: after[l] });
			}
			cm.dispatch({ changes, annotations: Transaction.addToHistory.of(false) });
			continue;
		}

		let text: string;
		try {
			text = await app.vault.cachedRead(note);
		} catch {
			continue;
		}
		if (!text.includes(FENCE)) continue;

		const next = rewrite(app, note, text, batch);
		if (next === null) continue;

		await app.vault.process(note, (data) => (data === text ? next : rewrite(app, note, data, batch) ?? data));
	}
}

/** Returns the rewritten note, or null when nothing in it pointed at a renamed file. */
function rewrite(
	app: App,
	note: TFile,
	text: string,
	batch: { from: string; file: TFile }[],
): string | null {
	const lines = text.split("\n");
	let inside = false;
	let changed = false;

	for (let i = 0; i < lines.length; i++) {
		if (!inside) {
			if (FENCE_OPEN.test(lines[i])) inside = true;
			continue;
		}
		if (FENCE_CLOSE.test(lines[i])) {
			inside = false;
			continue;
		}

		const item = parseItem(lines[i]);
		if (!item || item.kind === "url") continue;

		const hit = batch.find((b) => pointsAt(item.target, b.from));
		if (!hit) continue;

		lines[i] = "!" + app.fileManager.generateMarkdownLink(hit.file, note.path);
		changed = true;
	}

	return changed ? lines.join("\n") : null;
}
