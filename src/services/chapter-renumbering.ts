import { TFile, TFolder, normalizePath, type TAbstractFile } from "obsidian";
import { escapeRegExp } from "../utils/core.js";
import { buildNumbering } from "./numbering.js";

export type ChapterNumberingMode = "continu" | "parPartie" | "aucune";

export type RenumberCollision = {
  kind: "sibling-collision" | "duplicate-target" | "folder-note-collision";
  path: string;
  targetPath: string;
};

export type RenumberRollbackFailure = {
  currentPath: string;
  targetPath: string;
  reason: string;
};

export type RenameMaintenanceError = {
  step: string;
  oldPath: string;
  newPath: string;
  error: unknown;
};

export type RenameMaintenanceFlushResult = {
  ok: boolean;
  errors: RenameMaintenanceError[];
};

export type PlannedFolderRename = {
  folder: TFolder;
  parent: TFolder;
  oldPath: string;
  oldName: string;
  targetName: string;
  targetPath: string;
  folderNote: TFile | null;
  folderNoteTargetName: string | null;
};

export type PlannedFileTitleUpdate = {
  file: TFile;
  targetTitle: string;
};

export type ChapterRenumberPlan = {
  folderOps: PlannedFolderRename[];
  fileOps: PlannedFileTitleUpdate[];
  collisions: RenumberCollision[];
};

export type ChapterRenumberResult = {
  status: "ok" | "blocked" | "rolled-back" | "rollback-partial";
  changed: number;
  collisions: RenumberCollision[];
  rollbackFailures: RenumberRollbackFailure[];
  maintenanceErrors: RenameMaintenanceError[];
  failedFiles: string[];
  folderRenames: ReadonlyMap<string, string>;
};

export interface ChapterRenumberHost {
  getOrderedChildren(folder: TFolder): Array<TFile | TFolder>;
  roleOfFolder(folder: TFolder): "chapitre" | "partie";
  roleOfFile(file: TFile): "chapitre" | "scene";
  isFrontMatter(node: TFile | TFolder): boolean;
  isOuvrageRoot(folder: TFolder): boolean;
  folderNoteFor(folder: TFolder): TFile | null;
  readFrontmatterTitle(file: TFile): string;
  titleFor(file: TFile): string;
  renameNode(node: TAbstractFile, newPath: string): Promise<void>;
  editFileTitle(file: TFile, nextTitle: string | undefined): Promise<void>;
  findExistingCaseInsensitive(targetPath: string, ignoreNode?: TAbstractFile): TAbstractFile | null;
  flushRenameMaintenance(): Promise<RenameMaintenanceFlushResult>;
}

export type ChapterRenumberOptions = {
  chapterNumbering: ChapterNumberingMode;
  renamePrefix: string;
};

/**
 * Computes the renumbered target name while strictly preserving the user's
 * prefix casing and spacing (e.g. `Chapitre 2` -> `Chapitre 1`,
 * `chapitre 2` -> `chapitre 1`, `CHAPITRE  3` -> `CHAPITRE  1`).
 * Returns `null` for custom names (Prologue, Epilogue, Interlude, custom titles).
 */
export function preserveCaseTargetName(
  currentName: string,
  prefix: string,
  chapterNumber: number,
): string | null {
  const cleanPrefix = prefix.trim() || "chapitre";
  const pattern = new RegExp(`^(${escapeRegExp(cleanPrefix)})(\\s*)(\\d+)$`, "i");
  const match = currentName.match(pattern);
  if (!match) return null;
  return `${match[1]}${match[2]}${chapterNumber}`;
}

function parseChapterNumberLabel(label: string | undefined): number | null {
  if (!label) return null;
  const match = label.match(/^(\d+)\.$/);
  return match ? Number(match[1]) : null;
}

function siblingNamesCaseInsensitive(folder: TFolder): Set<string> {
  const names = new Set<string>();
  for (const child of folder.children) {
    names.add(child.name.toLowerCase());
  }
  return names;
}

function allocateUniqueTempName(
  parent: TFolder,
  reservedLower: Set<string>,
  runToken: string,
  index: number,
  suffix = "",
): string {
  const existing = siblingNamesCaseInsensitive(parent);
  let attempt = 0;
  while (true) {
    const extra = attempt === 0 ? "" : `-${attempt}`;
    const candidate = `__feuillets-renumber-tmp-${runToken}-${index}${extra}${suffix}`;
    const lower = candidate.toLowerCase();
    if (!existing.has(lower) && !reservedLower.has(lower)) {
      reservedLower.add(lower);
      return candidate;
    }
    attempt += 1;
  }
}

