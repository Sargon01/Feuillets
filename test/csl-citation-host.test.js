import assert from "node:assert/strict";
import test from "node:test";
import { partialCslResult, partialCslSource } from "./helpers/csl-partial-result.js";

const isCompiledTest = import.meta.url.includes("/.test-dist/");
const compiledModule = (p) => new URL(`../.test-dist/${p}`, import.meta.url).href;
const modulePath = (p) => (isCompiledTest ? `../${p}` : compiledModule(p));

const {
  CslCitationHost,
  resolveCslLocale,
  DEFAULT_CSL_PROVIDER_ID,
} = await import(modulePath("src/services/csl-citation-host.js"));

const {
  CitationEngineRegistry,
} = await import(modulePath("src/api/citation-engine.js"));

const { TFile, TFolder } = await import("obsidian");
const { createFakeVault } = await import(modulePath("test/helpers/fake-vault.js"));
const { parsePandocCitationDocument } = await import(modulePath("src/services/pandoc-citation-parser.js"));

function deferred() {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
}

for (const grouped of [false, true]) {
  test(`Host accepts valid citations around an unresolved ${grouped ? "group" : "citation"}`, async (t) => {
    const setup = createMockProjectSetup();
    const registry = new CitationEngineRegistry();
    registry.register(createMockProvider({ renderDocument: async (request) => partialCslResult(request) }));
    const host = new CslCitationHost({ ...setup, citationRegistry: registry });
    t.after(() => host.dispose());
    const source = partialCslSource(grouped);
    const snapshot = await host.renderDocument("partial", source, setup.projectRoot, null);
    assert.equal(snapshot.status, "ready");
    assert.equal(snapshot.citationByClusterId.size, 2);
    const occurrences = snapshot.parsedDocument.occurrences;
    assert.ok(snapshot.citationByClusterId.has(occurrences[0].clusterId));
    assert.ok(snapshot.citationByClusterId.has(occurrences[2].clusterId));
    assert.equal(snapshot.citationByClusterId.has(occurrences[1].clusterId), false);
    assert.equal(snapshot.result.diagnostics[0].clusterId, occurrences[1].clusterId);
    assert.equal(snapshot.result.diagnostics[0].citekey, "missing9999");
    assert.equal(snapshot.result.diagnostics[0].severity, "error");
    assert.equal(host.getLatestSnapshot("partial"), snapshot);
  });
}

for (const failure of ["style", "missing diagnostic", "foreign cluster", "foreign key", "rendered unknown", "duplicate output", "unknown output"]) {
  test(`Host rejects structurally unsafe partial output: ${failure}`, async (t) => {
    const setup = createMockProjectSetup();
    const registry = new CitationEngineRegistry();
    registry.register(createMockProvider({ renderDocument: async (request) => {
      const result = partialCslResult(request);
      if (failure === "style") result.diagnostics.push({ severity: "error", code: "CSL_STYLE_ERROR", message: "Invalid XML" });
      if (failure === "missing diagnostic") result.diagnostics = [];
      if (failure === "foreign cluster") result.diagnostics[0].clusterId = "foreign";
      if (failure === "foreign key") result.diagnostics[0].citekey = "foreign";
      if (failure === "rendered unknown") result.citations.push({ ...result.citations[0], clusterId: request.clusters[1].id });
      if (failure === "duplicate output") result.citations.push(result.citations[0]);
      if (failure === "unknown output") result.citations.push({ ...result.citations[0], clusterId: "foreign" });
      return result;
    } }));
    const host = new CslCitationHost({ ...setup, citationRegistry: registry });
    t.after(() => host.dispose());
    const snapshot = await host.renderDocument("unsafe", partialCslSource(false), setup.projectRoot, null);
    assert.equal(snapshot.status, "engine-error");
    assert.equal(host.getLatestSnapshot("unsafe"), null);
  });
}

function resultForRequest(request, diagnostics = []) {
  return {
    documentId: request.documentId,
    revision: request.revision,
    citations: request.clusters.map((cluster) => ({
      clusterId: cluster.id,
      plainText: cluster.items[0].id,
      content: [{ type: "text", text: cluster.items[0].id }],
    })),
    bibliography: null,
    diagnostics,
  };
}

function createMockProvider(overrides = {}) {
  return {
    id: "feuillets-csl",
    name: "Feuillets CSL",
    version: "2.0.0",
    renderDocument: async (req) => ({
      documentId: req.documentId,
      revision: req.revision,
      citations: [
        {
          clusterId: req.clusters[0]?.id ?? "citation:0:10",
          plainText: "(Smith, 2024)",
          content: [
            {
              type: "span",
              style: { fontStyle: "normal" },
              children: [{ type: "text", text: "(Smith, 2024)" }],
            },
          ],
        },
      ],
      bibliography: null,
      diagnostics: [],
    }),
    disposeDocument: (_id) => {},
    ...overrides,
  };
}

function createMockProjectSetup(extraFiles = []) {
  const project = new TFolder("PROJECT");
  const projectResearch = new TFolder("PROJECT/Research");
  const bibFile = new TFile("PROJECT/Research/refs.bib");
  bibFile.extension = "bib";
  bibFile.stat = { mtime: 12345, size: 500 };
  bibFile.content = "@article{smith2024, author={Smith}, year={2024}}";

  const cslFile = new TFile("PROJECT/Research/style.csl");
  cslFile.extension = "csl";
  cslFile.stat = { mtime: 67890, size: 300 };
  cslFile.content = "<style><info><title>APA</title></info></style>";

  projectResearch.parent = project;
  projectResearch.children = [bibFile, cslFile, ...extraFiles];
  bibFile.parent = projectResearch;
  cslFile.parent = projectResearch;
  for (const ef of extraFiles) ef.parent = projectResearch;
  project.children = [projectResearch];

  const { vault } = createFakeVault([
    project,
    projectResearch,
    bibFile,
    cslFile,
    ...extraFiles,
  ]);

  const settings = {
    projectFolder: project.path,
    projectMeta: {
      [project.path]: {
        researchFolderLinks: {
          [project.path]: projectResearch.path,
        },
        citekeyBibliographyPath: "refs.bib",
        citekeyCslPath: "style.csl",
      },
    },
  };

  const app = { vault };
  return { app, settings, projectRoot: project, bibFile, cslFile };
}

