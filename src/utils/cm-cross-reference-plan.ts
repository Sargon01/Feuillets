import { scanPandocCrossReferenceOccurrences, type PandocCitationClaim } from "../services/cross-reference-pandoc.js";

type ClaimReader = (path: string, source: string) => readonly PandocCitationClaim[] | undefined;
const readers = new WeakMap<object, { read: ClaimReader; pending: () => boolean }>();

export function registerEditorCrossReferenceClaims(view: object, read: ClaimReader, pending: () => boolean): () => void {
  readers.set(view, { read, pending });
  return () => readers.delete(view);
}

export function editorCrossReferenceClaims(view: object, path: string, source: string): readonly PandocCitationClaim[] | undefined {
  return readers.get(view)?.read(path, source);
}

export function editorCrossReferencePending(view: object): boolean {
  return readers.get(view)?.pending() ?? false;
}

/** During resolution only the candidate spans stay raw. */
export function pendingCrossReferenceClaims(source: string): PandocCitationClaim[] {
  return scanPandocCrossReferenceOccurrences(source).map(({ from, to }) => ({ from, to, citations: [] }));
}
