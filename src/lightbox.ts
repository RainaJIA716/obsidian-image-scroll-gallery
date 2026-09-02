import { App, Modal, setIcon } from "obsidian";

export interface LightboxSlide {
	src: string;
	label: string;
}

/**
 * Full-screen viewer. Extends Modal so Escape, the backdrop click and the
 * z-index stacking all come from Obsidian instead of being reimplemented.
 */
export class Lightbox extends Modal {
	private index: number;

	constructor(app: App, private slides: LightboxSlide[], start: number) {
		super(app);
		this.index = start;
	}

	onOpen(): void {
		this.modalEl.addClass("isg-lightbox");
		this.contentEl.empty();

		const stage = this.contentEl.createDiv({ cls: "isg-lb-stage" });
		const img = stage.createEl("img", { cls: "isg-lb-img" });
		const caption = this.contentEl.createDiv({ cls: "isg-lb-caption" });

		const render = () => {
			const slide = this.slides[this.index];
			img.src = slide.src;
			img.alt = slide.label;
			caption.setText(
				this.slides.length > 1
					? `${this.index + 1} / ${this.slides.length}${slide.label ? " · " + slide.label : ""}`
					: slide.label,
			);
		};

		const step = (delta: number) => {
			this.index = (this.index + delta + this.slides.length) % this.slides.length;
			render();
		};

		if (this.slides.length > 1) {
			for (const [dir, cls, icon] of [
				[-1, "isg-lb-prev", "chevron-left"],
				[1, "isg-lb-next", "chevron-right"],
			] as const) {
				const btn = stage.createDiv({ cls: `isg-lb-nav ${cls}` });
				setIcon(btn, icon);
				btn.addEventListener("click", (e) => {
					e.stopPropagation();
					step(dir);
				});
			}

			this.scope.register([], "ArrowLeft", () => step(-1));
			this.scope.register([], "ArrowRight", () => step(1));

			// Swipe to change slides on touch devices.
			let startX = 0;
			let startY = 0;
			stage.addEventListener("touchstart", (e) => {
				startX = e.touches[0].clientX;
				startY = e.touches[0].clientY;
			}, { passive: true });
			stage.addEventListener("touchend", (e) => {
				const dx = e.changedTouches[0].clientX - startX;
				const dy = e.changedTouches[0].clientY - startY;
				if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
			});
		}

		render();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
