import { Plugin } from "obsidian";

/**
 * Hides the gallery property in note views. The property stays in the file,
 * so Bases, backlinks and reference counts keep working; source mode still
 * shows the YAML, and the File properties side panel still lists it.
 *
 * The property name is user-defined, so the rule cannot live in styles.css.
 * It goes into a constructed stylesheet (one per window) instead of a
 * <style> element.
 */
export class PropertyHider {
	private sheets = new Map<Document, CSSStyleSheet>();

	constructor(
		private plugin: Plugin,
		private getKey: () => string,
	) {}

	start(): void {
		this.attach(this.plugin.app.workspace.containerEl.ownerDocument);
		this.plugin.registerEvent(
			this.plugin.app.workspace.on("window-open", (win) => this.attach(win.doc)),
		);
		this.plugin.registerEvent(
			this.plugin.app.workspace.on("window-close", (win) => this.detach(win.doc)),
		);
		this.plugin.register(() => {
			for (const doc of Array.from(this.sheets.keys())) this.detach(doc);
		});
	}

	/** Re-apply after the property name or the toggle changes. */
	refresh(): void {
		const css = buildCss(this.getKey());
		for (const sheet of this.sheets.values()) sheet.replaceSync(css);
	}

	private attach(doc: Document): void {
		if (this.sheets.has(doc)) return;
		const win = doc.defaultView;
		if (!win || !("adoptedStyleSheets" in doc)) return;
		// A sheet can only be adopted by the document whose window constructed it.
		const sheet = new win.CSSStyleSheet();
		sheet.replaceSync(buildCss(this.getKey()));
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		this.sheets.set(doc, sheet);
	}

	private detach(doc: Document): void {
		const sheet = this.sheets.get(doc);
		if (!sheet) return;
		doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet);
		this.sheets.delete(doc);
	}
}

function buildCss(key: string): string {
	if (!key) return "";
	const k = `[data-property-key="${CSS.escape(key)}"]`;
	const scopes = [".markdown-source-view", ".markdown-reading-view"];
	const one = scopes.map((s) => `${s} .metadata-property${k}`).join(",\n");
	// When the gallery property is the note's only property, hide the whole
	// block too, so no empty frame is left behind.
	const all = scopes
		.map(
			(s) =>
				`${s} .metadata-container:has(.metadata-property${k}):not(:has(.metadata-property[data-property-key]:not(${k})))`,
		)
		.join(",\n");
	return `${one} { display: none; }\n${all} { display: none; }\n`;
}
