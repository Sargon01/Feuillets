import { Modal, Notice, TFile, TFolder, normalizePath, type App } from "obsidian";
import {
  BackupRestoreError,
  inspectProjectBackupArchive,
  suggestUniqueRestoreFolderName,
  type BackupArchiveInspection,
  type BackupRestoreResult,
} from "../services/backup-restore.js";
import { isPortableFeuilNameSegment } from "../utils/feuil-file-io.js";
import { FolderSuggest } from "./folder-suggest.js";
import { t } from "../i18n/index.js";

export type BackupRestoreModalPlugin = {
  getActiveBackupFolderPath?(): string | null;
  restoreProjectFromBackupFile(file: TFile, destinationRootPath: string): Promise<BackupRestoreResult | null>;
};

export class BackupRestoreModal extends Modal {
  private selectedFile: TFile | null = null;
  private inspection: BackupArchiveInspection | null = null;
  private busy = false;
  private restoreButton: HTMLButtonElement | null = null;
  private folderInput: HTMLInputElement | null = null;
  private parentInput: HTMLInputElement | null = null;
  private summaryEl: HTMLElement | null = null;
  private warningEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly plugin: BackupRestoreModalPlugin,
    private readonly initialFile: TFile | null = null,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("feuillets-feuil-import-modal");
    contentEl.createEl("h3", { text: t("backup.restore.title") });
    contentEl.createDiv({ cls: "feuillets-feuil-import-intro", text: t("backup.restore.description") });

    const form = contentEl.createDiv({ cls: "feuillets-feuil-import-form" });

    // Archive picker (vault .zip files, active project's backups first, newest first)
    const archiveField = form.createDiv({ cls: "feuillets-feuil-import-field" });
    archiveField.createEl("label", { text: t("backup.restore.archive"), attr: { for: "feuillets-backup-restore-archive" } });
    const select = archiveField.createEl("select", { attr: { id: "feuillets-backup-restore-archive" } });
    const zipFiles = this.collectVaultZipFiles();
    if (zipFiles.length === 0) {
      select.createEl("option", { value: "", text: t("backup.restore.noArchive") });
      select.disabled = true;
    } else {
      for (const file of zipFiles) {
        select.createEl("option", { value: file.path, text: file.path });
      }
      const initial = this.initialFile && zipFiles.includes(this.initialFile) ? this.initialFile : zipFiles[0];
      select.value = initial.path;
      this.selectedFile = initial;
    }
    select.addEventListener("change", () => {
      const picked = zipFiles.find((f) => f.path === select.value) ?? null;
      this.selectedFile = picked;
      void this.inspectSelectedArchive();
    });

    this.summaryEl = contentEl.createDiv({ cls: "feuillets-feuil-import-summary" });
    this.warningEl = contentEl.createDiv({ cls: "feuillets-feuil-import-summary" });

    const parentField = form.createDiv({ cls: "feuillets-feuil-import-field" });
    parentField.createEl("label", { text: t("backup.restore.parent"), attr: { for: "feuillets-backup-restore-parent" } });
    this.parentInput = parentField.createEl("input", { type: "text", attr: { id: "feuillets-backup-restore-parent" } });
    new FolderSuggest(this.app, this.parentInput);

    const folderField = form.createDiv({ cls: "feuillets-feuil-import-field" });
    folderField.createEl("label", { text: t("backup.restore.folderName"), attr: { for: "feuillets-backup-restore-folder" } });
    this.folderInput = folderField.createEl("input", { type: "text", attr: { id: "feuillets-backup-restore-folder" } });
    this.folderInput.addEventListener("input", () => this.updateSubmitState());

    const buttons = contentEl.createDiv({ cls: "feuillets-modal-buttons" });
    buttons.createEl("button", { type: "button", text: t("shared.cancel") }).addEventListener("click", () => this.close());
    this.restoreButton = buttons.createEl("button", { type: "button", text: t("backup.restore.action"), cls: "mod-cta" });
    this.restoreButton.addEventListener("click", () => { void this.submit(); });

