import { App, MarkdownPostProcessorContext, Notice, Platform, TFile, setIcon } from "obsidian";
import { GalleryDoc, GalleryItem, mutateBlock, noteFile, parseGallery } from "./block";
import {
	ImagePicker,
	imagesFromPasteEvent,
	itemsForFiles,
	pasteFromClipboard,
	pickFromDisk,
} from "./add";
import { copyImage, revealImage } from "./copy";
import { Lightbox, LightboxSlide } from "./lightbox";
import { removeGalleryImage } from "./remove";
import { enableReorder } from "./reorder";
import { GallerySettings } from "./settings";

/**
 * Every edit rewrites the note, which redraws the whole strip from scratch and
 * would otherwise snap it back to the first image. Remember where the strip was
 * and which image the edit was about, then put it back. Keyed by note plus the
 * block's first line, which does not shift while you edit inside it.
 */
const RESTORE = new Map<string, { scrollLeft: number; index: number | null }>();

interface Resolved {
	item: GalleryItem;
	src: string | null;
	label: string;
	file: TFile | null;
}

function resolve(app: App, item: GalleryItem, sourcePath: string): Resolved {
	if (item.kind === "url") {
		return { item, src: item.target, label: item.alt || item.target, file: null };
	}

	const file = app.metadataCache.getFirstLinkpathDest(item.target, sourcePath);
	if (file instanceof TFile) {
		return { item, src: app.vault.getResourcePath(file), label: item.alt || file.name, file };
	}
	return { item, src: null, label: item.alt || item.target, file: null };
}

