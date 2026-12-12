import { TFile, type App, type TFolder } from "obsidian";
import { ouvrageRelativePath } from "./editorial-roots.js";

export function coverSettingsOwners(meta: ProjectMeta): Array<ProjectMeta | OuvrageConfig> {
  return [meta, ...Object.values(meta.folderWorkspaces ?? {}).flatMap(workspace =>
    workspace?.ouvrage && typeof workspace.ouvrage === "object" ? [workspace.ouvrage] : [])];
}

function coverSettingsOwner(settings: FeuilletsSettings, root: TFolder, editorialRoot = root) {
  const meta = settings.projectMeta?.[root.path];
  if (editorialRoot.path === root.path) return meta;
  const relative = ouvrageRelativePath(root.path, editorialRoot.path);
  return relative ? meta?.folderWorkspaces?.[relative]?.ouvrage : undefined;
}

export function isFullPageCover(value: unknown): value is FullPageCover {
  if (!value || typeof value !== "object") return false;
  const { path, enabled, fit } = value as Partial<FullPageCover>;
  return typeof path === "string" && path.length > 0 && typeof enabled === "boolean" && (fit === "fill" || fit === "fit");
}

export function fullPageCoverFor(settings: FeuilletsSettings, root: TFolder, editorialRoot = root): FullPageCover | undefined {
  const cover = coverSettingsOwner(settings, root, editorialRoot)?.fullPageCover;
  return isFullPageCover(cover) ? cover : undefined;
}

export function setFullPageCover(settings: FeuilletsSettings, root: TFolder, editorialRoot: TFolder, cover?: FullPageCover): void {
  const meta = settings.projectMeta ??= {};
  if (cover && root.path === editorialRoot.path) meta[root.path] ??= {};
  const owner = coverSettingsOwner(settings, root, editorialRoot);
  if (!owner) return;
  if (cover) owner.fullPageCover = cover;
  else delete owner.fullPageCover;
}

const coverImageTypes = { png: "png", jpg: "jpg", jpeg: "jpg", gif: "gif", bmp: "bmp", webp: "png", svg: "png" } as const;
type CoverExtension = keyof typeof coverImageTypes;
export type CoverImage = {
  file: TFile;
  url: string;
  width: number;
  height: number;
  fit: FullPageCover["fit"];
};

function coverExtension(file: TFile): CoverExtension | undefined {
  const ext = file.extension.toLowerCase();
  return Object.prototype.hasOwnProperty.call(coverImageTypes, ext) ? ext as CoverExtension : undefined;
}

export function isCoverImageFile(file: TFile): boolean {
  return coverExtension(file) !== undefined;
}

export function coverImageFile(app: App, path: string): TFile | undefined {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile && isCoverImageFile(file) ? file : undefined;
}

type CoverSource = Omit<CoverImage, "file" | "fit">;
// Keep only the resource URL and dimensions, keyed by Obsidian's file identity
// and revision. Chromium handles the shared image resource across previews.
const coverSources = new WeakMap<TFile, { url: string; mtime: number; size: number; source: Promise<CoverSource | undefined> }>();

async function loadCoverSource(url: string): Promise<CoverSource | undefined> {
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth && image.naturalHeight) return { url, width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    // Missing or unreadable image. The document can still be composed.
  }
  return undefined;
}

export async function resolveCoverImage(app: App, cover?: FullPageCover): Promise<CoverImage | undefined> {
  if (!cover) return undefined;
  const file = coverImageFile(app, cover.path);
  if (!file) return undefined;
  const url = app.vault.getResourcePath(file);
  const { mtime, size } = file.stat;
  let cached = coverSources.get(file);
  if (!cached || cached.url !== url || cached.mtime !== mtime || cached.size !== size) {
    cached = { url, mtime, size, source: loadCoverSource(url) };
    coverSources.set(file, cached);
  }
  const source = await cached.source;
  if (!source && coverSources.get(file) === cached) coverSources.delete(file);
  return source ? { ...source, file, fit: cover.fit } : undefined;
}

export async function wordCoverMedia(app: App, cover: CoverImage) {
  const ext = coverExtension(cover.file);
  if (!ext) throw new Error("Unsupported cover image");
  if (ext !== "webp" && ext !== "svg") {
    return { type: coverImageTypes[ext], data: new Uint8Array(await app.vault.readBinary(cover.file)) };
  }
  // Word uses PNG for cover formats the docx library cannot embed directly.
  // Do this only during DOCX export, keeping the source and page crop intact.
  const image = new Image();
  image.src = cover.url;
  await image.decode();
  const canvas = createEl("canvas");
  const scale = Math.min(1, 4096 / Math.max(cover.width, cover.height));
  canvas.width = Math.max(1, Math.round(cover.width * scale));
  canvas.height = Math.max(1, Math.round(cover.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot render cover image");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("Cannot encode cover image");
  return { type: "png" as const, data: new Uint8Array(await png.arrayBuffer()) };
}
