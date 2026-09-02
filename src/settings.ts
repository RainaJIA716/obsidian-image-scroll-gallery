export interface GallerySettings {
	/** Row height in pixels; every image is scaled to it. */
	height: number;
	/** Space between images, in pixels. */
	gap: number;
	/** Show the < > buttons on pointer devices. */
	showArrows: boolean;
	/** Snap each image to the left edge while scrolling. */
	snap: boolean;
	/** Round the image corners. */
	rounded: boolean;
}

export const DEFAULT_SETTINGS: GallerySettings = {
	height: 320,
	gap: 8,
	showArrows: true,
	snap: false,
	rounded: true,
};

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"];
