import { TFile, TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";

/** Renommage d'un dossier-chapitre : `folder` garde son identité, seul son nom change. */
export interface ChapterFolderRename {
  folder: TFolder;
  parent: TFolder;
  from: string;
  to: string;
}

/** Numéro `n` substitué dans un nom « préfixe N » existant, en conservant la
 * casse et l'espacement choisis par l'auteur. `null` si le nom n'en suit pas
 * la forme. */
export function renumberedName(current: string, pattern: RegExp, n: number): string | null {
  if (!pattern.test(current)) return null;
  return current.replace(/\d+$/, String(n));
}

/** Écarte les renommages dont la cible est tenue par un élément qui ne bouge
 * pas (comparaison insensible à la casse, comme macOS et Windows). Écarter un
 * renommage peut en bloquer un autre : on itère jusqu'à stabilité. */
function splitBlocked(renames: ChapterFolderRename[]): { ready: ChapterFolderRename[]; blocked: ChapterFolderRename[] } {
  let ready = renames;
  const blocked: ChapterFolderRename[] = [];
  for (;;) {
    const next = ready.filter((rename) => {
      const moving = new Set(ready.filter((r) => r.parent === rename.parent).map((r) => r.from.toLowerCase()));
      return !rename.parent.children.some((child) => {
        const name = child.name.toLowerCase();
        return name === rename.to.toLowerCase() && !moving.has(name);
      });
    });
    if (next.length === ready.length) return { ready, blocked };
    blocked.push(...ready.filter((r) => !next.includes(r)));
    ready = next;
  }
}

/** La note de dossier porte le nom du dossier : sans la renommer avec lui,
 * elle réapparaîtrait comme une scène ordinaire. */
async function renameWithFolderNote(app: App, folder: TFolder, name: string, settle: () => Promise<unknown>): Promise<void> {
  const oldName = folder.name;
  const parentPath = folder.parent?.path ?? "";
  const destination = normalizePath(`${parentPath}/${name}`);
  await app.fileManager.renameFile(folder, destination);
  await settle();
  const note = app.vault.getAbstractFileByPath(normalizePath(`${destination}/${oldName}.md`));
  if (note instanceof TFile && !app.vault.getAbstractFileByPath(normalizePath(`${destination}/${name}.md`))) {
    await app.fileManager.renameFile(note, normalizePath(`${destination}/${name}.md`));
    await settle();
  }
}

/** Applique un ensemble de renommages qui peuvent échanger des noms entre eux :
 * passage par des noms provisoires, puis noms définitifs. `settle` attend la
 * maintenance déclenchée par chaque renommage (annotations, mise en page,
 * images…) avant le suivant. En cas d'échec, les noms d'origine sont rétablis
 * autant que possible et l'erreur est propagée. */
export async function renameChapterFolders(
  app: App,
  renames: ChapterFolderRename[],
  settle: () => Promise<unknown>
): Promise<{ done: ChapterFolderRename[]; blocked: ChapterFolderRename[] }> {
  const { ready, blocked } = splitBlocked(renames);
  const stamp = Date.now().toString(36);
  try {
    for (let i = 0; i < ready.length; i++) {
      await renameWithFolderNote(app, ready[i].folder, `${ready[i].from} (tmp-${stamp}-${i})`, settle);
    }
    for (const rename of ready) await renameWithFolderNote(app, rename.folder, rename.to, settle);
  } catch (error) {
    // Deux passes là encore : un nom d'origine peut être occupé par un autre.
    const moved = ready.filter((r) => r.folder.name !== r.from);
    for (let i = 0; i < moved.length; i++) {
      await renameWithFolderNote(app, moved[i].folder, `${moved[i].from} (undo-${stamp}-${i})`, settle).catch(() => undefined);
    }
    for (const rename of moved) await renameWithFolderNote(app, rename.folder, rename.from, settle).catch(() => undefined);
    throw error;
  }
  return { done: ready, blocked };
}