/**
 * Pure planning pass over the live vault tree, reusing `buildNumbering()` so
 * physical renumbering strictly matches visual numbering for `Front`, parts,
 * independent ouvrages, and custom chapter names.
 * Pre-validates all sibling and internal folder-note collisions before any mutation.
 */
export function planChapterRenumbering(
  host: Pick<
    ChapterRenumberHost,
    | "getOrderedChildren"
    | "roleOfFolder"
    | "roleOfFile"
    | "isFrontMatter"
    | "isOuvrageRoot"
    | "folderNoteFor"
    | "readFrontmatterTitle"
    | "titleFor"
  >,
  root: TFolder,
  options: ChapterRenumberOptions,
): ChapterRenumberPlan {
  const chapMode = options.chapterNumbering || "continu";
  if (chapMode === "aucune") {
    return { folderOps: [], fileOps: [], collisions: [] };
  }
  const prefix = options.renamePrefix.trim() || "chapitre";

  const orderedChildrenExcludingSubOuvrages = (folder: TFolder): Array<TFile | TFolder> =>
    host.getOrderedChildren(folder).filter(
      (child) => !(child instanceof TFolder && child !== root && host.isOuvrageRoot(child)),
    );

  const numberingMap = buildNumbering(
    { chapterNumbering: chapMode, sceneNumbering: "aucune" },
    root as unknown as Parameters<typeof buildNumbering>[1],
    {
      getOrderedChildren: (node) =>
        (node instanceof TFolder ? orderedChildrenExcludingSubOuvrages(node) : []) as unknown as Parameters<typeof buildNumbering>[1][],
      roleOfFolder: (node) => (node instanceof TFolder ? host.roleOfFolder(node) : "chapitre"),
      isFrontMatter: (node) =>
        node instanceof TFolder || node instanceof TFile ? host.isFrontMatter(node) : false,
      isFolder: (node) => node instanceof TFolder,
    },
  );

  const folderOps: PlannedFolderRename[] = [];
  const fileOps: PlannedFileTitleUpdate[] = [];
  const collisions: RenumberCollision[] = [];

  const walk = (folder: TFolder): void => {
    for (const child of orderedChildrenExcludingSubOuvrages(folder)) {
      if (host.isFrontMatter(child)) continue;

      if (child instanceof TFolder) {
        if (host.roleOfFolder(child) === "chapitre") {
          const num = parseChapterNumberLabel(numberingMap.get(child.path));
          if (num === null) continue;
          const targetName = preserveCaseTargetName(child.name, prefix, num);
          if (!targetName || targetName === child.name) continue;
          const folderNote = host.folderNoteFor(child);
          folderOps.push({
            folder: child,
            parent: folder,
            oldPath: child.path,
            oldName: child.name,
            targetName,
            targetPath: normalizePath(`${folder.path}/${targetName}`),
            folderNote,
            folderNoteTargetName: folderNote ? `${targetName}.md` : null,
          });
        } else {
          walk(child);
        }
      } else if (host.roleOfFile(child) === "chapitre") {
        const num = parseChapterNumberLabel(numberingMap.get(child.path));
        if (num === null) continue;
        const fmTitle = host.readFrontmatterTitle(child);
        const sourceText = fmTitle || child.basename;
        const targetTitle = preserveCaseTargetName(sourceText, prefix, num);
        if (targetTitle && host.titleFor(child) !== targetTitle) {
          fileOps.push({ file: child, targetTitle });
        }
      }
    }
  };

  walk(root);

  // Pre-validate all interdependent folder renames and internal folder-note collisions.
  const opsByParent = new Map<TFolder, PlannedFolderRename[]>();
  for (const op of folderOps) {
    const list = opsByParent.get(op.parent) ?? [];
    list.push(op);
    opsByParent.set(op.parent, list);
  }

  for (const [parent, ops] of opsByParent) {
    const scheduledFolders = new Set<TAbstractFile>(ops.map((op) => op.folder));
    const unscheduledLower = new Set<string>();
    for (const sibling of parent.children) {
      if (!scheduledFolders.has(sibling)) {
        unscheduledLower.add(sibling.name.toLowerCase());
      }
    }
    const seenTargetsLower = new Set<string>();
    for (const op of ops) {
      const targetLower = op.targetName.toLowerCase();
      if (unscheduledLower.has(targetLower)) {
        collisions.push({ kind: "sibling-collision", path: op.oldPath, targetPath: op.targetPath });
      } else if (seenTargetsLower.has(targetLower)) {
        collisions.push({ kind: "duplicate-target", path: op.oldPath, targetPath: op.targetPath });
      } else {
        seenTargetsLower.add(targetLower);
      }

      if (op.folderNote && op.folderNoteTargetName) {
        const noteTargetLower = op.folderNoteTargetName.toLowerCase();
        const conflictingChild = op.folder.children.find(
          (inner) => inner !== op.folderNote && inner.name.toLowerCase() === noteTargetLower,
        );
        if (conflictingChild) {
          collisions.push({
            kind: "folder-note-collision",
            path: op.folderNote.path,
            targetPath: normalizePath(`${op.targetPath}/${op.folderNoteTargetName}`),
          });
        }
      }
    }
  }

  return { folderOps, fileOps, collisions };
}

