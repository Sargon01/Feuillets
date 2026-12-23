import { TFile, normalizePath } from "obsidian";
import type { App, TFolder } from "obsidian";
import { rememberWrittenFrontmatter } from "./frontmatter.js";

/** Note de dossier (Partie ou Chapitre) : convention « même nom que le
 * dossier, à l'intérieur » (ex. « Partie I/Partie I.md »), reconnaissable
 * sans dépendre du frontmatter — et donc jamais confondue avec une scène
 * (voir l'exclusion dans services/folder-structure.js: getOrderedChildren). */
export function folderNoteFor(app: App, folder: TFolder): TFile | null {
  const path = normalizePath(`${folder.path}/${folder.name}.md`);
  const f = app.vault.getAbstractFileByPath(path);
  return f instanceof TFile ? f : null;
}

export async function getOrCreateFolderNote(app: App, folder: TFolder): Promise<TFile> {
  const existing = folderNoteFor(app, folder);
  if (existing) return existing;
  const path = normalizePath(`${folder.path}/${folder.name}.md`);
  const lines = [
    "---",
    `title: ${folder.name}`,
    "synopsis: ",
    "notes: ",
    "---",
    "",
    "",
  ];
  const file = await app.vault.create(path, lines.join("\n"));
  rememberWrittenFrontmatter(app, file, { title: folder.name, synopsis: null, notes: null });
  return file;
}