test("resolveCslLocale: legacy and explicit bibliography locales", () => {
  assert.equal(resolveCslLocale("fr"), "fr-FR");
  assert.equal(resolveCslLocale("fr-FR"), "fr-FR");
  assert.equal(resolveCslLocale("en"), "en-US");
  assert.equal(resolveCslLocale("en-US"), "en-US");

  for (const locale of ["es-ES", "de-DE", "pt-BR", "tr-TR"]) assert.equal(resolveCslLocale(locale), locale);

  // Other variants or languages must return undefined
  assert.equal(resolveCslLocale("fr-CA"), undefined);
  assert.equal(resolveCslLocale("en-GB"), undefined);
  assert.equal(resolveCslLocale("de"), undefined);
  assert.equal(resolveCslLocale("es"), undefined);
  assert.equal(resolveCslLocale(""), undefined);
  assert.equal(resolveCslLocale(null), undefined);
  assert.equal(resolveCslLocale(undefined), undefined);
});

test("bibliography locale is persisted independently and sent on each change", async (t) => {
  const setup = createMockProjectSetup();
  const requests = [];
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider({ renderDocument: async (request) => { requests.push(request); return partialCslResult(request); } }));
  const host = new CslCitationHost({ ...setup, citationRegistry: registry });
  t.after(() => host.dispose());
  for (const locale of ["es-ES", "de-DE", "pt-BR", "tr-TR"]) {
    setup.settings.projectMeta.PROJECT.citationLocale = locale;
    setup.settings.projectMeta = JSON.parse(JSON.stringify(setup.settings.projectMeta));
    const result = await host.renderDocument("locale", "[@smith2024]", setup.projectRoot, null);
    assert.equal(result.status, "ready");
    assert.equal(requests.at(-1).locale, locale);
  }
  assert.equal(requests.length, 4);
});

test("renderDocument: returns provider-unavailable when provider is not registered", async () => {
  assert.equal(DEFAULT_CSL_PROVIDER_ID, "feuillets-csl");
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  const host = new CslCitationHost({ app, settings, citationRegistry: registry });

  const snapshot = await host.renderDocument("doc-1", "[@smith2024]", projectRoot, null);
  assert.equal(snapshot.status, "provider-unavailable");
  assert.ok(snapshot.reason.includes("feuillets-csl"));

  host.dispose();
});

test("renderDocument: resolves registered provider successfully", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  const snapshot = await host.renderDocument("doc-1", "[@smith2024]", projectRoot, null);

  assert.equal(snapshot.status, "ready");
  assert.equal(snapshot.documentId, "doc-1");
  assert.equal(snapshot.revision, 1);
  assert.equal(snapshot.result.citations.length, 1);
  assert.equal(snapshot.parsedDocument.occurrences.length, 1);

  host.dispose();
});

test("renderDocument: returns resources-unavailable when bibliography is missing", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  // Clear bibliography path
  delete settings.projectMeta[projectRoot.path].citekeyBibliographyPath;

  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());
  const host = new CslCitationHost({ app, settings, citationRegistry: registry });

  const snapshot = await host.renderDocument("doc-1", "[@smith2024]", projectRoot, null);
  assert.equal(snapshot.status, "resources-unavailable");
  assert.equal(snapshot.bibliographyStatus, "not_configured");

  host.dispose();
});

test("renderDocument: returns resources-unavailable when CSL style is missing", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  delete settings.projectMeta[projectRoot.path].citekeyCslPath;

  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());
  const host = new CslCitationHost({ app, settings, citationRegistry: registry });

  const snapshot = await host.renderDocument("doc-1", "[@smith2024]", projectRoot, null);
  assert.equal(snapshot.status, "resources-unavailable");
  assert.equal(snapshot.cslStatus, "not_configured");

  host.dispose();
});

test("renderDocument: sends normalized paths and mtime:size version tokens", async () => {
  const { app, settings, projectRoot, bibFile, cslFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  let capturedRequest = null;
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        capturedRequest = req;
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  await host.renderDocument("doc-1", "[@smith2024]", projectRoot, null);

  assert.ok(capturedRequest);
  assert.equal(capturedRequest.documentId, "doc-1");
  assert.equal(capturedRequest.revision, 1);
  assert.equal(capturedRequest.style.id, cslFile.path);
  assert.equal(capturedRequest.style.version, "67890:300");
  assert.equal(capturedRequest.bibliographies[0].id, bibFile.path);
  assert.equal(capturedRequest.bibliographies[0].version, "12345:500");
  assert.equal(capturedRequest.bibliographies[0].format, "bibtex");
  assert.equal(typeof capturedRequest.bibliographies[0].content, "string");
  assert.equal(typeof capturedRequest.style.xml, "string");

  host.dispose();
});

test("asynchronous race condition: older revision resolving later cannot overwrite newer snapshot", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  const startedRev1 = deferred();

  let resolveRev1 = null;
  const promiseRev1 = new Promise((resolve) => {
    resolveRev1 = resolve;
  });

  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        if (req.revision === 1) {
          startedRev1.resolve();
          // Delay revision 1 until manually resolved
          await promiseRev1;
          return {
            documentId: req.documentId,
            revision: 1,
            citations: [{ clusterId: req.clusters[0].id, plainText: "Rev1", content: [] }],
            bibliography: null,
            diagnostics: [],
          };
        }

        // Revision 2 resolves immediately
        return {
          documentId: req.documentId,
          revision: 2,
          citations: [{ clusterId: req.clusters[0].id, plainText: "Rev2", content: [] }],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });

  // 1. Request Rev 1 starts
  const req1Promise = host.renderDocument("doc-race", "[@rev1_key]", projectRoot, null);
  await startedRev1.promise;

  // 2. Request Rev 2 starts
  const req2Promise = host.renderDocument("doc-race", "[@rev2_key]", projectRoot, null);

  // 3. Revision 2 resolves first
  const snap2 = await req2Promise;
  assert.equal(snap2.status, "ready");
  assert.equal(snap2.revision, 2);
  assert.equal(snap2.result.citations[0].plainText, "Rev2");

  // Verify host's cached snapshot is revision 2
  assert.equal(host.getLatestSnapshot("doc-race")?.revision, 2);

  // 4. Revision 1 resolves later
  resolveRev1();
  const snap1 = await req1Promise;
  assert.equal(snap1.status, "ready");
  assert.equal(snap1.revision, 2);
  assert.equal(snap1.result.citations[0].plainText, "Rev2");

  // The returned snapshot for rev 1 must NOT downgrade the session
  assert.equal(host.getLatestSnapshot("doc-race")?.revision, 2);
  assert.equal(
    host.getLatestSnapshot("doc-race")?.result.citations[0].plainText,
    "Rev2"
  );

  host.dispose();
});

