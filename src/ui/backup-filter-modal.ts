import { FuzzySuggestModal, type App, type TFile } from "obsidian";
import { t } from "../i18n/index.js";

export class BackupFilterModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly restore: (file: TFile) => Promise<void>) {
    super(app);
    this.setPlaceholder(t("sheetFilters.chooseBackup"));
  }

  getItems(): TFile[] {
    return this.app.vault.getFiles().filter((file) => file.extension.toLowerCase() === "zip")
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile): void {
    void this.restore(file);
  }
}
