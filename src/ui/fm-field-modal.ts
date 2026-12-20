import { Modal, Notice, type App, type TFile } from "obsidian";
import { t } from "../i18n/index.js";
import { toValue } from "../utils/scene-fields.js";
import { isMappableField, rawFrontmatterOf, replaceFrontmatterValue, updateLogicalFrontmatterField, writePhysicalFrontmatterField } from "../services/frontmatter.js";

type FrontmatterPlugin = {
  settings: FeuilletsSettings;
  titleFor(file: TFile): string;
  fmOf(file: TFile): SceneFrontmatter;
};

type SavedHandler = () => void | Promise<void>;

/** Éditeur générique d'UN champ frontmatter, ouvert sur un feuillet donné —
 * synopsis/résumé long/POV aujourd'hui (voir les appelants). §18 du
 * chantier « mapping YAML » : la clé passée ici est TOUJOURS un champ
 * logique Feuillets, donc l'écriture délègue au writer centralisé
 * (mapping de projet, variante de casse déjà présente…) — jamais un accès
 * disque direct pour ces champs. */
export class FmFieldModal extends Modal {
  plugin: FrontmatterPlugin;
  file: TFile;
  key: string;
  titleText: string;
  onSaved?: SavedHandler;

  constructor(app: App, plugin: FrontmatterPlugin, file: TFile, key: string, title: string, onSaved?: SavedHandler) {
    super(app);
    this.plugin = plugin;
    this.file = file;
    this.key = key;
    this.titleText = title;
    this.onSaved = onSaved;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", {
      text: `${this.titleText} — ${this.plugin.titleFor(this.file)}`,
    });
    const key = this.key;
    const initial = isMappableField(key) ? this.plugin.fmOf(this.file)[key] : rawFrontmatterOf(this.app, this.file)[key];
    const ta = contentEl.createEl("textarea", { attr: { rows: "8" } });
    ta.addClass("feuillets-input-full");
    const initialText = toValue(initial);
    ta.value = initialText;
    ta.focus();
    let saving = false;
    const save = async () => {
      if (saving) return;
      const next = ta.value.trim();
      if (next === initialText.trim()) {
        this.close();
        return;
      }
      saving = true;
      const edit = (current: unknown) => replaceFrontmatterValue(current, initial, next || undefined);
      try {
        if (isMappableField(key)) await updateLogicalFrontmatterField(this.app, this.plugin.settings, this.file, key, edit);
        else await writePhysicalFrontmatterField(this.app, this.file, key, edit);
      } catch {
        new Notice(t("notes.properties.saveFailed", { key }));
        return;
      } finally {
        saving = false;
      }
      this.close();
      if (this.onSaved) void this.onSaved();
    };
    const btnRow = contentEl.createDiv({ cls: "feuillets-modal-buttons" });
    btnRow.createEl("button", { text: t("modal.cancel"), attr: { type: "button" } })
      .addEventListener("click", () => this.close());
    btnRow
      .createEl("button", { text: t("modal.save"), cls: "mod-cta", attr: { type: "button" } })
      .addEventListener("click", () => { void save(); });
  }
  onClose() {
    this.contentEl.empty();
  }
}