test("renderDocument: handles provider throw safely without throwing to caller", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  registry.register(
    createMockProvider({
      renderDocument: async () => {
        throw new Error("citeproc engine crash");
      },
    })
  );

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  const snapshot = await host.renderDocument("doc-err", "[@smith2024]", projectRoot, null);

  assert.equal(snapshot.status, "engine-error");
  assert.ok(snapshot.reason.includes("citeproc engine crash"));

  host.dispose();
});

test("renderDocument: rejects structurally invalid provider result", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  registry.register(
    createMockProvider({
      renderDocument: async () => ({
        // Missing documentId and revision
        citations: "invalid",
      }),
    })
  );

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  const snapshot = await host.renderDocument("doc-invalid", "[@smith2024]", projectRoot, null);

  assert.equal(snapshot.status, "engine-error");
  assert.ok(snapshot.reason.includes("invalid result structure"));

  host.dispose();
});

test("renderDocument: rejects result with revision mismatch", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  registry.register(
    createMockProvider({
      renderDocument: async (req) => ({
        documentId: req.documentId,
        revision: 9999, // Mismatched revision
        citations: [],
        bibliography: null,
        diagnostics: [],
      }),
    })
  );

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  const snapshot = await host.renderDocument("doc-mismatch", "[@smith2024]", projectRoot, null);

  assert.equal(snapshot.status, "engine-error");
  assert.ok(snapshot.reason.includes("does not match request"));

  host.dispose();
});

test("getCitation: retrieves rendered citation by clusterId", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  const snapshot = await host.renderDocument("doc-lookup", "[@smith2024]", projectRoot, null);
  assert.equal(snapshot.status, "ready");

  const clusterId = snapshot.parsedDocument.occurrences[0].clusterId;
  const cit = host.getCitation("doc-lookup", clusterId);
  assert.ok(cit);
  assert.equal(cit.plainText, "(Smith, 2024)");

  assert.equal(host.getCitation("doc-lookup", "non-existent-id"), null);

  host.dispose();
});

test("invalidateProvider: clears cached sessions when provider changes", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  await host.renderDocument("doc-inv", "[@smith2024]", projectRoot, null);
  assert.ok(host.getLatestSnapshot("doc-inv"));

  // Invalidate provider directly
  host.invalidateProvider();
  assert.equal(host.getLatestSnapshot("doc-inv"), null);

  host.dispose();
});

test("invalidateResource: invalidates only sessions using modified resource", async () => {
  const { app, settings, projectRoot, bibFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  await host.renderDocument("doc-res", "[@smith2024]", projectRoot, null);
  assert.ok(host.getLatestSnapshot("doc-res"));

  // Invalidate unrelated file -> session remains intact
  host.invalidateResource("Unrelated/file.bib");
  assert.ok(host.getLatestSnapshot("doc-res"));

  // Invalidate actual bibliography file -> session is cleared
  host.invalidateResource(bibFile.path);
  assert.equal(host.getLatestSnapshot("doc-res"), null);

  host.dispose();
});

test("disposeDocument: releases session and calls provider.disposeDocument", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  let disposedDocId = null;
  registry.register(
    createMockProvider({
      disposeDocument: (id) => {
        disposedDocId = id;
      },
    })
  );

  const host = new CslCitationHost({ app, settings, citationRegistry: registry });
  await host.renderDocument("doc-dispose", "[@smith2024]", projectRoot, null);
  assert.ok(host.getLatestSnapshot("doc-dispose"));

  host.disposeDocument("doc-dispose");
  assert.equal(host.getLatestSnapshot("doc-dispose"), null);
  assert.equal(disposedDocId, "doc-dispose");

  host.dispose();
});

test("invalidateResource disposes provider session before reuse and restarts revisions cleanly", async () => {
  const { app, settings, projectRoot, bibFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  const disposedDocs = [];
  const requestedRevisions = [];

  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        requestedRevisions.push(req.revision);
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: req.clusters[0]?.id ?? "c1",
              plainText: `Rev ${req.revision}`,
              content: [{ type: "text", text: `Rev ${req.revision}` }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
      disposeDocument: (id) => {
        disposedDocs.push(id);
      },
    })
  );

  const host = new CslCitationHost({ app, getSettings: () => settings, citationRegistry: registry });

  // Render doc rev 1
  await host.renderDocument("doc-a", "[@smith2024]", projectRoot, null);
  assert.deepEqual(requestedRevisions, [1]);

  // Render doc rev 2
  await host.renderDocument("doc-a", "[@smith2024, p. 2]", projectRoot, null);
  assert.deepEqual(requestedRevisions, [1, 2]);

  // Invalidate resource
  host.invalidateResource(bibFile.path);
  assert.deepEqual(disposedDocs, ["doc-a"], "Provider disposeDocument must be called before reuse");

  // Render same documentId again -> fresh session starts at revision 1, no revision conflict
  const freshSnap = await host.renderDocument("doc-a", "[@smith2024, p. 3]", projectRoot, null);
  assert.equal(freshSnap.status, "ready");
  assert.equal(freshSnap.revision, 1);
  assert.deepEqual(requestedRevisions, [1, 2, 1], "New session starts cleanly from revision 1");

  host.dispose();
});