export function renderGallery(
	app: App,
	settings: GallerySettings,
	source: string,
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
): void {
	const doc = parseGallery(source);
	const key = `${ctx.sourcePath}#${ctx.getSectionInfo(el)?.lineStart ?? -1}`;

	const height = Number(doc.opts.height) || settings.height;
	const resolved = doc.items.map((i) => resolve(app, i, ctx.sourcePath));

	const wrap = el.createDiv({ cls: "isg-wrap" });
	wrap.setCssProps({ "--isg-h": `${height}px`, "--isg-gap": `${settings.gap}px` });
	wrap.toggleClass("isg-rounded", settings.rounded);
	// Focusable so the keyboard paste fallback has somewhere to land.
	wrap.tabIndex = 0;

	// Always on screen: the previous build hid adding behind a card at the far
	// right of the scroll, which nobody found.
	const bar = wrap.createDiv({ cls: "isg-toolbar" });

	const strip = wrap.createDiv({ cls: "isg-strip" });
	strip.toggleClass("isg-snap", settings.snap);

	/** `focus` is the image the edit is about; it is kept on screen afterwards. */
	const edit = (fn: (d: GalleryDoc) => void, focus: number | null = null) => {
		RESTORE.set(key, { scrollLeft: strip.scrollLeft, index: focus });
		return mutateBlock(app, el, ctx, source, fn);
	};

	const addFiles = async (files: TFile[]) => {
		if (!files.length) return;
		const note = noteFile(app, el, ctx);
		if (!note) return;
		const items = itemsForFiles(app, files, note.path);
		// Land on the first image that was just added.
		await edit((d) => d.items.push(...items), doc.items.length);
	};

	/* ---------- images ---------- */

	resolved.forEach((r, index) => {
		const item = strip.createDiv({ cls: "isg-item" });

		if (r.src) {
			const img = item.createEl("img", { cls: "isg-img", attr: { src: r.src, alt: r.label } });
			img.draggable = false;
			img.loading = "lazy";
		} else {
			// Say so rather than rendering an invisible gap.
			const missing = item.createDiv({ cls: "isg-missing" });
			setIcon(missing.createDiv({ cls: "isg-missing-icon" }), "image-off");
			missing.createDiv({ cls: "isg-missing-text", text: r.item.target });
		}

		{
			// Explicit controls rather than hover-only ones: dragging is not
			// discoverable, and on touch there is no hover at all.
			const tools = item.createDiv({ cls: "isg-item-tools" });

			const tool = (
				icon: string,
				label: string,
				off: boolean,
				run: () => void | Promise<void>,
			) => {
				const btn = tools.createDiv({ cls: "isg-tool", attr: { "aria-label": label } });
				setIcon(btn, icon);
				btn.toggleClass("isg-tool-off", off);
				btn.addEventListener("click", (e) => {
					e.stopPropagation();
					if (!off) void run();
				});
				return btn;
			};

			const move = (to: number) =>
				void edit((d) => {
					const [moved] = d.items.splice(index, 1);
					d.items.splice(to, 0, moved);
				}, to);

			tool("chevron-left", "Move left", index === 0, () => move(index - 1));

			const copy = tool("copy", "Copy image", !r.src, async () => {
				if (await copyImage(app, r.file, r.src as string)) {
					// A tick on the button itself beats another notice.
					setIcon(copy, "copy-check");
					copy.addClass("isg-tool-done");
					window.setTimeout(() => {
						setIcon(copy, "copy");
						copy.removeClass("isg-tool-done");
					}, 1200);
				} else {
					new Notice("Could not copy this image to the clipboard.");
				}
			});
			// No file manager to hand off to on mobile, so the button stays away.
			if (Platform.isDesktopApp) {
				tool("folder-open", "Show in system explorer", !r.file, () => {
					if (!revealImage(app, r.file)) {
						new Notice("Could not show this image in your file manager.");
					}
				});
			}

			const remove = tool("trash-2", "Remove from gallery", false, async () => {
				const note = noteFile(app, el, ctx);
				if (!note) return;
				const current = resolve(app, r.item, note.path).file;
				// Only trash the same file that this button was rendered for.
				await removeGalleryImage(app, note, current === r.file ? current : null, settings.propertyName,
					() => edit((d) => void d.items.splice(index, 1)));
			});
			remove.title = "Remove from gallery and trash the file if unused";
			tool("chevron-right", "Move right", index === resolved.length - 1, () => move(index + 1));

			enableReorder(strip, item, index, (from, to) => {
				void edit((d) => {
					const [moved] = d.items.splice(from, 1);
					d.items.splice(to, 0, moved);
				}, to);
			});
		}

		item.addEventListener("click", () => {
			const slides: LightboxSlide[] = resolved
				.filter((s) => s.src)
				.map((s) => ({ src: s.src as string, label: s.label }));
			if (!slides.length) return;
			const start = Math.max(0, slides.findIndex((s) => s.src === r.src));
			new Lightbox(app, slides, start).open();
		});
	});

	/* ---------- add entry points ---------- */

	// Look the note up before saving anything, so a gallery that cannot be
	// written to never leaves stray images in the attachment folder.
	const onUpload = async () => {
		const note = noteFile(app, el, ctx);
		if (!note) return;
		await addFiles(await pickFromDisk(app, note.path, settings.nameAfterNote));
	};

	const onPaste = async () => {
		const note = noteFile(app, el, ctx);
		if (!note) return;
		const files = await pasteFromClipboard(app, note.path, settings.nameAfterNote);
		if (files === null) {
			if (Platform.isMobile) {
				// No keystroke to fall back to, and no Electron clipboard either.
				new Notice("No image on the clipboard. Use Upload to pick one from your photos.");
				return;
			}
			// Neither clipboard route found an image. Rather than claim there is
			// none, arm the gallery so a real paste keystroke lands here.
			wrap.focus();
			wrap.addClass("isg-awaiting-paste");
			new Notice("Press Cmd/Ctrl+V to paste your image into this gallery.");
			return;
		}
		await addFiles(files);
	};

	const onPick = () => {
		if (noteFile(app, el, ctx)) new ImagePicker(app, (file) => void addFiles([file])).open();
	};

	const ACTIONS = [
		["image-plus", "Upload", onUpload],
		["clipboard-paste", "Paste", onPaste],
		["link", "From vault", onPick],
	] as const;

	{
		const onPasteEvent = async (e: ClipboardEvent) => {
			// Text pastes are none of our business, and should not raise a Notice.
			if (!Array.from(e.clipboardData?.files ?? []).some((f) => f.type.startsWith("image/"))) return;
			const note = noteFile(app, el, ctx);
			if (!note) return;
			const files = await imagesFromPasteEvent(app, note.path, e, settings.nameAfterNote);
			if (!files.length) return;
			e.preventDefault();
			wrap.removeClass("isg-awaiting-paste");
			await addFiles(files);
		};
		wrap.addEventListener("paste", (e: ClipboardEvent) => void onPasteEvent(e));
	}

	/* ---------- toolbar ---------- */

	{
		bar.createDiv({
			cls: "isg-count",
			text: resolved.length === 1 ? "1 image" : `${resolved.length} images`,
		});

		const tools = bar.createDiv({ cls: "isg-tools" });

		for (const [icon, label, run] of ACTIONS) {
			const btn = tools.createEl("button", { cls: "isg-btn" });
			setIcon(btn.createSpan({ cls: "isg-btn-icon" }), icon);
			btn.createSpan({ text: label });
			btn.addEventListener("click", () => void run());
		}
	}

	if (!resolved.length) {
		const empty = wrap.createDiv({ cls: "isg-empty" });
		empty.createDiv({ cls: "isg-empty-title", text: "Image gallery" });
		empty.createDiv({
			cls: "isg-empty-hint",
			text: "Add images and they will scroll sideways instead of stacking down the page.",
		});
		const row = empty.createDiv({ cls: "isg-empty-actions" });
		for (const [icon, label, run] of ACTIONS) {
			const btn = row.createEl("button", { cls: "isg-btn isg-btn-lg" });
			setIcon(btn.createSpan({ cls: "isg-btn-icon" }), icon);
			btn.createSpan({ text: label });
			btn.addEventListener("click", () => void run());
		}
		// The toolbar would just repeat these buttons.
		bar.hide();
		strip.hide();
	}

	/* ---------- put the viewport back after a redraw ---------- */

	const want = RESTORE.get(key);
	if (want) {
		RESTORE.delete(key);
		const restore = () => {
			strip.scrollLeft = want.scrollLeft;
			const target = want.index === null ? null : (strip.children[want.index] as HTMLElement | undefined);
			if (!target) return;
			// Stay where we were, and nudge only if the edited image fell off screen.
			const left = target.offsetLeft;
			const right = left + target.offsetWidth;
			if (left < strip.scrollLeft) strip.scrollLeft = Math.max(0, left - 8);
			else if (right > strip.scrollLeft + strip.clientWidth) {
				strip.scrollLeft = right - strip.clientWidth + 8;
			}
		};
		restore();
		// Widths are not final until the images decode, so keep re-applying for
		// a moment rather than betting on one frame.
		strip.addEventListener("load", restore, { capture: true });
		for (const delay of [0, 50, 150, 350]) window.setTimeout(restore, delay);
	}

	/* ---------- scrolling ---------- */

	// Vertical wheel scrolls the strip sideways, but only while it still has
	// room to move - at either end the page must keep scrolling normally,
	// otherwise the cursor gets trapped inside the gallery.
	strip.addEventListener(
		"wheel",
		(e: WheelEvent) => {
			if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
			const max = strip.scrollWidth - strip.clientWidth;
			if (max <= 0) return;
			const next = strip.scrollLeft + e.deltaY;
			if ((next <= 0 && strip.scrollLeft <= 0) || (next >= max && strip.scrollLeft >= max)) return;
			e.preventDefault();
			strip.scrollLeft = Math.max(0, Math.min(max, next));
		},
		{ passive: false },
	);

	if (settings.showArrows && resolved.length) {
		const arrows = (["left", "right"] as const).map((side) => {
			const btn = wrap.createDiv({
				cls: `isg-nav isg-nav-${side}`,
				attr: { "aria-label": side === "left" ? "Scroll left" : "Scroll right" },
			});
			setIcon(btn, side === "left" ? "chevron-left" : "chevron-right");
			btn.addEventListener("click", () => {
				strip.scrollBy({
					left: (side === "left" ? -1 : 1) * strip.clientWidth * 0.8,
					behavior: "smooth",
				});
			});
			return btn;
		});

		const sync = () => {
			const max = strip.scrollWidth - strip.clientWidth;
			arrows[0].toggleClass("isg-nav-off", strip.scrollLeft <= 1);
			arrows[1].toggleClass("isg-nav-off", strip.scrollLeft >= max - 1);
		};
		strip.addEventListener("scroll", sync, { passive: true });
		// Widths are unknown until the images decode.
		strip.addEventListener("load", sync, { capture: true });
		window.setTimeout(sync, 0);
	}
}
