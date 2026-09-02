import { Editor, MarkdownView, Plugin, PluginSettingTab, Setting } from "obsidian";
import { FENCE, parseItem } from "./block";
import { registerRenameSync } from "./rename";

const ICON = "gallery-horizontal-end";
import { renderGallery } from "./gallery";
import { DEFAULT_SETTINGS, GallerySettings } from "./settings";

export default class ImageScrollGalleryPlugin extends Plugin {
	settings: GallerySettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerMarkdownCodeBlockProcessor(FENCE, (source, el, ctx) => {
			renderGallery(this.app, this.settings, source, el, ctx);
		});

		// Image embeds inside a code block are not links, so Obsidian's own
		// "update links on rename" never touches them. Do it ourselves.
		registerRenameSync(this);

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
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

class GallerySettingTab extends PluginSettingTab {
	constructor(private plugin: ImageScrollGalleryPlugin) {
		super(plugin.app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Gallery height")
			.setDesc("Height of the strip in pixels. A single gallery can override this with a `height:` line.")
			.addSlider((s) =>
				s
					.setLimits(120, 640, 10)
					.setValue(this.plugin.settings.height)
					.setDynamicTooltip()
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
					.setDynamicTooltip()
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

		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "Changes apply to galleries as they are redrawn - reopen the note to see them everywhere.",
		});
	}
}