test("provider replacement disposes session on old provider and new provider starts fresh", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  const disposedA = [];
  const providerA = createMockProvider({
    id: "feuillets-csl",
    name: "Provider A",
    disposeDocument: (id) => {
      disposedA.push(id);
    },
  });

  registry.register(providerA);

  const host = new CslCitationHost({ app, getSettings: () => settings, citationRegistry: registry });
  await host.renderDocument("doc-b", "[@smith2024]", projectRoot, null);

  // Replace provider A with provider B in registry (triggers registry.onChange -> invalidateProvider)
  const disposedB = [];
  const providerBRevisions = [];
  const providerB = createMockProvider({
    id: "feuillets-csl",
    name: "Provider B",
    renderDocument: async (req) => {
      providerBRevisions.push(req.revision);
      return {
        documentId: req.documentId,
        revision: req.revision,
        citations: [
          {
            clusterId: req.clusters[0]?.id ?? "c1",
            plainText: "From B",
            content: [{ type: "text", text: "From B" }],
          },
        ],
        bibliography: null,
        diagnostics: [],
      };
    },
    disposeDocument: (id) => {
      disposedB.push(id);
    },
  });

  registry.register(providerB);

  // Provider A must have had its session disposed
  assert.deepEqual(disposedA, ["doc-b"], "Provider A session must be disposed");

  // Rendering doc-b now sends fresh session to provider B starting at revision 1
  const bSnap = await host.renderDocument("doc-b", "[@smith2024]", projectRoot, null);
  assert.equal(bSnap.status, "ready");
  assert.equal(bSnap.revision, 1);
  assert.deepEqual(providerBRevisions, [1]);

  host.dispose();
  assert.deepEqual(disposedB, ["doc-b"], "Provider B session must be disposed on host.dispose");
});

test("host.dispose() disposes every tracked document exactly once", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  const disposed = [];
  registry.register(
    createMockProvider({
      disposeDocument: (id) => {
        disposed.push(id);
      },
    })
  );

  const host = new CslCitationHost({ app, getSettings: () => settings, citationRegistry: registry });
  await host.renderDocument("doc-c1", "[@smith2024]", projectRoot, null);
  await host.renderDocument("doc-c2", "[@smith2024]", projectRoot, null);

  host.dispose();
  assert.deepEqual(disposed.sort(), ["doc-c1", "doc-c2"]);

  // Calling dispose again is a no-op
  host.dispose();
  assert.equal(disposed.length, 2);
});

