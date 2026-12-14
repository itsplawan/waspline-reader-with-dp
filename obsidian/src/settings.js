import { PluginSettingTab, Setting } from "obsidian";

export const DEFAULT_SETTINGS = {
  enabled: true,
  // "line" paints a CSS gradient per visual line: no DOM mutation, cheap on
  // phones. "glyph" wraps characters in spans for exact colours.
  mode: "line",
  // Where colour is drawn: "both" | "reading" | "editing".
  scope: "both",
  colors: ["#0000FF", "#FF0000"],
  textColor: "",
  gradientSize: 50,
  autoContrast: true,
  includeHeadings: false,
  // PDF page inversion, independent of the Obsidian theme:
  // null follows the theme, true always inverts, false shows pages as authored.
  invertPdf: null,
  // Markdown surface style, independent of the Obsidian theme:
  // null follows the theme, true forces a dark surface, false forces light.
  invertMarkdown: null,
  // A small floating button that toggles WaspLine on a note or opens a PDF.
  showFab: true
};

const HEX = /^#[0-9a-fA-F]{6}$/;

export function mergeSettings(raw) {
  const out = { ...DEFAULT_SETTINGS };
  const data = raw && typeof raw === "object" ? raw : {};

  if (typeof data.enabled === "boolean") out.enabled = data.enabled;
  if (data.mode === "line" || data.mode === "glyph") out.mode = data.mode;
  if (data.scope === "both" || data.scope === "reading" || data.scope === "editing") {
    out.scope = data.scope;
  } else if (typeof data.livePreview === "boolean") {
    // Migrate the old on/off toggle.
    out.scope = data.livePreview ? "both" : "reading";
  }
  if (typeof data.autoContrast === "boolean") out.autoContrast = data.autoContrast;
  if (typeof data.includeHeadings === "boolean") out.includeHeadings = data.includeHeadings;
  if (data.invertPdf === null || typeof data.invertPdf === "boolean") {
    out.invertPdf = data.invertPdf;
  }
  if (data.invertMarkdown === null || typeof data.invertMarkdown === "boolean") {
    out.invertMarkdown = data.invertMarkdown;
  }
  if (typeof data.showFab === "boolean") out.showFab = data.showFab;

  if (Array.isArray(data.colors) && data.colors.length === 2) {
    out.colors = data.colors.map((c, i) => (HEX.test(c) ? c : DEFAULT_SETTINGS.colors[i]));
  }
  if (typeof data.textColor === "string" && (data.textColor === "" || HEX.test(data.textColor))) {
    out.textColor = data.textColor;
  }
  const size = Number(data.gradientSize);
  if (Number.isFinite(size)) out.gradientSize = Math.min(100, Math.max(0, size));

  return out;
}

export class WaspLineSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Enable WaspLine")
      .setDesc("Colour notes with a reading gradient.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.enabled).onChange(async (v) => {
          this.plugin.settings.enabled = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Rendering mode")
      .setDesc("Line mode is fastest. Glyph mode gives exact per-character colours but costs more on long notes.")
      .addDropdown((d) =>
        d
          .addOption("line", "Line (fast)")
          .addOption("glyph", "Glyph (exact)")
          .setValue(this.plugin.settings.mode)
          .onChange(async (v) => {
            this.plugin.settings.mode = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Apply colours in")
      .setDesc(
        "Reading view, the editor, or both. The two are styled separately, so one can stay plain while the other is coloured."
      )
      .addDropdown((d) =>
        d
          .addOption("both", "Reading and editing")
          .addOption("reading", "Reading view only")
          .addOption("editing", "Editing view only")
          .setValue(this.plugin.settings.scope)
          .onChange(async (v) => {
            this.plugin.settings.scope = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Start colour")
      .addColorPicker((c) =>
        c.setValue(this.plugin.settings.colors[0]).onChange(async (v) => {
          this.plugin.settings.colors[0] = v.toUpperCase();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("End colour")
      .addColorPicker((c) =>
        c.setValue(this.plugin.settings.colors[1]).onChange(async (v) => {
          this.plugin.settings.colors[1] = v.toUpperCase();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Gradient length")
      .setDesc("How far the gradient runs before fading to the text colour.")
      .addSlider((s) =>
        s
          .setLimits(0, 100, 5)
          .setValue(this.plugin.settings.gradientSize)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.gradientSize = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Fade colour")
      .setDesc("Hex like #FF0000, or blank to use the theme's text colour.")
      .addText((t) =>
        t
          .setPlaceholder("theme text colour")
          .setValue(this.plugin.settings.textColor)
          .onChange(async (v) => {
            const value = v.trim();
            if (value !== "" && !HEX.test(value)) return;
            this.plugin.settings.textColor = value.toUpperCase();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Auto contrast")
      .setDesc("Lift colours that are too faint against the page background.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.autoContrast).onChange(async (v) => {
          this.plugin.settings.autoContrast = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Include headings")
      .addToggle((t) =>
        t
          .setValue(this.plugin.settings.includeHeadings)
          .onChange(async (v) => {
            this.plugin.settings.includeHeadings = v;
            await this.plugin.saveSettings();
          })
      );

    const invertValues = [
      ["auto", "Auto (follow theme)"],
      ["invert", "Always inverted (dark pages)"],
      ["plain", "Always as authored (light pages)"]
    ];
    new Setting(containerEl)
      .setName("PDF page style")
      .setDesc(
        "Invert the PDF page independent of the Obsidian theme. Auto inverts in a dark theme; the top bar's Invert button switches between Always inverted and Always as authored."
      )
      .addDropdown((d) => {
        for (const [value, label] of invertValues) d.addOption(value, label);
        const current = this.plugin.settings.invertPdf;
        d.setValue(current === null ? "auto" : current ? "invert" : "plain");
        return d.onChange(async (v) => {
          this.plugin.settings.invertPdf =
            v === "auto" ? null : v === "invert";
          await this.plugin.saveSettings();
        });
      });

    const markdownValues = [
      ["auto", "Auto (follow theme)"],
      ["dark", "Always dark"],
      ["light", "Always light"]
    ];
    new Setting(containerEl)
      .setName("Markdown surface style")
      .setDesc(
        "Force the Reading view and editor to a light or dark surface while Obsidian stays on its own theme. The top bar's Invert button on Reading view switches between the two."
      )
      .addDropdown((d) => {
        for (const [value, label] of markdownValues) d.addOption(value, label);
        const current = this.plugin.settings.invertMarkdown;
        d.setValue(current === null ? "auto" : current ? "dark" : "light");
        return d.onChange(async (v) => {
          this.plugin.settings.invertMarkdown =
            v === "auto" ? null : v === "dark";
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Floating button")
      .setDesc(
        "Show a small button in the corner: it opens the current PDF with WaspLine Reader (in the same tab) or toggles WaspLine on a note."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.showFab).onChange(async (v) => {
          this.plugin.settings.showFab = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).addButton((b) =>
      b.setButtonText("Reset to defaults").onClick(async () => {
        this.plugin.settings = mergeSettings(null);
        await this.plugin.saveSettings();
        this.display();
      })
    );
  }
}
