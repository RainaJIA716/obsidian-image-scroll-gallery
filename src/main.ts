import {
	Editor,
	MarkdownView,
	Plugin,
	PluginSettingTab,
	Setting,
	SettingDefinitionItem,
	requireApiVersion,
} from "obsidian";
import { FENCE, parseItem } from "./block";
import { registerRenameSync } from "./rename";
import { registerPropertySync, syncAllNotes } from "./property";
import { PropertyHider } from "./property-visibility";

const ICON = "gallery-horizontal-end";
import { renderGallery } from "./gallery";
import { DEFAULT_SETTINGS, GallerySettings } from "./settings";

export default class ImageScrollGalleryPlugin extends Plugin {
	settings: GallerySettings = { ...DEFAULT_SETTINGS };
	private propertyHider = new PropertyHider(this, () =>
		this.settings.hideProperty ? this.settings.propertyName.trim() : "",
	);

	async onload(): Promise<void> {
		await this.loadSettings();
		this.propertyHider.start();

		this.registerMarkdownCodeBlockProcessor(FENCE, (source, el, ctx) => {
			renderGallery(this.app, this.settings, source, el, ctx);
		});

		// Image embeds inside a code block are not links, so Obsidian's own
		// "update links on rename" never touches them. Do it ourselves.
		registerRenameSync(this);

		// Code-block contents are invisible to Obsidian's link index; a property
		// is not. Off until a property name is set.
		registerPropertySync(this, () => this.settings);

		this.addCommand({
			id: "sync-gallery-property",
			name: "Update the gallery property in all notes",
			icon: ICON,
			callback: () => void syncAllNotes(this.app, this.settings.propertyName.trim()),
		});

		this.addRibbonIcon(ICON, "Insert image gallery", () => {
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (view) this.insertGallery(view.editor);
		});

		this.addCommand({
			id: "insert-gallery",
			name: "Insert image gallery",
			// Without this the mobile toolbar falls back to a question mark.
			icon: ICON,
			editorCallback: (editor) => this.insertGallery(editor),
		});

		this.addSettingTab(new GallerySettingTab(this));
	}

	/** Wrap the selected image embeds in a gallery, or drop in an empty one. */
	insertGallery(editor: Editor): void {
		const embeds = editor
			.getSelection()
			.split("\n")
			.map((l) => l.trim())
			.filter((l) => parseItem(l) !== null);

		const body = embeds.length ? embeds.join("\n") + "\n" : "\n";
		editor.replaceSelection("```" + FENCE + "\n" + body + "```\n");
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<GallerySettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.propertyHider.refresh();
	}

	refreshPropertyHiding(): void {
		this.propertyHider.refresh();
	}
}

const NAMING_DESC =
	"Save uploaded and pasted images as \"Note name.png\", then \"Note name-1.png\" and so on, in your attachment folder. Rename plugins usually do this, but they look for a link in the note body, which gallery images do not have.";

const PROPERTY_DESC =
	"Images inside a gallery are invisible to Bases, backlinks and the graph. Name a property here and every note's gallery images are kept in it as links, updated automatically. Leave empty to turn off. After setting it, run \"Update the gallery property in all notes\" once for existing notes.";

const HIDE_DESC =
	"Keep the property out of sight in notes. It stays in the file, so Bases and backlinks still see it; source mode and the File properties panel still show it. Only applies when a property name is set above.";

class GallerySettingTab extends PluginSettingTab {
	constructor(private plugin: ImageScrollGalleryPlugin) {
		super(plugin.app, plugin);
	}

	/**
	 * Obsidian 1.13 renders settings from this, which also puts them in the
	 * settings search. `display()` below stays for older versions.
	 */
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: "Gallery height",
				desc: "Height of the strip in pixels. A single gallery can override this with a `height:` line.",
				control: { type: "slider", key: "height", min: 120, max: 640, step: 10 },
			},
			{
				name: "Gap between images",
				desc: "In pixels.",
				control: { type: "slider", key: "gap", min: 0, max: 40, step: 2 },
			},
			{
				name: "Show scroll arrows",
				desc: "Buttons on either end of the strip. Pointer devices only.",
				control: { type: "toggle", key: "showArrows" },
			},
			{
				name: "Snap to images",
				desc: "Line each image up with the left edge while scrolling.",
				control: { type: "toggle", key: "snap" },
			},
			{
				name: "Rounded corners",
				control: { type: "toggle", key: "rounded" },
			},
			{
				name: "Name new images after the note",
				desc: NAMING_DESC,
				control: { type: "toggle", key: "nameAfterNote" },
			},
			{
				name: "Gallery images property",
				desc: PROPERTY_DESC,
				control: { type: "text", key: "propertyName", placeholder: "e.g. gallery" },
			},
			{
				name: "Hide the property in notes",
				desc: HIDE_DESC,
				control: { type: "toggle", key: "hideProperty" },
			},
		];
	}

	/** 1.13+ writes control values itself; re-apply the hiding rule afterwards. */
	async setControlValue(key: string, value: unknown): Promise<void> {
		await super.setControlValue(key, value);
		if (key === "propertyName" || key === "hideProperty") {
			this.plugin.refreshPropertyHiding();
		}
	}

	display(): void {
		// 1.13+ has already rendered the declarative definitions above.
		if (requireApiVersion("1.13.0")) return;

		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Gallery height")
			.setDesc("Height of the strip in pixels. A single gallery can override this with a `height:` line.")
			.addSlider((s) =>
				s
					.setLimits(120, 640, 10)
					.setValue(this.plugin.settings.height)
					.onChange(async (v) => {
						this.plugin.settings.height = v;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Gap between images")
			.setDesc("In pixels.")
			.addSlider((s) =>
				s
					.setLimits(0, 40, 2)
					.setValue(this.plugin.settings.gap)
					.onChange(async (v) => {
						this.plugin.settings.gap = v;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Show scroll arrows")
			.setDesc("Buttons on either end of the strip. Pointer devices only.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.showArrows).onChange(async (v) => {
					this.plugin.settings.showArrows = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Snap to images")
			.setDesc("Line each image up with the left edge while scrolling.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.snap).onChange(async (v) => {
					this.plugin.settings.snap = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Rounded corners")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.rounded).onChange(async (v) => {
					this.plugin.settings.rounded = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Name new images after the note")
			.setDesc(NAMING_DESC)
			.addToggle((t) =>
				t.setValue(this.plugin.settings.nameAfterNote).onChange(async (v) => {
					this.plugin.settings.nameAfterNote = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Gallery images property")
			.setDesc(PROPERTY_DESC)
			.addText((t) =>
				t
					.setPlaceholder("e.g. gallery")
					.setValue(this.plugin.settings.propertyName)
					.onChange(async (v) => {
						this.plugin.settings.propertyName = v;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Hide the property in notes")
			.setDesc(HIDE_DESC)
			.addToggle((t) =>
				t.setValue(this.plugin.settings.hideProperty).onChange(async (v) => {
					this.plugin.settings.hideProperty = v;
					await this.plugin.saveSettings();
				}),
			);

		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "Changes apply to galleries as they are redrawn - reopen the note to see them everywhere.",
		});
	}
}
