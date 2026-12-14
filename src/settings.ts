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
	/** Hide that property in note views (it stays in the file). */
	hideProperty: boolean;
	/** Save new images as "Note.png", "Note-1.png"... instead of their own names. */
	nameAfterNote: boolean;
}

export const DEFAULT_SETTINGS: GallerySettings = {
	height: 320,
	gap: 8,
	showArrows: true,
	snap: false,
	rounded: true,
	propertyName: "",
	hideProperty: true,
	nameAfterNote: false,
};

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"];