    this.updateSubmitState();
    if (this.selectedFile) {
      void this.inspectSelectedArchive();
    }
  }

  private collectVaultZipFiles(): TFile[] {
    const activeBackupsDir = this.plugin.getActiveBackupFolderPath?.() ?? null;
    const prefix = activeBackupsDir ? `${normalizePath(activeBackupsDir)}/` : null;
    const files = this.app.vault.getFiles().filter((file) => file.extension.toLowerCase() === "zip");
    if (this.initialFile && !files.includes(this.initialFile)) {
      files.push(this.initialFile);
    }
    return files.sort((a, b) => {
      if (this.initialFile) {
        if (a === this.initialFile && b !== this.initialFile) return -1;
        if (b === this.initialFile && a !== this.initialFile) return 1;
      }
      if (prefix) {
        const aInActive = a.path.startsWith(prefix);
        const bInActive = b.path.startsWith(prefix);
        if (aInActive !== bInActive) return aInActive ? -1 : 1;
      }
      return (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0);
    });
  }

  private updateSubmitState(): void {
    if (!this.restoreButton) return;
    this.restoreButton.disabled = this.busy
      || this.selectedFile === null
      || this.inspection === null
      || !this.folderInput
      || this.folderInput.value.trim() === "";
  }

  private async inspectSelectedArchive(): Promise<void> {
    this.inspection = null;
    this.summaryEl?.setText("");
    this.warningEl?.setText("");
    this.updateSubmitState();
    const file = this.selectedFile;
    if (!file) return;
    try {
      const data = await this.app.vault.readBinary(file);
      const inspection = await inspectProjectBackupArchive(data);
      if (this.selectedFile !== file) return;
      this.inspection = inspection;

      const rootParent = inspection.sourceProjectRoot.includes("/")
        ? inspection.sourceProjectRoot.slice(0, inspection.sourceProjectRoot.lastIndexOf("/"))
        : "";
      if (this.parentInput) {
        this.parentInput.value = rootParent && this.app.vault.getAbstractFileByPath(rootParent) instanceof TFolder
          ? rootParent
          : "";
      }
      if (this.folderInput) {
        this.folderInput.value = suggestUniqueRestoreFolderName(
          this.app,
          this.parentInput?.value ?? "",
          inspection.projectName,
        );
      }

      const modeLabel = inspection.kind === "complete"
        ? t("backup.restore.summaryComplete", {
          name: inspection.projectName,
          files: String(inspection.fileCount),
          manuscript: inspection.manuscriptRelativePath === "."
            ? inspection.projectName
            : `${inspection.projectName}/${inspection.manuscriptRelativePath}`,
        })
        : t("backup.restore.summaryLegacy", {
          name: inspection.projectName,
          files: String(inspection.fileCount),
        });
      this.summaryEl?.setText(modeLabel);

      const notices: string[] = [];
      if (inspection.kind === "legacy" && inspection.missingMetadata.length > 0) {
        notices.push(t("backup.restore.legacyWarning"));
      }
      if (inspection.referencedExternalResearch.length > 0) {
        notices.push(t("backup.restore.externalResearchInfo", {
          count: String(inspection.referencedExternalResearch.length),
        }));
      }
      this.warningEl?.setText(notices.join(" "));
      this.updateSubmitState();
    } catch (error) {
      if (this.selectedFile !== file) return;
      this.inspection = null;
      const message = error instanceof BackupRestoreError && error.code === "archive-too-large"
        ? t("backup.restore.archiveTooLarge")
        : t("backup.restore.invalidArchive");
      this.summaryEl?.setText(message);
      this.updateSubmitState();
    }
  }

  private async submit(): Promise<void> {
    if (this.busy || !this.selectedFile || !this.inspection || !this.folderInput || !this.parentInput) return;
    const name = this.folderInput.value.trim();
    const parent = normalizePath(this.parentInput.value.trim());
    if (!isPortableFeuilNameSegment(name)) {
      new Notice(t("feuil.import.invalidName"));
      return;
    }
    if (parent && !(this.app.vault.getAbstractFileByPath(parent) instanceof TFolder)) {
      new Notice(t("feuil.import.invalidParent"));
      return;
    }
    const destination = normalizePath(parent ? `${parent}/${name}` : name);
    this.busy = true;
    this.updateSubmitState();
    const result = await this.plugin.restoreProjectFromBackupFile(this.selectedFile, destination);
    if (result) {
      this.close();
      return;
    }
    this.busy = false;
    this.updateSubmitState();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