type CompletedRename = {
  node: TAbstractFile;
  fromPath: string;
  toPath: string;
};

type CompletedTitleEdit = {
  file: TFile;
  previousTitle: string | undefined;
};

/**
 * Executes a chapter renumbering pass on the live vault state with:
 * - Pre-validation (aborts entire batch on any blocking collision before mutating),
 * - Two-phase temp renames for cycles / case-insensitive overlaps,
 * - Lockstep folder-note renaming,
 * - Awaited reference maintenance between phases,
 * - Safe reverse rollback that never overwrites an existing file.
 */
export async function executeChapterRenumbering(
  host: ChapterRenumberHost,
  root: TFolder,
  options: ChapterRenumberOptions,
): Promise<ChapterRenumberResult> {
  // Wait for any prior rename maintenance to finish before planning against live state.
  const preFlush = await host.flushRenameMaintenance();
  if (!preFlush.ok) {
    return {
      status: "blocked",
      changed: 0,
      collisions: [],
      rollbackFailures: [],
      maintenanceErrors: preFlush.errors,
      failedFiles: [],
      folderRenames: new Map(),
    };
  }

  const plan = planChapterRenumbering(host, root, options);
  if (plan.collisions.length > 0) {
    return {
      status: "blocked",
      changed: 0,
      collisions: plan.collisions,
      rollbackFailures: [],
      maintenanceErrors: [],
      failedFiles: [],
      folderRenames: new Map(),
    };
  }

  if (plan.folderOps.length === 0 && plan.fileOps.length === 0) {
    return {
      status: "ok",
      changed: 0,
      collisions: [],
      rollbackFailures: [],
      maintenanceErrors: [],
      failedFiles: [],
      folderRenames: new Map(),
    };
  }

  const runToken = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);

  const completedRenames: CompletedRename[] = [];
  const completedTitleEdits: CompletedTitleEdit[] = [];
  const maintenanceErrors: RenameMaintenanceError[] = [];

  const rollbackAll = async (): Promise<RenumberRollbackFailure[]> => {
    const failures: RenumberRollbackFailure[] = [];

    for (let i = completedTitleEdits.length - 1; i >= 0; i -= 1) {
      const edit = completedTitleEdits[i];
      try {
        await host.editFileTitle(edit.file, edit.previousTitle);
      } catch (error) {
        failures.push({
          currentPath: edit.file.path,
          targetPath: edit.file.path,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    for (let i = completedRenames.length - 1; i >= 0; i -= 1) {
      const step = completedRenames[i];
      if (step.node.path === step.fromPath) continue;
      // Never overwrite an existing file or folder during rollback.
      const occupant = host.findExistingCaseInsensitive(step.fromPath, step.node);
      if (occupant) {
        failures.push({
          currentPath: step.node.path,
          targetPath: step.fromPath,
          reason: "destination-occupied",
        });
        continue;
      }
      try {
        await host.renameNode(step.node, step.fromPath);
      } catch (error) {
        failures.push({
          currentPath: step.node.path,
          targetPath: step.fromPath,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const rollbackFlush = await host.flushRenameMaintenance();
    if (!rollbackFlush.ok) {
      maintenanceErrors.push(...rollbackFlush.errors);
      for (const err of rollbackFlush.errors) {
        failures.push({
          currentPath: err.newPath,
          targetPath: err.oldPath,
          reason: `maintenance:${err.step}: ${err.error instanceof Error ? err.error.message : String(err.error)}`,
        });
      }
    }
    return failures;
  };

  // Group folder renames by parent to determine which parents need 2-phase temp moves.
  const opsByParent = new Map<TFolder, PlannedFolderRename[]>();
  for (const op of plan.folderOps) {
    const list = opsByParent.get(op.parent) ?? [];
    list.push(op);
    opsByParent.set(op.parent, list);
  }

  const tempPaths = new Map<PlannedFolderRename, string>();
  const directOps: PlannedFolderRename[] = [];
  const twoPhaseOps: PlannedFolderRename[] = [];

  for (const [parent, ops] of opsByParent) {
    const existingLower = siblingNamesCaseInsensitive(parent);
    const needsTwoPhase = ops.some((op) => existingLower.has(op.targetName.toLowerCase()));
    if (!needsTwoPhase) {
      directOps.push(...ops);
      continue;
    }
    const reservedLower = new Set<string>();
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i];
      const tempName = allocateUniqueTempName(parent, reservedLower, runToken, i);
      tempPaths.set(op, normalizePath(`${parent.path}/${tempName}`));
      twoPhaseOps.push(op);
    }
  }

  try {
    // Phase 1: move overlapping folders to unique temporary names.
    for (const op of twoPhaseOps) {
      const tempPath = tempPaths.get(op)!;
      const fromPath = op.folder.path;
      await host.renameNode(op.folder, tempPath);
      completedRenames.push({ node: op.folder, fromPath, toPath: tempPath });
    }
    if (twoPhaseOps.length > 0) {
      const flush1 = await host.flushRenameMaintenance();
      if (!flush1.ok) {
        maintenanceErrors.push(...flush1.errors);
        throw new Error("Rename maintenance failed during phase 1");
      }
    }

    // Phase 2: move temporary folders and direct folders to their final paths.
    for (const op of [...twoPhaseOps, ...directOps]) {
      const fromPath = op.folder.path;
      await host.renameNode(op.folder, op.targetPath);
      completedRenames.push({ node: op.folder, fromPath, toPath: op.targetPath });
    }
    if (plan.folderOps.length > 0) {
      const flush2 = await host.flushRenameMaintenance();
      if (!flush2.ok) {
        maintenanceErrors.push(...flush2.errors);
        throw new Error("Rename maintenance failed during phase 2");
      }
    }

    // Phase 3: rename folder notes in lockstep and update matching frontmatter title.
    let noteCounter = 0;
    for (const op of plan.folderOps) {
      if (!op.folderNote || !op.folderNoteTargetName) continue;
      const note = op.folderNote;
      const targetNotePath = normalizePath(`${op.targetPath}/${op.folderNoteTargetName}`);
      if (note.path !== targetNotePath) {
        if (note.path.toLowerCase() === targetNotePath.toLowerCase()) {
          // Case-only folder note rename on APFS/Windows requires a temporary hop.
          const reserved = new Set<string>();
          const tempNoteName = allocateUniqueTempName(op.folder, reserved, runToken, noteCounter++, ".md");
          const tempNotePath = normalizePath(`${op.targetPath}/${tempNoteName}`);
          const fromPath = note.path;
          await host.renameNode(note, tempNotePath);
          completedRenames.push({ node: note, fromPath, toPath: tempNotePath });
          const flushHop = await host.flushRenameMaintenance();
          if (!flushHop.ok) {
            maintenanceErrors.push(...flushHop.errors);
            throw new Error("Rename maintenance failed during folder-note temp hop");
          }
          await host.renameNode(note, targetNotePath);
          completedRenames.push({ node: note, fromPath: tempNotePath, toPath: targetNotePath });
        } else {
          const fromPath = note.path;
          await host.renameNode(note, targetNotePath);
          completedRenames.push({ node: note, fromPath, toPath: targetNotePath });
        }
      }

      const currentTitle = host.readFrontmatterTitle(note);
      if (currentTitle === op.oldName) {
        await host.editFileTitle(note, op.targetName);
        completedTitleEdits.push({ file: note, previousTitle: currentTitle });
      }
    }
    if (plan.folderOps.some((op) => op.folderNote !== null)) {
      const flush3 = await host.flushRenameMaintenance();
      if (!flush3.ok) {
        maintenanceErrors.push(...flush3.errors);
        throw new Error("Rename maintenance failed during folder-note phase");
      }
    }
  } catch (error) {
    console.error("Feuillets: chapter renumbering failed, rolling back", error);
    const rollbackFailures = await rollbackAll();
    return {
      status: rollbackFailures.length > 0 ? "rollback-partial" : "rolled-back",
      changed: 0,
      collisions: [],
      rollbackFailures,
      maintenanceErrors,
      failedFiles: [],
      folderRenames: new Map(),
    };
  }

  // Phase 4: update frontmatter titles of standalone chapter files.
  const failedFiles: string[] = [];
  let changed = plan.folderOps.length;
  for (const op of plan.fileOps) {
    try {
      await host.editFileTitle(op.file, op.targetTitle);
      changed += 1;
    } catch (error) {
      failedFiles.push(op.file.path);
      console.error(`Feuillets: ${op.file.path}`, error);
    }
  }

  const folderRenames = new Map<string, string>();
  for (const op of plan.folderOps) {
    folderRenames.set(op.oldPath, op.targetPath);
  }

  return {
    status: "ok",
    changed,
    collisions: [],
    rollbackFailures: [],
    maintenanceErrors,
    failedFiles,
    folderRenames,
  };
}

/**
 * Remaps `moveStack` undo entries simultaneously after a batch of folder renames
 * so undoing a swap or rotation restores the original folders to their prior positions.
 */
export function remapMoveHistoryPaths<
  T extends
    | { type: "reorder"; parentPath: string; order: string[] }
    | {
        type: "move";
        nodeName: string;
        srcParentPath: string;
        destFolderPath: string;
        srcOrder: string[];
        destOrder: string[];
      },
>(entries: T[], folderRenames: ReadonlyMap<string, string>): void {
  if (folderRenames.size === 0 || entries.length === 0) return;

  const remapFullPath = (path: string): string => {
    const direct = folderRenames.get(path);
    if (direct !== undefined) return direct;
    for (const [oldPath, newPath] of folderRenames) {
      if (path.startsWith(`${oldPath}/`)) {
        return `${newPath}${path.slice(oldPath.length)}`;
      }
    }
    return path;
  };

  const remapChildName = (parentPath: string, childName: string): string => {
    const childPath = normalizePath(parentPath ? `${parentPath}/${childName}` : childName);
    const mapped = folderRenames.get(childPath);
    if (!mapped) return childName;
    const slash = mapped.lastIndexOf("/");
    return slash >= 0 ? mapped.slice(slash + 1) : mapped;
  };

  for (const entry of entries) {
    if (entry.type === "reorder") {
      const oldParent = entry.parentPath;
      entry.order = entry.order.map((name) => remapChildName(oldParent, name));
      entry.parentPath = remapFullPath(oldParent);
    } else {
      const oldSrc = entry.srcParentPath;
      const oldDest = entry.destFolderPath;
      entry.nodeName = remapChildName(oldDest, entry.nodeName);
      entry.srcOrder = entry.srcOrder.map((name) => remapChildName(oldSrc, name));
      entry.destOrder = entry.destOrder.map((name) => remapChildName(oldDest, name));
      entry.srcParentPath = remapFullPath(oldSrc);
      entry.destFolderPath = remapFullPath(oldDest);
    }
  }
}

/**
 * Serialized FIFO maintenance queue for `vault.on("rename")` async tasks.
 * Prevents races between multi-phase renames without deadlocking when a task
 * itself triggers a re-entrant `rename` event (e.g. mirrored image folder rename).
 */
export class RenameMaintenanceQueue {
  private pending: Array<() => Promise<void>> = [];
  private activeDrain: Promise<void> | null = null;
  private pendingErrors: RenameMaintenanceError[] = [];

  enqueue(
    oldPath: string,
    newPath: string,
    tasks: ReadonlyArray<{ step: string; run: () => Promise<void> }>,
  ): void {
    const runBatch = async (): Promise<void> => {
      await Promise.all(
        tasks.map(async (task) => {
          try {
            await task.run();
          } catch (error) {
            this.pendingErrors.push({ step: task.step, oldPath, newPath, error });
            console.error(`Feuillets rename maintenance (${task.step})`, oldPath, newPath, error);
          }
        }),
      );
    };

    if (!this.activeDrain) {
      // Set `activeDrain` BEFORE invoking `runBatch()` synchronously so that any
      // synchronous re-entrant `enqueue()` queues onto `this.pending` instead of
      // being overwritten or bypassed by `flush()`.
      let resolveDrain!: () => void;
      this.activeDrain = new Promise<void>((resolve) => { resolveDrain = resolve; });
      void (async () => {
        try {
          await runBatch();
          while (this.pending.length > 0) {
            const next = this.pending.shift()!;
            await next();
          }
        } finally {
          this.activeDrain = null;
          resolveDrain();
        }
      })();
      return;
    }

    this.pending.push(runBatch);
  }

  /**
   * Drains all currently queued tasks AND any re-entrant tasks enqueued while
   * draining, returning whether all maintenance steps succeeded.
   */
  async flush(): Promise<RenameMaintenanceFlushResult> {
    while (this.activeDrain) {
      await this.activeDrain;
    }
    const errors = this.pendingErrors;
    this.pendingErrors = [];
    return { ok: errors.length === 0, errors };
  }
}
