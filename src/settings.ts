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
	/**
	 * Frontmatter property that mirrors each note's gallery images as links, so
	 * Bases, backlinks and other plugins can see them. Empty turns it off.
	 */
	propertyName: string;
}

export const DEFAULT_SETTINGS: GallerySettings = {
	height: 320,
	gap: 8,
	showArrows: true,
	snap: false,
	rounded: true,
	propertyName: "",
};

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"];
