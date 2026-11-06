const MOUSE_THRESHOLD = 5;
const TOUCH_HOLD_MS = 250;
const EDGE_ZONE = 48;
const EDGE_SPEED = 12;

/**
 * Drag-to-reorder for the strip.
 *
 * Uses pointer events rather than HTML5 drag-and-drop, which does not fire on
 * touch devices at all. Mouse drags start after a few pixels of movement;
 * touch drags need a long press, otherwise every horizontal swipe of the strip
 * would be read as a drag.
 */
export function enableReorder(
	strip: HTMLElement,
	item: HTMLElement,
	index: number,
	commit: (from: number, to: number) => void,
): void {
	item.addEventListener("pointerdown", (down: PointerEvent) => {
		if (down.button !== 0 && down.pointerType === "mouse") return;
		if ((down.target as HTMLElement).closest(".isg-item-tools")) return;

		const startX = down.clientX;
		const startY = down.clientY;
		const touch = down.pointerType !== "mouse";

		let active = false;
		let holdTimer = 0;
		let siblings: HTMLElement[] = [];
		let shift = 0;
		let target = index;

		const activate = () => {
			if (active) return;
			active = true;
			siblings = Array.from(strip.querySelectorAll<HTMLElement>(".isg-item"));
			shift = item.offsetWidth + parseFloat(getComputedStyle(strip).columnGap || "0");
			strip.addClass("isg-dragging");
			item.addClass("isg-drag-source");
			try {
				item.setPointerCapture(down.pointerId);
			} catch {
				/* The pointer may already be gone; the window listeners still work. */
			}
		};

		const layout = (clientX: number) => {
			// Where the dragged item's centre now sits, in strip content space.
			const box = strip.getBoundingClientRect();
			const centre = clientX - box.left + strip.scrollLeft;

			target = index;
			for (let j = 0; j < siblings.length; j++) {
				if (j === index) continue;
				const el = siblings[j];
				const mid = el.offsetLeft + el.offsetWidth / 2;
				if (j < index && centre < mid) {
					target = Math.min(target, j);
				} else if (j > index && centre > mid) {
					target = Math.max(target, j);
				}
			}

			for (let j = 0; j < siblings.length; j++) {
				if (j === index) continue;
				let offset = 0;
				if (index < target && j > index && j <= target) offset = -shift;
				if (index > target && j >= target && j < index) offset = shift;
				// The transform itself lives in styles.css; only the distance is dynamic.
				if (offset) siblings[j].setCssProps({ "--isg-shift": `${offset}px` });
				else siblings[j].style.removeProperty("--isg-shift");
			}

			// Nudge the strip along when the pointer sits near either edge.
			if (clientX - box.left < EDGE_ZONE) strip.scrollLeft -= EDGE_SPEED;
			else if (box.right - clientX < EDGE_ZONE) strip.scrollLeft += EDGE_SPEED;
		};

		const onMove = (e: PointerEvent) => {
			if (e.pointerId !== down.pointerId) return;
			const dx = e.clientX - startX;
			const dy = e.clientY - startY;

			if (!active) {
				if (touch) {
					// Any real movement before the hold fires means "scroll", not "drag".
					if (Math.abs(dx) > MOUSE_THRESHOLD || Math.abs(dy) > MOUSE_THRESHOLD) cleanup(false);
					return;
				}
				if (Math.abs(dx) < MOUSE_THRESHOLD) return;
				activate();
			}

			e.preventDefault();
			item.setCssProps({ "--isg-shift": `${dx}px` });
			layout(e.clientX);
		};

		const onUp = (e: PointerEvent) => {
			if (e.pointerId !== down.pointerId) return;
			cleanup(active && target !== index);
		};

		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") cleanup(false);
		};

		function cleanup(apply: boolean) {
			window.clearTimeout(holdTimer);
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			window.removeEventListener("keydown", onKey);

			if (!active) return;
			active = false;
			strip.removeClass("isg-dragging");
			item.removeClass("isg-drag-source");
			item.style.removeProperty("--isg-shift");
			for (const el of siblings) el.style.removeProperty("--isg-shift");
			// Swallow the click that a mouse drag would otherwise fire on release,
			// so finishing a drag does not also open the viewer.
			item.addEventListener("click", (c) => c.stopPropagation(), { capture: true, once: true });
			if (apply) commit(index, target);
		}

		const onCancel = () => cleanup(false);

		window.addEventListener("pointermove", onMove, { passive: false });
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
		window.addEventListener("keydown", onKey);

		if (touch) holdTimer = window.setTimeout(activate, TOUCH_HOLD_MS);
	});
}