test("disposing unknown documentId does not call provider", async () => {
  const { app, settings, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();

  let providerDisposed = false;
  registry.register(
    createMockProvider({
      disposeDocument: () => {
        providerDisposed = true;
      },
    })
  );

  const host = new CslCitationHost({ app, getSettings: () => settings, citationRegistry: registry });
  await host.renderDocument("doc-real", "[@smith2024]", projectRoot, null);

  // Dispose an unknown documentId
  host.disposeDocument("doc-unknown-999");
  assert.equal(providerDisposed, false, "Disposing unknown documentId must not call provider");

  host.dispose();
});

test("onInvalidation: subscribers receive targeted or global invalidation events", async () => {
  const { app, settings, projectRoot, bibFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());

  const host = new CslCitationHost({ app, getSettings: () => settings, citationRegistry: registry });
  await host.renderDocument("doc-inv-1", "[@smith2024]", projectRoot, null);

  const events = [];
  const unsubscribe = host.onInvalidation((ev) => {
    events.push(ev);
  });

  // Targeted resource invalidation
  host.invalidateResource(bibFile.path);
  assert.equal(events.length, 1);
  assert.deepEqual(Array.from(events[0].documentIds || []), ["doc-inv-1"]);

  // Global invalidation
  host.invalidateAllResources();
  assert.equal(events.length, 2);
  assert.equal(events[1].documentIds, null);

  // Unsubscribe
  unsubscribe();
  host.invalidateAllResources();
  assert.equal(events.length, 2, "Unsubscribed listener should not receive more events");

  host.dispose();
});

test("getSettings: host uses fresh settings per render", async () => {
  const { app, projectRoot } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  registry.register(createMockProvider());

  let currentSettings = {
    projectFolder: projectRoot.path,
    projectMeta: {
      [projectRoot.path]: {
        researchFolderLinks: { [projectRoot.path]: "PROJECT/Research" },
        citekeyBibliographyPath: "refs.bib",
        citekeyCslPath: "style.csl",
      },
    },
  };

  const host = new CslCitationHost({
    app,
    getSettings: () => currentSettings,
    citationRegistry: registry,
  });

  const snap1 = await host.renderDocument("doc-s", "[@smith2024]", projectRoot, null);
  assert.equal(snap1.status, "ready");

  // Mutate or replace settings to point to missing CSL
  currentSettings = {
    projectFolder: projectRoot.path,
    projectMeta: {
      [projectRoot.path]: {
        researchFolderLinks: { [projectRoot.path]: "PROJECT/Research" },
        citekeyBibliographyPath: "refs.bib",
        citekeyCslPath: "nonexistent.csl",
      },
    },
  };

  const snap2 = await host.renderDocument("doc-s", "[@smith2024, p. 10]", projectRoot, null);
  assert.equal(snap2.status, "resources-unavailable");

  host.dispose();
});

test("renderPreparedDocument: single bibliography creates request with 1 bibliography", async () => {
  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  let capturedRequest = null;
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        capturedRequest = req;
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: req.clusters[0]?.id ?? "citation:0:10",
              plainText: "(Smith, 2024)",
              content: [{ type: "text", text: "(Smith, 2024)" }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const preparedDoc = {
    occurrences: [
      {
        clusterId: "citation:0:11",
        from: 0,
        to: 11,
        raw: "[@smith2024]",
        cluster: { id: "citation:0:11", items: [{ id: "smith2024" }] },
        segmentPath: "segment.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 11,
      },
    ],
    clusters: [{ id: "citation:0:11", items: [{ id: "smith2024" }] }],
    segmentOccurrences: [],
  };

  const snap = await host.renderPreparedDocument(
    "prep-doc-1",
    preparedDoc,
    cslFile,
    [bibFile]
  );

  assert.equal(snap.status, "ready");
  assert.ok(capturedRequest);
  assert.equal(capturedRequest.bibliographies.length, 1);
  assert.equal(capturedRequest.bibliographies[0].id, "PROJECT/Research/refs.bib");
  assert.equal(capturedRequest.bibliographies[0].format, "bibtex");
  assert.equal(capturedRequest.bibliographies[0].version, "12345:500");

  host.dispose();
});

test("renderPreparedDocument: two bibliographies preserve strict input order", async () => {
  const bibFile2 = new TFile("PROJECT/Research/extra.bib");
  bibFile2.extension = "bib";
  bibFile2.stat = { mtime: 54321, size: 250 };
  bibFile2.content = "@article{doe2023, author={Doe}, year={2023}}";

  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup([bibFile2]);

  const registry = new CitationEngineRegistry();
  let capturedRequest = null;
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        capturedRequest = req;
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: req.clusters[0]?.id ?? "citation:0:10",
              plainText: "(Smith, 2024)",
              content: [{ type: "text", text: "(Smith, 2024)" }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const preparedDoc = {
    occurrences: [
      {
        clusterId: "citation:0:11",
        from: 0,
        to: 11,
        raw: "[@smith2024]",
        cluster: { id: "citation:0:11", items: [{ id: "smith2024" }] },
        segmentPath: "segment.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 11,
      },
    ],
    clusters: [{ id: "citation:0:11", items: [{ id: "smith2024" }] }],
    segmentOccurrences: [],
  };

  const snap = await host.renderPreparedDocument(
    "prep-doc-2",
    preparedDoc,
    cslFile,
    [bibFile, bibFile2]
  );

  assert.equal(snap.status, "ready");
  assert.equal(capturedRequest.bibliographies.length, 2);
  assert.equal(capturedRequest.bibliographies[0].id, "PROJECT/Research/refs.bib");
  assert.equal(capturedRequest.bibliographies[1].id, "PROJECT/Research/extra.bib");
  assert.equal(capturedRequest.bibliographies[1].version, "54321:250");

  host.dispose();
});

test("renderPreparedDocument: unique style passes correct id, version, and xml", async () => {
  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  let capturedRequest = null;
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        capturedRequest = req;
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: req.clusters[0]?.id ?? "citation:0:10",
              plainText: "(Smith, 2024)",
              content: [{ type: "text", text: "(Smith, 2024)" }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const preparedDoc = {
    occurrences: [
      {
        clusterId: "citation:0:11",
        from: 0,
        to: 11,
        raw: "[@smith2024]",
        cluster: { id: "citation:0:11", items: [{ id: "smith2024" }] },
        segmentPath: "segment.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 11,
      },
    ],
    clusters: [{ id: "citation:0:11", items: [{ id: "smith2024" }] }],
    segmentOccurrences: [],
  };

  await host.renderPreparedDocument("prep-doc-3", preparedDoc, cslFile, [bibFile]);

  assert.ok(capturedRequest);
  assert.equal(capturedRequest.style.id, "PROJECT/Research/style.csl");
  assert.equal(capturedRequest.style.version, "67890:300");
  assert.equal(capturedRequest.style.xml, "<style><info><title>APA</title></info></style>");

  host.dispose();
});

test("renderPreparedDocument: prepared clusters passed without Markdown parsing and returned on snapshot", async () => {
  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  let capturedRequest = null;
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        capturedRequest = req;
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: "citation:custom:42:99",
              plainText: "[42]",
              content: [{ type: "text", text: "[42]" }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const customDoc = {
    occurrences: [
      {
        clusterId: "citation:custom:42:99",
        from: 42,
        to: 99,
        raw: "[@special]",
        cluster: { id: "citation:custom:42:99", items: [{ id: "special" }] },
        segmentPath: "part1.md",
        segmentIndex: 0,
        localFrom: 42,
        localTo: 99,
      },
    ],
    clusters: [{ id: "citation:custom:42:99", items: [{ id: "special" }] }],
    segmentOccurrences: [],
  };

  const snap = await host.renderPreparedDocument("prep-doc-4", customDoc, cslFile, [bibFile]);

  assert.equal(snap.status, "ready");
  assert.equal(capturedRequest.clusters[0].id, "citation:custom:42:99");
  assert.equal(snap.parsedDocument, customDoc);

  host.dispose();
});

test("renderPreparedDocument: invalidation of any bibliography or style drops session", async () => {
  const bibFile2 = new TFile("PROJECT/Research/second.bib");
  bibFile2.extension = "bib";
  bibFile2.stat = { mtime: 333, size: 200 };
  bibFile2.content = "@article{doe2023, author={Doe}, year={2023}}";

  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup([bibFile2]);

  const registry = new CitationEngineRegistry();
  let renderCount = 0;
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        renderCount++;
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: req.clusters[0]?.id ?? "citation:0:10",
              plainText: "(Smith, 2024)",
              content: [{ type: "text", text: "(Smith, 2024)" }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const preparedDoc = {
    occurrences: [
      {
        clusterId: "citation:0:10",
        from: 0,
        to: 10,
        raw: "[@smith2024]",
        cluster: { id: "citation:0:10", items: [{ id: "smith2024" }] },
        segmentPath: "segment.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 10,
      },
    ],
    clusters: [{ id: "citation:0:10", items: [{ id: "smith2024" }] }],
    segmentOccurrences: [],
  };

  // Render 1
  await host.renderPreparedDocument("multi-res-doc", preparedDoc, cslFile, [bibFile, bibFile2]);
  assert.equal(renderCount, 1);

  // Cache hit
  await host.renderPreparedDocument("multi-res-doc", preparedDoc, cslFile, [bibFile, bibFile2]);
  assert.equal(renderCount, 1, "Cache hit should not trigger new provider call");

  // Invalidate A.bib (F)
  host.invalidateResource(bibFile.path);
  assert.equal(host.getLatestSnapshot("multi-res-doc"), null, "Session should be dropped after bib1 invalidation");

  // Re-render
  await host.renderPreparedDocument("multi-res-doc", preparedDoc, cslFile, [bibFile, bibFile2]);
  assert.equal(renderCount, 2);

  // Invalidate B.bib (G)
  host.invalidateResource(bibFile2.path);
  assert.equal(host.getLatestSnapshot("multi-res-doc"), null, "Session should be dropped after bib2 invalidation");

  // Re-render
  await host.renderPreparedDocument("multi-res-doc", preparedDoc, cslFile, [bibFile, bibFile2]);
  assert.equal(renderCount, 3);

  // Invalidate style.csl (H)
  host.invalidateResource(cslFile.path);
  assert.equal(host.getLatestSnapshot("multi-res-doc"), null, "Session should be dropped after style invalidation");

  host.dispose();
});

test("renderPreparedDocument: stale async result does not overwrite newer snapshot", async () => {
  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup();
  const startedRev1 = deferred();

  let slowResolve = null;
  const slowPromise = new Promise((resolve) => {
    slowResolve = resolve;
  });

  const registry = new CitationEngineRegistry();
  registry.register(
    createMockProvider({
      renderDocument: async (req) => {
        if (req.revision === 1) {
          startedRev1.resolve();
          await slowPromise;
        }
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [
            {
              clusterId: req.clusters[0]?.id ?? "citation:0:10",
              plainText: `Rev ${req.revision}`,
              content: [{ type: "text", text: `Rev ${req.revision}` }],
            },
          ],
          bibliography: null,
          diagnostics: [],
        };
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const doc1 = {
    occurrences: [
      {
        clusterId: "c1",
        from: 0,
        to: 5,
        raw: "[@a]",
        cluster: { id: "c1", items: [{ id: "a" }] },
        segmentPath: "s.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 5,
      },
    ],
    clusters: [{ id: "c1", items: [{ id: "a" }] }],
    segmentOccurrences: [],
  };

  const doc2 = {
    occurrences: [
      {
        clusterId: "c2",
        from: 0,
        to: 5,
        raw: "[@b]",
        cluster: { id: "c2", items: [{ id: "b" }] },
        segmentPath: "s.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 5,
      },
    ],
    clusters: [{ id: "c2", items: [{ id: "b" }] }],
    segmentOccurrences: [],
  };

  // Launch rev 1 (slow)
  const p1 = host.renderPreparedDocument("race-doc", doc1, cslFile, [bibFile]);
  await startedRev1.promise;

  // Launch rev 2 (fast)
  const p2 = host.renderPreparedDocument("race-doc", doc2, cslFile, [bibFile]);
  const snap2 = await p2;
  assert.equal(snap2.status, "ready");
  assert.equal(snap2.revision, 2);

  // Now resolve rev 1
  slowResolve();
  const snap1 = await p1;

  // Stale rev 1 should NOT overwrite rev 2
  assert.equal(snap1.revision, 2, "Stale rev 1 should return rev 2 snapshot");
  const latest = host.getLatestSnapshot("race-doc");
  assert.equal(latest.revision, 2);

  host.dispose();
});

test("renderPreparedDocument: disposeDocument calls provider.disposeDocument once", async () => {
  const { app, projectRoot, bibFile, cslFile } = createMockProjectSetup();
  let disposedId = null;

  const registry = new CitationEngineRegistry();
  registry.register(
    createMockProvider({
      disposeDocument: (id) => {
        disposedId = id;
      },
    })
  );

  const host = new CslCitationHost({
    app,
    settings: { projectFolder: projectRoot.path },
    citationRegistry: registry,
  });

  const preparedDoc = {
    occurrences: [
      {
        clusterId: "c1",
        from: 0,
        to: 5,
        raw: "[@a]",
        cluster: { id: "c1", items: [{ id: "a" }] },
        segmentPath: "s.md",
        segmentIndex: 0,
        localFrom: 0,
        localTo: 5,
      },
    ],
    clusters: [{ id: "c1", items: [{ id: "a" }] }],
    segmentOccurrences: [],
  };

  await host.renderPreparedDocument("doc-to-dispose", preparedDoc, cslFile, [bibFile]);
  assert.equal(disposedId, null);

  host.disposeDocument("doc-to-dispose");
  assert.equal(disposedId, "doc-to-dispose");

  // Subsequent dispose of already disposed document does nothing
  disposedId = null;
  host.disposeDocument("doc-to-dispose");
  assert.equal(disposedId, null);

  host.dispose();
});

test("renderDocument sends logical note order and first-call indices in one bibliography request", async (t) => {
  const setup = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  const requests = [];
  registry.register(createMockProvider({ renderDocument: async (request) => {
    requests.push(request);
    return { documentId: request.documentId, revision: request.revision,
      citations: request.clusters.map((cluster) => ({ clusterId: cluster.id, plainText: cluster.items[0].id, content: [{ type: "text", text: cluster.items[0].id }] })),
      bibliography: { entries: [], layout: { hangingIndent: false, entrySpacing: 0, lineSpacing: 1 } }, diagnostics: [] };
  } }));
  const host = new CslCitationHost({ ...setup, citationRegistry: registry });
  t.after(() => host.dispose());
  const source = "[@a] text[^b] [@c] text[^a] ^[Comment] ^[See [@d]]\n\n[^a]: [@a]\n[^b]: [@b]\n[^unused]: [@unused]";
  const result = await host.renderDocument("notes", source, setup.projectRoot, null, { includeBibliography: true });
  assert.equal(result.status, "ready");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].includeBibliography, true);
  assert.deepEqual(requests[0].clusters.map((cluster) => [cluster.items[0].id, cluster.noteIndex]), [
    ["a", undefined], ["b", 1], ["c", undefined], ["a", 2], ["d", 4],
  ]);
});

for (const method of ["renderDocument", "renderPreparedDocument"]) {
  for (const failure of ["provider throw", "resource read", "invalid result", "error diagnostic"]) {
    test(`${method}: failed ${failure} input retries without reusing an older ready snapshot`, async (t) => {
      const setup = createMockProjectSetup();
      const registry = new CitationEngineRegistry();
      const requests = [];
      let failNext = false;
      let readCount = 0;
      const read = setup.app.vault.read.bind(setup.app.vault);
      setup.app.vault.read = async (file) => {
        readCount++;
        if (failNext && failure === "resource read") {
          failNext = false;
          throw new Error("Resource temporarily unavailable");
        }
        return read(file);
      };
      registry.register(createMockProvider({ renderDocument: async (request) => {
        requests.push(request);
        if (failNext) {
          failNext = false;
          if (failure === "provider throw") throw new Error("Provider temporarily unavailable");
          if (failure === "invalid result") return { citations: [] };
          return resultForRequest(request, [{ severity: "error", code: "UNKNOWN_CITEKEY", message: "Unknown citekey" }]);
        }
        return resultForRequest(request);
      } }));
      const host = new CslCitationHost({ ...setup, citationRegistry: registry });
      t.after(() => host.dispose());
      const render = (source) => method === "renderDocument"
        ? host.renderDocument("cache", source, setup.projectRoot, null)
        : host.renderPreparedDocument("cache", parsePandocCitationDocument(source), setup.cslFile, [setup.bibFile]);

      const readyA = await render("[@alpha]");
      assert.equal(readyA.status, "ready");
      assert.equal(await render("[@alpha]"), readyA, "Successful input is a cache hit");
      assert.equal(requests.length, 1);
      failNext = true;
      const failedB = await render("[@beta]");
      assert.equal(failedB.status, failure === "resource read" ? "resources-unavailable" : "engine-error");
      assert.equal(host.getLatestSnapshot("cache"), readyA, "Failure does not replace the accepted snapshot");
      const readsBeforeRetry = readCount;
      const callsBeforeRetry = requests.length;
      const readyB = await render("[@beta]");
      assert.equal(readyB.status, "ready");
      assert.notEqual(readyB, readyA);
      assert.equal(readyB.result.citations[0].plainText, "beta");
      assert.equal(readyB.revision, 3);
      assert.equal(requests.length, callsBeforeRetry + 1, "Failed input retries the provider");
      assert.ok(readCount > readsBeforeRetry, "Failed input rereads resources");
      assert.equal(await render("[@beta]"), readyB, "Accepted retry becomes cacheable");
      assert.equal(requests.length, callsBeforeRetry + 1);
    });
  }
}

for (const invalidate of ["disposeDocument", "invalidateResource", "invalidateAllResources", "provider replacement"]) {
  test(`Host rejects an in-flight session after ${invalidate}, even when its replacement has revision 1`, async (t) => {
    const setup = createMockProjectSetup();
    const registry = new CitationEngineRegistry();
    const started = deferred();
    const completion = deferred();
    const disposed = [];
    const requests = [];
    const provider = createMockProvider({
      renderDocument: async (request) => {
        requests.push(request);
        if (requests.length === 1) {
          started.resolve();
          await completion.promise;
        }
        return resultForRequest(request);
      },
      disposeDocument: (id) => disposed.push(id),
    });
    registry.register(provider);
    const host = new CslCitationHost({ ...setup, citationRegistry: registry });
    t.after(() => host.dispose());
    const obsolete = host.renderDocument("session", "[@old]", setup.projectRoot, null);
    await started.promise;
    if (invalidate === "provider replacement") registry.register(createMockProvider({ renderDocument: async (request) => {
      requests.push(request);
      return resultForRequest(request);
    } }));
    else if (invalidate === "invalidateResource") host.invalidateResource(setup.bibFile.path);
    else if (invalidate === "invalidateAllResources") host.invalidateAllResources();
    else host.disposeDocument("session");
    assert.deepEqual(disposed, ["session"]);
    assert.equal(host.getLatestSnapshot("session"), null);
    const fresh = await host.renderDocument("session", "[@fresh]", setup.projectRoot, null);
    assert.equal(fresh.status, "ready");
    assert.equal(fresh.revision, 1);
    completion.resolve();
    assert.notEqual((await obsolete).status, "ready", "An obsolete session cannot return an accepted ready snapshot");
    assert.equal(host.getLatestSnapshot("session"), fresh);
    assert.deepEqual(requests.map((request) => request.revision), [1, 1]);
  });
}

for (const delayedFile of ["cslFile", "bibFile"]) {
  test(`Host invalidation during ${delayedFile} reading never creates a late provider session`, async (t) => {
    const setup = createMockProjectSetup();
    const started = deferred();
    const completion = deferred();
    const read = setup.app.vault.read.bind(setup.app.vault);
    let delayNext = true;
    setup.app.vault.cachedRead = async (file) => {
      if (delayNext && file === setup[delayedFile]) {
        delayNext = false;
        started.resolve();
        await completion.promise;
      }
      return read(file);
    };
    const registry = new CitationEngineRegistry();
    const requests = [];
    registry.register(createMockProvider({ renderDocument: async (request) => {
      requests.push(request);
      return resultForRequest(request);
    } }));
    const host = new CslCitationHost({ ...setup, citationRegistry: registry });
    t.after(() => host.dispose());
    const obsolete = host.renderDocument("reading", "[@old]", setup.projectRoot, null);
    await started.promise;
    host.disposeDocument("reading");
    completion.resolve();
    assert.notEqual((await obsolete).status, "ready");
    assert.equal(requests.length, 0);
    assert.equal(host.getLatestSnapshot("reading"), null);
    const fresh = await host.renderDocument("reading", "[@fresh]", setup.projectRoot, null);
    assert.equal(fresh.status, "ready");
    assert.equal(fresh.revision, 1);
  });
}

test("Host preserves provider error diagnostics without accepting a ready snapshot", async (t) => {
  const setup = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  const diagnostics = [
    { severity: "warning", code: "WARNING", message: "Additional context" },
    { severity: "error", code: "UNKNOWN_CITEKEY", message: "Unknown citekey", citekey: "unknown" },
  ];
  registry.register(createMockProvider({ renderDocument: async (request) => resultForRequest(request, diagnostics) }));
  const host = new CslCitationHost({ ...setup, citationRegistry: registry });
  t.after(() => host.dispose());
  const result = await host.renderDocument("diagnostics", "[@unknown]", setup.projectRoot, null);
  assert.equal(result.status, "engine-error");
  assert.deepEqual(result.diagnostics, diagnostics);
  assert.equal(host.getLatestSnapshot("diagnostics"), null);
  assert.equal(host.getCitation("diagnostics", "citation:0:10"), null);
});

test("Host disposal is terminal and idempotent while a provider operation is pending", async () => {
  const setup = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  const started = deferred();
  const completion = deferred();
  const disposed = [];
  let calls = 0;
  const provider = createMockProvider({
    renderDocument: async (request) => {
      calls++;
      started.resolve();
      await completion.promise;
      return resultForRequest(request);
    },
    disposeDocument: (id) => disposed.push(id),
  });
  registry.register(provider);
  const host = new CslCitationHost({ ...setup, citationRegistry: registry });
  const obsolete = host.renderDocument("disposed", "[@old]", setup.projectRoot, null);
  await started.promise;
  host.dispose();
  host.dispose();
  completion.resolve();
  assert.notEqual((await obsolete).status, "ready");
  assert.equal(host.getLatestSnapshot("disposed"), null);
  assert.equal(host.getProvider(), null);
  const events = [];
  host.onInvalidation((event) => events.push(event));
  registry.register(provider);
  host.invalidateProvider();
  host.invalidateAllResources();
  host.invalidateResource(setup.bibFile.path);
  assert.deepEqual(events, [], "Disposal leaves no active invalidation listeners");
  const result = await host.renderDocument("disposed", "[@new]", setup.projectRoot, null);
  const prepared = await host.renderPreparedDocument("disposed", parsePandocCitationDocument("[@new]"), setup.cslFile, [setup.bibFile]);
  assert.notEqual(result.status, "ready");
  assert.notEqual(prepared.status, "ready");
  assert.equal(calls, 1, "Neither render entry point can revive provider state");
  assert.equal(host.getLatestSnapshot("disposed"), null);
  host.dispose();
  assert.deepEqual(disposed, ["disposed"]);
});

for (const method of ["renderDocument", "renderPreparedDocument"]) {
  test(`${method}: a later cache hit supersedes a pending render in the same session`, async (t) => {
    const setup = createMockProjectSetup();
    const registry = new CitationEngineRegistry();
    const startedB = deferred();
    const completionB = deferred();
    const requests = [];
    const disposed = [];
    registry.register(createMockProvider({
      renderDocument: async (request) => {
        requests.push(request);
        if (request.clusters[0].items[0].id === "beta") {
          startedB.resolve();
          await completionB.promise;
        }
        return resultForRequest(request);
      },
      disposeDocument: (id) => disposed.push(id),
    }));
    const host = new CslCitationHost({ ...setup, citationRegistry: registry });
    t.after(() => host.dispose());
    const render = (source) => method === "renderDocument"
      ? host.renderDocument("cache-order", source, setup.projectRoot, null)
      : host.renderPreparedDocument("cache-order", parsePandocCitationDocument(source), setup.cslFile, [setup.bibFile]);

    const readyA = await render("[@alpha]");
    assert.equal(readyA.status, "ready");
    const clusterId = readyA.result.citations[0].clusterId;
    const pendingB = render("[@beta]");
    await startedB.promise;
    const cachedA = await render("[@alpha]");
    assert.equal(cachedA, readyA, "A is returned from the accepted ready cache");
    assert.deepEqual(requests.map((request) => [request.clusters[0].items[0].id, request.revision]), [["alpha", 1], ["beta", 2]]);
    assert.deepEqual(disposed, [], "Both operations use the same live provider session");

    completionB.resolve();
    assert.equal(await pendingB, readyA, "Obsolete B returns the current snapshot rather than accepting itself");
    assert.equal(host.getLatestSnapshot("cache-order"), readyA);
    assert.equal(host.getCitation("cache-order", clusterId), readyA.result.citations[0]);
    assert.equal(host.getCitation("cache-order", clusterId).plainText, "alpha");
    assert.equal(requests.length, 2, "Cached A never adds a provider request");
    assert.deepEqual(disposed, [], "No invalidation or disposal hides the ordering race");

    const readyC = await render("[@gamma]");
    assert.equal(readyC.status, "ready");
    assert.equal(readyC.revision, 3, "The cache hit consumes no provider revision");
    assert.deepEqual(requests.map((request) => request.revision), [1, 2, 3]);
  });
}

for (const failure of ["provider throw", "invalid provider result"]) {
  test(`Host returns current cached A when superseded B ends with ${failure}`, async (t) => {
    const setup = createMockProjectSetup();
    const registry = new CitationEngineRegistry();
    const startedB = deferred();
    const completionB = deferred();
    const requests = [];
    const disposed = [];
    registry.register(createMockProvider({
      renderDocument: async (request) => {
        requests.push(request);
        if (request.clusters[0].items[0].id === "beta") {
          startedB.resolve();
          await completionB.promise;
          if (failure === "provider throw") throw new Error("Obsolete provider failure");
          return { citations: [] };
        }
        return resultForRequest(request);
      },
      disposeDocument: (id) => disposed.push(id),
    }));
    const host = new CslCitationHost({ ...setup, citationRegistry: registry });
    t.after(() => host.dispose());
    const render = (source) => host.renderDocument("stale-failure", source, setup.projectRoot, null);
    const readyA = await render("[@alpha]");
    assert.equal(readyA.status, "ready");
    const pendingB = render("[@beta]");
    await startedB.promise;
    assert.equal(await render("[@alpha]"), readyA);
    assert.equal(requests.length, 2);
    completionB.resolve();
    const staleResult = await pendingB;
    assert.notEqual(staleResult.status, "engine-error");
    assert.equal(staleResult, readyA);
    assert.equal(host.getLatestSnapshot("stale-failure"), readyA);
    assert.equal(requests.length, 2);
    assert.deepEqual(disposed, [], "The cache hit supersedes B within the same live session");
  });
}

test("Host returns current cached A when superseded B fails during resource reading", async (t) => {
  const setup = createMockProjectSetup();
  const registry = new CitationEngineRegistry();
  const startedRead = deferred();
  const completionRead = deferred();
  const requests = [];
  const disposed = [];
  registry.register(createMockProvider({
    renderDocument: async (request) => {
      requests.push(request);
      return resultForRequest(request);
    },
    disposeDocument: (id) => disposed.push(id),
  }));
  const host = new CslCitationHost({ ...setup, citationRegistry: registry });
  t.after(() => host.dispose());
  const render = (source) => host.renderDocument("stale-read", source, setup.projectRoot, null);
  const readyA = await render("[@alpha]");
  assert.equal(readyA.status, "ready");
  setup.app.vault.read = async () => {
    startedRead.resolve();
    await completionRead.promise;
    throw new Error("Obsolete resource failure");
  };
  const pendingB = render("[@beta]");
  await startedRead.promise;
  assert.equal(await render("[@alpha]"), readyA);
  completionRead.resolve();
  assert.equal(await pendingB, readyA);
  assert.equal(host.getLatestSnapshot("stale-read"), readyA);
  assert.equal(requests.length, 1, "Neither cached A nor obsolete B adds a provider request");
  assert.deepEqual(disposed, []);
});
