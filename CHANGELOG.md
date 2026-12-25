# Changelog

Toutes les évolutions notables du plugin sont consignées ici.

## 4.6.2

### Français

- **Persistance concurrente des réglages**. Prise en charge d’`onExternalSettingsChange()`, sérialisation des lectures et écritures de `data.json`, réconciliation des modifications indépendantes par unités sémantiques cohérentes, protection contre les fichiers absents ou illisibles, et préservation durable d’un instantané en cas de conflit structurel sans écrasement silencieux.
- **Renumérotation des chapitres fiabilisée**. Prévalidation des collisions (y compris sur les systèmes de fichiers insensibles à la casse), préservation de la casse et des espacements choisis, exclusion cohérente des pages liminaires (`Front`), maintien synchronisé des références internes et récupération explicite en cas d’échec ; l’option est désactivée par défaut pour les nouvelles installations tout en préservant les préférences existantes.
- **Sauvegardes automatiques ZIP fiabilisées**. Déclenchement uniquement lorsque le contenu ou les métadonnées structurelles ont réellement changé, noms d’archives uniques, validation complète avant rotation et protection de la rétention même en mode dégradé.
- **Restauration complète d’une sauvegarde ZIP**. Nouvelle opération de restauration d’une archive ZIP dans un nouveau dossier sans écraser l’original, avec contrôle d’intégrité CRC32, remappage des références internes, préservation de l’ordre, des carnets, des ressources et de la composition, et avertissement explicite pour les archives historiques sans manifeste.
- **Cohérence typographique par locale**. Valeurs par défaut des guillemets français, de la typographie française à l’export (y compris pour les documents éditoriaux) et de la langue d’export adaptées à la locale sans écraser les préférences explicites ; unification de la saisie des guillemets et tirets entre **Feuillet** et **Continu** via l’extension CodeMirror commune, sans altération au collage ni dans les zones protégées.
- **Routage des commandes du panneau latéral**. La commande **Ouvrir le panneau Statistiques** (`feuillets:open-progression`) ouvre désormais l’onglet **Statistiques** (`stats`), respecte le masquage des onglets, gère l’ancien identifiant `analyse` et hydrate les vues différées ; les identifiants et raccourcis existants sont préservés.

### English

- **Concurrent settings persistence safeguards**. Implemented `onExternalSettingsChange()`, serialized `data.json` reads and writes, reconciled non-overlapping edits across coherent semantic units, guarded against missing or unreadable files, and persisted durable conflict snapshots instead of silently overwriting external changes.
- **Hardened chapter renumbering**. Prevalidates collisions (including on case-insensitive filesystems), preserves user casing and spacing, consistently excludes front matter (`Front`), coordinates reference maintenance, and reports rollback issues explicitly; disabled by default on fresh installs while preserving existing user preferences.
- **Reliable automatic ZIP backups**. Creates automatic archives only when content or structural metadata actually changed, ensures unique archive filenames, validates new archives before rotation, and protects historical archives even under degraded state persistence.
- **Complete ZIP backup restoration**. Adds non-destructive restoration of a backup ZIP into a new folder with CRC32 integrity verification, internal reference remapping, preserved order, notebooks, assets, and composition, plus explicit warnings for legacy archives without a manifest.
- **Locale-aware typography consistency**. Adapts default French guillemets, export French typography (including editorial documents), and export language to the active locale while strictly preserving explicit preferences; unifies live guillemets and dashes across **Sheet** and **Continuous** through the shared CodeMirror extension without altering pasted text or protected ranges.
- **Sidebar command routing**. **Open the stats panel** (`feuillets:open-progression`) now opens the **Stats** tab (`stats`), honors hidden tab settings, retains compatibility with the legacy `analyse` identifier, and hydrates deferred leaves while preserving all historical command IDs and hotkeys.

## 4.6.1

### Français

- **Nombre de mots cumulé des dossiers dans le Plan**. La colonne **Mots** affiche désormais pour chaque dossier le total récursif des feuillets descendants (dossiers imbriqués, vides ou repliés, filtres actifs compris), en excluant les notes de dossier et sans lecture supplémentaire des fichiers Markdown.
- **Métadonnées des dossiers dans le Plan**. Les lignes de dossiers affichent et permettent d’éditer directement le **synopsis** ou le **résumé** (selon le champ de planification du projet), ainsi que le **statut**, l’**étiquette**, les **tags** et les **propriétés personnalisées**, en réutilisant les éditeurs existants et les écritures YAML coordonnées.
- **Synchronisation avec Cartes et création à la demande**. Les modifications des métadonnées de dossier sont immédiatement visibles dans **Cartes**. Aucune note de dossier n’est créée lors du rendu ou de l’affichage des colonnes : une note absente n’est créée que lors d’un renseignement explicite.

### English

- **Cumulative folder word counts in Outline**. The **Words** column now shows the recursive total of descendant sheets for each folder (including nested, empty, or collapsed folders and active filters), excluding folder notes and without extra Markdown reads.
- **Folder metadata in Outline**. Folder rows display and edit **synopsis** or **summary** (following the project planning field), as well as **status**, **label**, **tags**, and **custom properties**, reusing the existing editors and coordinated YAML writes.
- **Sync with Board and on-demand note creation**. Folder metadata edits are immediately reflected in **Board**. Rendering or toggling columns never creates folder notes: a missing folder note is created only when you explicitly enter a value.

## 4.6.0

### Français

- **Propriétés personnalisées dans le Plan**. Affichez une propriété YAML existante ou créez une colonne depuis **Options de la vue → Propriétés personnalisées**. Modifiez les valeurs dans le Plan, avec des champs pour le texte, les nombres, les listes, les cases à cocher, les dates et les dates avec heure. Les préférences du Plan sont conservées par projet et espace de travail, et incluses dans les sauvegardes de projet.
- **Accès au Plan depuis le Classeur**. Ouvrez le Plan depuis son bouton dédié. Feuillets réutilise un onglet du mode demandé lorsqu’il existe.
- **Écritures YAML coordonnées**. Feuillets applique les modifications au tampon Markdown quand la note est ouverte dans un seul éditeur source et vérifie leur enregistrement. Les ajouts et suppressions de tags utilisent les valeurs courantes. La duplication d’un feuillet reprend la saisie non enregistrée quand un seul éditeur source est ouvert.

### English

- **Custom properties in Outline**. Show an existing YAML property or create a column from **View options → Custom properties**. Edit values in Outline using controls for text, numbers, lists, checkboxes, dates, and dates with times. Outline preferences are saved per project and workspace and included in project backups.
- **Open Outline from the Binder**. Use the dedicated Outline button. Feuillets reuses an existing tab for the requested mode when one is available.
- **Coordinated YAML writes**. Feuillets applies changes to the Markdown buffer when the note has one open source editor and verifies that the changes were saved. Tag additions and removals use the current values. Duplicating a sheet includes unsaved edits when one source editor is open.

## 4.5.0

### Français

Feuillets 4.5.0 enrichit la mise en page sans modifier le texte Markdown grâce aux **directives locales de disposition contextuelle**, simplifie et harmonise l’interface (en particulier le panneau Édition), fiabilise la synchronisation entre l’éditeur Markdown et l’Aperçu paginé, et sécurise l’historique des réécritures ainsi que le Carnet.

- **Disposition contextuelle sans altérer le Markdown (`layout.json`)** : accessibles par clic droit (**Disposition**) depuis l’éditeur Markdown et directement depuis l’Aperçu :
  - largeur, alignement et placement côte à côte d’images locales (`image-layout`, y compris images imbriquées dans les blocs sémantiques) ;
  - maintien avec le bloc suivant (`keep-with-next`) et appariement explicite côte à côte de deux blocs sémantiques (`pair-with-next`) ;
  - zones de réponse collectives sur les blocs `[!questions]` (automatique, aucune, nombre de lignes uniforme ou hauteur uniforme) ;
  - encadrement des blocs sémantiques (`block-frame` et `semanticRoleFrames` : sans encadrement, encadrement simple ou encadrement avec fond), reproduit en Aperçu/PDF, DOCX, ODT et EPUB avec pagination sûre pour les blocs volumineux.
- **Simplification du panneau Édition** : navigation simplifiée, flux de publication unifié entre Aperçu et export, et rétablissement des contrôles réactifs de première page.
- **Stabilisation et harmonisation de l’interface** : formalisation du contrat d’interface, garde-fous automatisés de non-régression UI, et correction de régressions vérifiées de mise en page et d’accessibilité.
- **Synchronisation Markdown / Aperçu** : synchronisation fine des positions du texte et des sélections entre l’éditeur Markdown (y compris en mode Continu) et l’Aperçu paginé, avec surlignage contextuel, ciblage fiable des blocs sémantiques et optimisation des ressources d’images.
- **Fiabilisation de l’historique des réécritures** : protection de l’intégrité des données d’historique et isolement propre des états corrompus sans perte silencieuse.
- **Carnet et autres correctifs** : stabilisation du dimensionnement automatique des notes dans le Carnet (#19), stabilisation de la pagination et de la composition, et nettoyage du typage TypeScript.

### English

Feuillets 4.5.0 introduces **contextual local layout directives** without altering your Markdown source, simplifies and harmonizes the UI (especially the Edition panel), improves Markdown/Preview synchronization, and hardens rewrite history and Notebook sizing.

- **Contextual layout without altering Markdown (`layout.json`)**: accessible via right-click (**Layout**) from both the Markdown editor and Preview:
  - local image width, alignment, and side-by-side placement (`image-layout`, including images nested inside semantic blocks);
  - keep-with-next grouping (`keep-with-next`) and explicit side-by-side pairing of two semantic blocks (`pair-with-next`);
  - collective answer spaces on `[!questions]` blocks (automatic, none, uniform line count, or uniform height);
  - semantic block framing (`block-frame` and `semanticRoleFrames`: none, simple frame, or filled frame), preserved across Preview/PDF, DOCX, ODT, and EPUB with safe pagination for tall blocks.
- **Simplified Edition panel**: streamlined navigation, unified publication workflow across Preview and export, and restored responsive first-page controls.
- **UI stabilization and harmonization**: formalized UI contract, automated UI regression guardrails, and verified layout and accessibility fixes.
- **Markdown / Preview synchronization**: accurate text position and selection synchronization between the Markdown editor (including Continuous mode) and paginated Preview, with contextual highlighting, reliable semantic block targeting, and optimized image resource handling.
- **Hardened rewrite history**: protects rewrite history integrity and safely isolates corrupted states without silent data loss.
- **Notebook and other fixes**: stabilized automatic note sizing in the Notebook (#19), stabilized pagination and document composition, and cleaned up TypeScript typing.

## 4.4.0

### Français

Feuillets 4.4.0 introduit la **Lecture active** : consulter un document et rédiger sa fiche de lecture côte à côte, dans l’esprit du « texte avant le système » — en facilitant les conditions matérielles du travail intellectuel sans automatiser la lecture, sans copier les PDF dans le coffre et sans modifier les originaux.

- **Aperçu flottant des PDF externes (ordinateur)** : bouton œil identique à celui des PDF internes au survol et au focus dans Recherche, ouvrant un aperçu flottant via la visionneuse PDF native de Chromium (`<embed type="application/pdf">` sur URL Blob temporaire, révoquée systématiquement à la fermeture ou au déchargement du plugin).
- **Ouverture des PDF externes côte à côte (ordinateur)** : nouvelle action « Ouvrir côte à côte » dans le menu contextuel, ouvrant le PDF dans un véritable volet Obsidian adjacent avec son vrai nom dans l’onglet tout en conservant le feuillet initial éditable. Le clic simple sur le nom continue d’ouvrir l’original dans son application système.
- **Lecture active avec fiche Source éditable** : action « Ouvrir avec sa fiche de lecture » (icône `book-open`) ouvrant simultanément le PDF à gauche et sa fiche Source éditable à droite (focus dans l’éditeur, réutilisation non destructive des volets existants) — création proposée depuis le modèle `Sources.md` si aucune fiche n’existe, ouverture directe si une fiche existe, ou sélecteur désambiguïsé si plusieurs fiches sont associées.
- **Navigation bidirectionnelle** : depuis une fiche Source contenant un lien vers un PDF externe ou interne (éditeur Source, Aperçu en direct, Mode lecture et Continu), le clic droit propose l’ouverture côte à côte du PDF à gauche tout en conservant la fiche Source à droite (plus Aperçu, Ouvrir l’original et Copier le lien pour les PDF externes).
- **Mémoire de lecture des PDF externes (ordinateur)** : mémorisation manuelle discrète du numéro de page depuis l’en-tête du volet PDF ou de l’aperçu flottant (icône marque-page), stockée localement par identité réelle de document (jamais par URL Blob temporaire) avec reprise automatique à `#page=N`, y compris après redémarrage d’Obsidian.
- **Parité complète entre documents internes et externes** : tous les formats citables situés dans Recherche du projet, Recherche de l’espace et les dossiers liés du coffre bénéficient de la gestion unifiée des fiches Sources (création dans le dossier `Sources` canonique du contexte actif sans écrire dans les bibliothèques liées, ouverture, association à une fiche existante, exclusion des dossiers techniques comme les instantanés et sauvegardes). Les PDF internes utilisent exclusivement le lecteur PDF natif d’Obsidian.
- **Nettoyage de l’arborescence externe** : masquage non destructif des fichiers techniques du système (`.DS_Store`, `Thumbs.db`, `desktop.ini`, `._*`).
- **Limites connues** : les API Web publiques de Chromium ne permettent pas de lire automatiquement la page courante d’un PDF externe, d’où une mémorisation manuelle de la page pour la reprise automatique à `#page=N` ; pour les PDF internes, Feuillets s’appuie sur le comportement natif du lecteur PDF d’Obsidian (y compris `#page=N` lorsqu’il figure dans un lien) ; la consultation intégrée des PDF hors coffre reste réservée à l’ordinateur, tandis que les fiches Sources et la lecture active des PDF internes restent pleinement compatibles sur mobile.

### English

Feuillets 4.4.0 introduces **Active Reading**: consulting a document and writing its reading sheet side by side, true to “text before system”—supporting the material conditions of intellectual work without automating reading, without copying PDFs into the vault, and without modifying originals.

- **Floating preview for external PDFs (desktop)**: the same hover/focus eye button as internal PDFs in Research, opening a floating preview powered by Chromium’s native PDF viewer (`<embed type="application/pdf">` over a temporary Blob URL that is systematically revoked on close, replacement, or plugin unload).
- **Side-by-side external PDFs (desktop)**: new “Open side by side” context menu action opening the PDF in a real adjacent Obsidian pane with its actual filename in the tab title while keeping the active sheet editable. Clicking the filename continues to open the original in the system application.
- **Active Reading with an editable Source sheet**: “Open with its reading sheet” (`book-open` icon) opens the PDF on the left and its editable Source sheet on the right (focusing the editor and reusing existing panes without overwriting unrelated open documents)—offering creation from the project’s `Sources.md` template when none exists, opening directly when one exists, or showing a disambiguated picker when several are linked.
- **Bidirectional navigation**: from any Source sheet containing a link to an external or internal PDF (Source mode, Live Preview, Reading view, and Continuous), right-clicking opens the PDF side by side on the left while keeping the Source sheet on the right (plus Preview, Open original, and Copy link for external PDFs).
- **External PDF reading position memory (desktop)**: discreet manual page bookmarking in the PDF pane header and floating preview header (`bookmark` icon), stored locally per real document identity (never by temporary Blob URL) with automatic restoration at `#page=N` across Obsidian restarts.
- **Full parity between internal and external documents**: all citable formats in Project Research, Workspace Research, and linked vault folders share unified Source sheet management (creating new sheets in the active context’s canonical `Sources` folder without writing into linked libraries, opening linked sheets, linking existing sheets, and excluding technical folders such as snapshots and backups). Internal PDFs exclusively use Obsidian’s native PDF viewer.
- **Cleaner external tree**: hides OS metadata files (`.DS_Store`, `Thumbs.db`, `desktop.ini`, `._*`) without ever deleting them from disk.
- **Known limitations**: Chromium’s public Web APIs do not expose the current page of an external PDF, so page memory relies on discreet manual saving for automatic `#page=N` restoration; for internal PDFs, Feuillets relies on Obsidian’s native PDF viewer (including `#page=N` subpaths when present in a link); integrated browsing and viewing of out-of-vault PDFs is desktop-only, while Source sheets and internal PDF Active Reading remain fully compatible with mobile.

## 4.3.0

### Français

Feuillets 4.3.0 étend le panneau Recherche aux ressources documentaires externes afin de **centraliser les usages sans centraliser les données** : vos dossiers et documents restent à leur emplacement sur votre ordinateur, sans copie ni prise de contrôle, tout en devenant accessibles dans le contexte de vos projets, espaces et feuillets.

- **Ressources documentaires externes (ordinateur)** : associez des dossiers ou des documents situés hors du coffre Obsidian à un projet, un espace de travail ou un feuillet depuis **Recherche → Dossiers** ou le menu Recherche du Classeur. L’exploration s’effectue en lecture seule et à la demande : Feuillets ne lit pas le contenu des fichiers lors du parcours, ne les déplace pas et ne les modifie pas.
- **Racines documentaires réutilisables** : enregistrez un dossier externe comme racine réutilisable pour le parcourir depuis le menu des dossiers et associer directement ses sous-dossiers ou documents sans ressaisir le chemin.
- **Glisser-déposer** : déposez un dossier ou un document depuis le gestionnaire de fichiers du système dans **Recherche → Dossiers** pour l’associer au contexte actif. Lorsque la ressource appartient à une racine déjà mémorisée, son chemin relatif est résolu automatiquement.
- **Fiches Sources associées aux documents externes** : créez ou enrichissez des fiches Sources Markdown ordinaires dans le dossier Recherche contextuel (propriété `external_documents` et lien standard `file:///`), rouvrez les fiches existantes depuis le menu du document ou ajoutez un document à la fiche active ou la plus récente.
- **Réautorisation, détachement et oubli des racines** : renouvelez l’autorisation d’accès après un redémarrage d’Obsidian, corrigez un chemin ou relocalisez une racine déplacée. Le détachement retire uniquement le lien contextuel ; l’action d’**oubli définitif** supprime le chemin mémorisé et le handle local (avec confirmation préalable si des associations subsistent), sans jamais toucher aux originaux ni aux fiches Markdown.
- **Harmonisation contextuelle de Recherche dans les projets Libres** : suppression des redondances visuelles à la racine lorsqu’un dossier est à la fois présent dans la Recherche du projet et associé ailleurs, tout en préservant les associations et leur visibilité dans les espaces isolés.
- **Repli des grandes rubriques et hiérarchie visuelle** : **Recherche du projet**, **Recherche de l’espace** et **Recherches liées** sont intégralement repliables par clic sur leur en-tête, avec icônes harmonisées, mémorisation indépendante par projet, espace et portée, et indentation progressive avec guides verticaux.
- **Limites connues** : les API Web ne fournissent pas le chemin absolu d’une nouvelle sélection externe, ce qui peut nécessiter une saisie manuelle unique pour une racine inconnue ; l’autorisation d’accès à un dossier externe peut devoir être renouvelée après redémarrage ; les liens `file:///` inscrits dans les fiches Sources pointent vers un chemin absolu local ; l’exploration des ressources externes est réservée à la version ordinateur (sur mobile, les fiches Sources Markdown restent accessibles et les commandes d’exploration externe sont masquées).

### English

Feuillets 4.3.0 extends the Research panel to external documentary resources so you can **centralize workflows without centralizing data**: your folders and documents stay where they live on your computer, untouched and uncopied, while becoming accessible in the context of your projects, workspaces, and sheets.

- **External documentary resources (desktop)**: link folders or individual documents located outside the Obsidian vault to a project, workspace, or sheet from **Research → Folders** or the Binder’s Research menu. Browsing is read-only and on demand: Feuillets never reads file contents while browsing, never moves or alters originals.
- **Reusable documentary roots**: register an external folder as a reusable root to browse it from the folder menu and link its subfolders or documents directly without re-entering paths.
- **Drag and drop**: drop a folder or document from your system file manager into **Research → Folders** to link it to the active context. When the item belongs to a known root, its relative path is resolved automatically.
- **Source sheets linked to external documents**: create or update ordinary Markdown Source sheets in the contextual Research folder (`external_documents` property and standard `file:///` link), open matching notes from the document menu, or append a document to the open or most recently used Source sheet.
- **Reauthorization, detaching, and forgetting roots**: renew folder access after restarting Obsidian, fix a path, or relocate a moved root. Detaching removes only the contextual link; **permanently forgetting** a root removes the saved path and local handle (with confirmation if links still exist), without ever touching original files or Markdown notes.
- **Contextual harmonization of Research in Free projects**: eliminates duplicate root display when a folder appears both in Project Research and via linked associations, while preserving every association and its visibility inside isolated workspaces.
- **Collapsible major sections and visual hierarchy**: **Project Research**, **Workspace Research**, and **Linked Research** can all be collapsed and expanded by clicking their entire header, with harmonized icons, independent state persistence per project, workspace, and scope, and progressive indentation with vertical guides.
- **Known limitations**: Web APIs do not expose the absolute path of a newly selected external location, so an unknown root may require one-time manual path entry; folder read permission may need renewal after restarting Obsidian; `file:///` links written in Source sheets point to local absolute paths; external resource browsing is desktop-only (on mobile, Markdown Source sheets remain available while external browsing commands are hidden).

## 4.2.0

### Français

- Interface disponible en français, anglais, espagnol, allemand, portugais brésilien et turc, avec détection automatique de la langue.
- Saisie et affichage des dates naturelles et historiques dans les six langues.
- Six locales bibliographiques, indépendantes de la langue de l’interface. Les nouvelles locales espagnole, allemande, portugaise du Brésil et turque nécessitent [Feuillets CSL 0.2.0](https://github.com/Sargon01/Feuillets-CSL/releases/tag/0.2.0).
- Bundle optimisé par mutualisation des clés de traduction.

### English

- Interface available in French, English, Spanish, German, Brazilian Portuguese, and Turkish, with automatic language detection.
- Natural and historical dates can be entered and displayed in all six languages.
- Six bibliography locales, independent of the interface language. The new Spanish, German, Brazilian Portuguese, and Turkish locales require [Feuillets CSL 0.2.0](https://github.com/Sargon01/Feuillets-CSL/releases/tag/0.2.0).
- Optimized bundle through shared translation keys.

## 4.1.1

### Français

- Correction d'un défaut de pagination pouvant provoquer un chevauchement entre le corps du texte et les notes de bas de page dans l'Aperçu et les exports PDF.
- Restructuration et enrichissement de la documentation française et anglaise, désormais organisée autour de six parcours utilisateurs.

### English

- Fixed a pagination issue that could cause body text to overlap footnotes in Preview and PDF exports.
- Reorganized and expanded the French and English documentation around six user workflows.

## 4.1.0

### Feuillets 4.1.0 — Composition éditoriale et écriture universitaire

- **Composez une couverture à partir d’une image du coffre.** Choisissez un cadrage plein format ou affichez l’image entière dans l’Aperçu, le PDF et le DOCX d’un projet ou d’un ouvrage. L’export `.feuil` transporte l’image lorsqu’elle est accessible.
- **Exportez vos équations vers Word.** Les formules compatibles restent modifiables dans le corps du document et les notes. Les illustrations dans les notes, les hyperliens externes et la mise en page des figures sont mieux préservés.
- **Reliez vos figures et vos sections.** Les renvois Pandoc s’affichent dans l’aperçu en direct et Continu, puis se résolvent selon le périmètre composé. Les citations bibliographiques sur plusieurs lignes, dans les notes Pandoc et dans les légendes bénéficient d’un rendu plus fiable.
- **Composez des pages plus régulières.** Les grandes images peuvent être réduites pour tenir avec leur légende. La correction typographique préserve la syntaxe du manuscrit, notamment les formules, les liens et les citations.

La couverture pleine page est omise des exports EPUB et ODT. L’impression physique sans bordure dépend du papier, de l’imprimante et de son pilote. Une équation non convertible reste en LaTeX lorsqu’elle est disponible sous cette forme. Obsidian 1.13.0 ou ultérieur est requis.

### Feuillets 4.1.0 — Editorial layout and academic writing

- **Design a cover with a vault image.** Fill the page or show the entire image in Preview, PDF and DOCX for a complete project or book. A `.feuil` export carries the image when it is accessible.
- **Export equations to Word.** Supported formulas stay editable in the body and footnotes. DOCX also better preserves footnote illustrations, external hyperlinks and figure layout.
- **Refer to your figures and sections.** Pandoc cross-references render in Live Preview and Continuous and resolve against the composed document. Bibliographic citations spanning several lines or appearing in Pandoc notes and captions render more reliably.
- **Keep illustrations and captions together.** Oversized images can shrink to fit with their captions. Typography commands preserve manuscript syntax, including formulas, links and citations.

EPUB and ODT omit the full-page cover. Physical borderless printing depends on the paper, printer and driver. If a formula cannot be converted, Word receives the LaTeX source when available. Obsidian 1.13.0 or later is required.

## 4.0.0 — 2026-12-01

### Projets professionnels et gestion des réunions

- Retrouvez les réunions, documents préparatoires et comptes rendus d’un projet Libre à l’aide du Plan, de la Chronologie et des filtres de dates. Les fichiers Markdown restent la source. [Guide des réunions](docs/GESTION-DES-REUNIONS.md)

### Organisation documentaire et temporelle

- Retrouvez les filtres actifs au retour dans une vue, sauvegardez des combinaisons réutilisables et choisissez les critères dans des menus par catégorie. Les anciens labels de couleur sont reconnus dans les deux langues.
- Réorganisez les colonnes du Plan et retrouvez leur ordre, le tri et le format des dates dans le projet ou l’espace de travail.
- Saisissez des dates naturelles ou ISO, historiques, partielles ou approximatives, avec heure facultative. L’éditeur de dates gère aussi les formes numériques compatibles avec la langue. Choisissez un affichage **Long**, **Court** ou **ISO** et filtrez par périodes fixes ou relatives.

### Écriture et Continu

- Ouvrez la sélection filtrée du Plan dans Continu et relisez-la dans l’ordre du Classeur ou par date. Le tri d’affichage préserve l’ordre du Classeur et de la compilation.
- Affichez ou masquez les caractères invisibles depuis les menus contextuels de Markdown et de Continu.

### Carnets

- Créez un Carnet individuel depuis le menu d’un feuillet et retrouvez-le dans **Carnets**. Son UUID suit le feuillet lors des déplacements pris en charge. La copie du feuillet démarre sans Carnet. La suppression du feuillet conserve le Canvas et la restauration de l’original peut rétablir l’association.
- Les Carnets de feuillet utilisent les outils du Canvas natif. Le Plan Binder reste disponible dans ses périmètres de projet et de dossier.

### Dossier éditorial et soumissions

- Composez des documents indépendants, chacun avec son gabarit et ses réglages. Enregistrez une configuration réutilisable pour produire un PDF composite, des PDF séparés ou des DOCX séparés.
- Avec [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) ou ultérieur, préparez une soumission à partir d’une lettre générique, d’une lettre Courrier existante ou sans lettre. Personnalisez les pièces par destinataire, préparez le dossier à envoyer, archivez la version transmise et dupliquez la configuration pour un autre destinataire. [Dossier éditorial et soumissions](docs/COMPOSITION-ET-EXPORT.md#dossier-éditorial-et-soumissions)

### Composition et typographie

- Appliquez des lettrines tombantes ou montantes dans les ouvertures de section, avec adaptation aux paragraphes courts et choix de petites capitales pour les dialogues. Les réglages sont conservés dans le gabarit.
- Les DOCX respectent les familles de polices personnalisées des titres H1 à H6.

### Exports et fiabilité

- Suivez la préparation du PDF avant l’ouverture du dialogue natif. Le rendu reste disponible pendant le cycle d’impression.
- Intégrez au dossier éditorial un PDF produit ailleurs. Les contrôles signalent les fichiers PDF invalides ou tronqués.
- Les segments liminaires sans chemin conservent leur type lors de la génération des signets DOCX.

### Portabilité

- Les paquets `.feuil` transportent les configurations éditoriales et les réglages des documents internes au projet. Les filtres, l’organisation du Plan, les préférences du Continu et les formats de dates sont également conservés.
- L’import `.feuil` et la duplication complète conservent les associations et les Canvas des Carnets de feuillet. Après extraction d’un ZIP récent, restaurez les associations depuis le menu contextuel de l’archive.


## 3.9.0 — 2026-11-23

**Feuillets 3.9.0 — L’historique des réécritures**

- Gardez une mémoire locale et facultative des réécritures de chaque feuillet : les interventions regroupent les modifications selon le délai d’inactivité et conservent leurs états avant et après.
- Retrouvez-les dans Journal, par feuillet et dans l’ordre du Classeur, ou directement dans Feuillet pour le document courant. Les groupes repliables et la pagination facilitent la navigation ; les actualisations préservent focus et défilement.
- Cliquez sur une intervention pour comparer avant et après, ou choisissez **Comparer à l’actuel** pour voir les transformations ultérieures. Les deux vues sont en lecture seule et permettent de copier un passage. En Markdown, le texte non enregistré est utilisé lorsque le tampon est disponible ; depuis Continu, la comparaison utilise le dernier état enregistré.
- Affichez facultativement les espaces, tabulations et marques de paragraphe dans les éditeurs Markdown et Continu, sans modifier le texte.
- La conservation des états et la récupération signalent les données manquantes ou les erreurs sans bloquer l’écriture. L’historique est désactivé par défaut, reste présent après désactivation et est exclu des exports `.feuil` ; il ne remplace pas les snapshots manuels ni les sauvegardes ZIP.

## 3.8.0 — 2026-11-11

**Écriture**

- Affichage en direct du nombre de mots sélectionnés dans l'éditeur Markdown et dans Continu.
- Prise en charge des sélections traversant plusieurs feuillets.
- Conservation des statistiques et du comptage existants.

**Présentation**

- Correction du traitement des notes privées du présentateur, désormais exclues des diapositives projetées.

**Supports pédagogiques et DOCX**

- Conservation des espaces de réponse dans les documents élèves.
- Respect de la numérotation des questions dans les exports DOCX.
- Amélioration ciblée de la pagination documentaire.

**Fiabilité**

- Ajout d'une validation pédagogique automatisée réutilisable avec `npm run test:pedagogy`.
- Renforcement des tests de Présentation, des documents DOCX et de Continu.

## 3.7.3 — 2026-10-28

**Binder**

- Ouverture au survol des 11 sous-menus contextuels des feuillets et dossiers, avec un clic final pour choisir une action.
- Préservation des actions existantes, des valeurs cochées et des changements appliqués aux sélections multiples.
- Conservation du sélecteur au clic lorsque l’API de sous-menu d’Obsidian est indisponible.
- Renforcement des tests de non-régression des menus, des métadonnées, des dossiers et des sélections.

## 3.7.2 — 2026-10-27

**Binder et copie structurée**

- Ajout de « Copier le contenu » au menu contextuel de la racine du projet.
- Copie de plusieurs feuillets sélectionnés manuellement, avec conservation de l'ordre du Binder.
- Prise en charge des sélections par Cmd/Ctrl+clic et Maj+clic, des dossiers et de leurs descendants, sans doublons.
- Correction de la récupération de la sélection lorsque Continu est actif.

**Exports**

- Possibilité de personnaliser le nom du fichier et son dossier de destination dans le coffre Obsidian.
- Mémorisation du dernier dossier d'exportation utilisé.
- Vérification des extensions et protection contre les collisions de noms.
- Accès direct aux fichiers exportés grâce aux actions « Ouvrir » et « Afficher dans le dossier ».
- Préservation des paramètres de composition lors du choix d'un nom d'exportation.
- Maintien du dialogue d'impression système pour le PDF.

**Fiabilité**

- Renforcement des tests couvrant les interactions réelles du Binder, les sélections multiples et les exports.
- Validation des fonctionnalités dans Obsidian réel.

## 3.7.1 — 2026-10-25

**Carnet**

- Ajout de connecteurs à angles droits pour organiser les relations entre les cartes.
- Ajout de cartes de fichiers Markdown compactes et d’un réglage de police pour le Carnet.
- Harmonisation des interactions avec les cartes ordinaires et du style de leurs connexions.
- Exclusion des dessins Excalidraw de la bande visuelle des cartes de fichiers Markdown.

**Écriture et typographie**

- Amélioration de la normalisation des apostrophes, des points de suspension et des espaces issus du collage HTML, en préservant les zones techniques Markdown.
- Prise en charge des brouillons rapides dans les traitements typographiques à la frappe et au collage.

**Fiabilité**

- Renforcement des tests automatisés du Carnet, des connexions, des cartes et de la typographie, notamment dans CodeMirror et Continu.

## 3.7.0 — 2026-10-18

Cette version rassemble les changements intégrés après la 3.6.1.

### Carnet et atelier Canvas

- Notes libres façon Scapple, connexion par dépôt simple et multiple, et conservation des relations enrichies.
- Habillages de cartes, typographie de notes et de sélection, dimensions adaptées au contenu et ancrages des connexions.
- Tracés droits, courbes et Map, couleurs, flèches, traits et épaisseurs configurables.
- Agencement natif, empilement ponctuel et piles dynamiques persistantes avec dissociation.
- Onglet Carnets : gestion des contextes, inspecteur de sélection, outils, styles des futurs éléments libres et affichage de la barre flottante.

### Références croisées

- Renvois persistants vers sections, images légendées, tableaux et annexes, par insertion au curseur ou liaison d’une sélection dans Markdown et Continu.
- Numérotation contextuelle, résolution prudente des cibles renommées, absentes ou ambiguës, contrôle des chevauchements et des enregistrements concurrents.
- Marques discrètes et infobulles dans les éditeurs, avec accès au texte source à l’édition.
- Résolution selon la composition dans l’Aperçu et les exports, avec conservation des correspondances vers le texte source pour la navigation.

### Édition et exports

- Conservation de l’état, des champs et du focus pendant les actualisations automatiques d’Édition ; stabilisation des interactions avec l’Aperçu.
- Tableaux Markdown conservés comme tableaux natifs DOCX et ODT.
- Images locales prises en charge incorporées dans l’ODT ; résolution des médias selon leur fichier d’origine dans les compositions multifeuillets.

### Documentation et compatibilité

- Documentation cumulative française et anglaise actualisée depuis la préparation 3.0 : guides Carnet, références croisées, édition, recherche/remplacement, parcours et site officiel.
- Nettoyage ciblé des assertions TypeScript et déclarations CSS signalées par Obsidian Review, sans changement du JavaScript des ancrages Canvas. Le contrôle CSS officiel reste distinct des vérifications ESLint locales.

## 3.6.1 — 2026-10-12

### Compatibilité Obsidian

- Correction de deux avertissements du contrôle CSS communautaire concernant les propriétés `multicolumn` et `text-decoration`.
- Adaptation de l'espacement des contrôles bibliographiques sans modification de leur disposition.
- Conservation du soulignement coloré dans l'aperçu de Recherche/Remplacer grâce à une structure CSS compatible.
- Aucun changement fonctionnel ni modification des documents utilisateurs.

## 3.6.0 — 2026-10-12

### Écriture et typographie

- Le menu Disposition propose des contrôles locaux d'alignement, d'alinéa et d'espacement avant et après les paragraphes.
- Chaque propriété peut revenir aux valeurs du gabarit sans modifier les réglages globaux ; les propriétés locales sont conservées dans les rendus et exports concernés.

### Espaces de travail

- Les espaces de travail déclarés retrouvent leur identité indépendante, y compris lorsqu'ils sont imbriqués ou partagent les mêmes ressources de recherche.
- Leurs réglages sont organisés en sections, avec navigation clavier et défilement plus stables ; les modales préservent les champs et le contexte pendant l'enregistrement.

### Citations et références

- Les réglages bibliographiques suivent le contexte du projet ou de l'espace de travail déclaré, y compris le feuillet courant dans Continu.
- Les nouvelles citations BibLaTeX respectent le mode d'insertion existant : parenthétique ou notes de bas de page, indépendamment du style CSL.
- Le sélecteur déclenché par `[@` et le bouton Citer de Recherche → Références utilisent une insertion commune dans Markdown classique et Continu.
- L'appel de note et sa définition Markdown contenant la citation Pandoc sont insérés atomiquement et s'annulent en une seule opération.
- Les groupes de références, les continuations `; @`, les localisateurs et les notes existantes sont préservés ; une citation groupée crée une seule note et une citation située dans une note reste dans celle-ci.
- L'insertion fonctionne sans le compagnon CSL et conserve la syntaxe Pandoc ; les citations anciennes ne sont pas réécrites. Le formatage et l'indexation des fiches Source restent distincts des citations BibLaTeX.

### Recherche et remplacement

- Ajout du remplacement sur plusieurs fichiers, avec prévisualisation et confirmation des remplacements globaux.
- Refonte de la barre de recherche et remplacement et sécurisation du remplacement intégral dans un feuillet, avec protection des contextes Markdown et annulation.

### Fiabilité

- Les insertions dans Continu utilisent le contenu et la fin du feuillet cible, protègent son frontmatter et respectent les frontières entre segments, y compris lors d'un ajout en fin de feuillet.
- Les insertions sont refusées lorsque le document, la sélection ou le contexte bibliographique capturé est devenu périmé ; annuler le sélecteur ne crée aucune note.
- Renforcement des tests unitaires et Chromium pour les transactions, l'annulation, la sauvegarde et la réouverture de Continu, les réglages contextuels et la mise en forme des paragraphes.

## 3.5.3 — 2026-10-10

### Citations CSL

- Les diagnostics bibliographiques récupérables renvoyés par le compagnon ne bloquent plus le rendu des citations valides du document.
- Les citations valides restent affichées malgré des références incompatibles ou des clés ambiguës ailleurs dans la bibliographie.
- Un groupe de citations non résolu conserve intégralement sa syntaxe Pandoc, sans rendu partiel ni référence inventée. Les erreurs globales du moteur ou des ressources continuent à préserver la syntaxe brute.
- La pleine isolation des erreurs touchant les références citées nécessite le moteur corrigé de Feuillets CSL 0.1.4. Mettre à jour Feuillets avant le compagnon ; la conversion BibTeX reste assurée par celui-ci.

### Validation

- Les workflows CI et de publication imposent les tests d'intégration avec le véritable compagnon CSL, épinglé à une révision explicite.
- Les tests couvrent les groupes de citations, plusieurs bibliographies, les réparations de ressources et les erreurs globales de style, ainsi que les principales surfaces de rendu.

## 3.5.2 — 2026-10-08

### Citations CSL

- Une clé de citation inconnue ne bloque plus le rendu des autres citations valides du document, avec Feuillets CSL 0.1.3.
- Les citations non résolues conservent leur syntaxe Pandoc d'origine. Un groupe contenant une clé inconnue reste entièrement brut, sans rendu partiel ni référence inventée.
- Les erreurs globales du moteur ou des ressources continuent à préserver la syntaxe brute du document.

### Continu et correction linguistique

- Optimisation de la correction grammaticale en direct dans Continu pour les manuscrits volumineux.
- Analyse limitée aux feuillets effectivement visibles, avec temporisation, mise en cache et plafonnement des diagnostics pour réduire la charge du processeur.
- Stabilisation du suivi des zones visibles et de l'actualisation des soulignements lors du défilement et des modifications.
- La relecture complète reste disponible dans le panneau Relecture, sans les limites appliquées à la correction en direct.

## 3.5.1 — 2026-10-03

### Compatibilité

- Remplacement du soulignement CSS des diagnostics linguistiques par des bordures compatibles, tout en conservant une distinction visuelle de forme et de couleur entre orthographe et grammaire.

## 3.5.0 — 2026-10-03

### Correction linguistique

- Intégration facultative de Feuillets-Grammalecte pour la correction orthographique et grammaticale française directement dans l’éditeur et dans Continu.
- Les signalements d’orthographe et de grammaire sont visuellement distincts ; le menu de correction s’ouvre au clic gauche, avec suggestions orthographiques chargées à la demande.
- Les occurrences peuvent être ignorées et les mots ajoutés au dictionnaire lorsque le fournisseur le permet. Relecture reste disponible pour l’analyse globale, sans être nécessaire à la correction du texte courant.

### Citations et ressources

- Gérer les projets → Citations permet de choisir la bibliographie et le style CSL au niveau du projet.
- La résolution respecte les ressources du projet et des espaces de travail, en isolant les ressources explicitement associées aux espaces enfants.

### Fiabilité

- Protection contre les diagnostics asynchrones périmés, plages de correction maintenues sur le texte courant et analyse Continu sensible aux segments.

## 3.4.0 — 2026-10-02

### CSL natif

- Intégration du compagnon facultatif [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL), exécuté localement dans Obsidian pour appliquer les styles CSL.
- Trois modes de rendu : Clés brutes, Auteur-date et CSL natif. Le CSL natif est disponible dans Live Preview, le mode Lecture, Continu, l’Aperçu paginé et les exports PDF, DOCX, EPUB et ODT, avec citations Pandoc groupées, narratives et localisateurs.
- Rendu avec état et prise en compte de l’ordre et du contexte des notes pour les styles à notes, y compris les citations riches dans les notes de bas de page en Lecture, Continu, Aperçu et exports natifs.
- Conservation de la syntaxe brute lorsque le traitement CSL est indisponible ou ne peut pas produire un résultat sûr.
- Recherche → Références réunit la recherche contextuelle des fiches Source et du catalogue BibTeX, la citation directe depuis les résultats ou les références déjà citées, avec génération de bibliographie ; l’inspection des notes reste dans l’Inspecteur.

### Bibliographie CSL

- Génération d’une bibliographie conforme au style choisi lorsque son inclusion est activée, dans l’Aperçu paginé et les exports PDF, DOCX, EPUB et ODT.
- Préservation de la disposition CSL structurée fournie par le moteur, notamment les retraits suspendus et l’alignement du second champ lorsqu’ils sont pris en charge.

### Architecture et fiabilité

- API publique de moteur de citations v2 et coordinateur de documents CSL, avec résolution contextuelle des ressources bibliographiques et CSL, y compris plusieurs bibliographies dans une même composition.
- Gestion des sessions, protection contre les résultats asynchrones périmés et sécurisation du rechargement et de la libération des moteurs.
- Le Markdown du manuscrit et le Markdown compilé conservent la syntaxe Pandoc ; le rendu ne modifie pas les fichiers source. Le paquet Pandoc reste disponible pour un flux externe indépendant.
- Feuillets CSL reste facultatif : Feuillets fonctionne sans lui, notamment avec son rendu auteur-date et sa bibliographie simple.

## 3.3.1 — 2026-09-30

- Les sélecteurs CSS `:has()` du Binder Markdown ont été remplacés par des classes explicites, supprimant le warning de performance signalé par le scanner Obsidian Community sans changement fonctionnel ou visuel attendu.

## 3.3.0 — 2026-09-30

### Structure Markdown du Binder

- Chaque feuillet peut désormais afficher, à la demande, sa structure Markdown de H1 à H6 directement sous son nom dans le Binder.
- Les titres permettent une navigation directe, le repli et le dépli de leurs branches, ainsi qu'un suivi discret de la section correspondant au curseur dans l'éditeur.
- Le glisser-déposer vertical déplace une section complète entre des titres de même niveau ; les actions de promotion et de rétrogradation, y compris par glisser horizontal, appliquent le changement de niveau à toute la sous-arborescence.
- Les titres ATX et Setext sont pris en charge.
- Lorsque la structure est masquée, l'aperçu du feuillet conserve son comportement habituel selon le réglage d'aperçu.

### Écriture

- Les couleurs d’écriture personnalisées peuvent désormais être définies séparément pour les modes clair et sombre ; elles suivent automatiquement le thème Obsidian et conservent les réglages existants.

### Fiabilité

- Les restructurations valident désormais le cache des titres avant toute mutation et attendent sa synchronisation après écriture.
- L'aperçu réapparaît correctement lorsqu'un feuillet dont la structure était affichée ne contient plus de titre.
- Le suivi du titre courant reste correct lorsqu'un même feuillet est ouvert dans plusieurs éditeurs.

## 3.2.1 — 2026-09-29

### Citations et bibliographie

- Les séquences LaTeX courantes utilisées pour les caractères accentués et certaines ligatures dans les métadonnées BibTeX sont désormais correctement décodées à l'affichage et dans les bibliographies Feuillets.
- Les fiches Source reconnaissent certaines propriétés bibliographiques courantes de ZotFlow (`creator`, `creators`, `publication`, `year`) tout en conservant la priorité des propriétés Feuillets existantes.
- Les listes simples d'auteurs sont normalisées sans convertir les valeurs non textuelles en noms d'auteur.

### Qualité et documentation

- Renforcement du typage interne de Continu sans modification de son comportement.
- Mise à jour de la documentation des citations afin de distinguer les fiches Source du workflow BibTeX/Pandoc et de préciser le comportement réel de l'aperçu auteur-date et des exports natifs.

## 3.2.0 — 2026-09-29

### Images et légendes

- Les images collées dans un projet sont désormais enregistrées dans les ressources du projet afin de rester organisées avec le manuscrit.
- Les ressources image restent synchronisées lorsque les fichiers qui les utilisent sont renommés ou déplacés.
- Les images peuvent recevoir des légendes portables conservées avec le contenu Markdown.
- Les légendes sont prises en charge de manière cohérente dans l'éditeur, Continu, l'Aperçu et les exports concernés.

### Binder et Continu

- Les feuillets du Binder proposent désormais une action **« Copier le contenu »**, en complément de la copie structurée des dossiers.
- L'affichage de la progression des dossiers et les contrôles de numérotation du Binder ont été améliorés.
- Correction de l'ouverture d'un dossier dans **Continu** depuis une feuille vide.
- Stabilisation du focus entre le Binder, l'éditeur et les vues différées.

### Écriture

- Ajout de couleurs d'écriture personnalisables pour le fond et le texte des surfaces d'écriture Feuillets.
- Les couleurs personnalisées restent correctement limitées au projet et aux surfaces Feuillets concernées.

### Compatibilité et interface

- Migration automatique des anciens statuts et étiquettes intégrés vers leurs identifiants actuels.
- Finalisation de plusieurs éléments de localisation française et anglaise.
- Renforcement du rendu statique afin que les éléments interactifs des citations ne contaminent pas l'Aperçu ou les exports.
- Divers ajustements de stabilité et de cohérence de l'interface.

## 3.1.0 — 2026-09-26

### Citations et références

- Les citekeys Pandoc/Zotero disposent désormais d’un rendu auteur-date interactif directement dans **Live Preview**, le **Mode Lecture** et **Continu**, sans modification du Markdown source.
- Les citations entre crochets, les groupes de références, les localisateurs et les citations narratives de type `@citekey` sont rendus à partir de la bibliographie BibTeX applicable au document.
- Le survol ou le focus d’une citation affiche une **notice bibliographique détaillée** : auteur ou éditeur, année, titre, publication, volume, numéro, pages, éditeur et DOI ou URL selon les informations disponibles.
- Les infobulles de citation restent dans les limites du panneau actif, s’adaptent aux vues scindées et aux fenêtres détachées, se repositionnent lors du défilement ou du redimensionnement et restent accessibles lors du passage du pointeur de la citation vers la notice.
- Dans l’éditeur, les citations restent directement modifiables : leur syntaxe source redevient accessible lorsque le curseur ou la sélection atteint la citation.
- Le rendu des citations utilise un catalogue bibliographique partagé et les vues concernées sont actualisées lorsque leur fichier `.bib` change.

### Recherche documentaire

- Le panneau **Recherche** distingue désormais les vues **Dossiers** et **Références**.
- Les notes de bas de page, citations et références bibliographiques sont contextualisées selon le document, l’espace de travail ou le projet réellement consulté, sans inclure les branches sans rapport.
- La bibliographie affichée et générée peut correspondre au projet entier ou uniquement à l’espace documentaire courant.
- Les documents joints peuvent être utilisés comme candidats de citation via leur fiche Source associée.
- Lorsqu’un document ne possède pas encore de fiche Source, Feuillets peut en créer une ; lorsque plusieurs fiches correspondent au même document, l’utilisateur choisit explicitement celle à utiliser.
- Les actions de création de Source, insertion de citation et gestion des notes sont regroupées dans la vue Références.

### Continu et Binder

- La séparation visuelle entre les feuillets de **Continu** est plus nette tout en conservant l’apparence d’un document unique.
- La copie de plusieurs feuillets depuis Continu conserve maintenant la structure Markdown du manuscrit, notamment les titres de feuillets, Parties et Chapitres.
- Le menu contextuel des dossiers du Binder propose **« Copier le contenu »**, qui copie directement leur contenu structuré selon le même ordre et les mêmes règles que Continu.
- Continu respecte correctement la police de texte configurée dans Obsidian.

### Qualité

- Renforcement des tests autour des portées documentaires, des Sources, des bibliographies, des citations interactives, des infobulles et du mode Continu.
- Ajustements de conformité avec les règles de validation des plugins Obsidian.

## 3.0.2 — 2026-09-21

### Recherche et fichiers

- Prise en charge des pièces jointes documentaires dans la Recherche : documents bureautiques (Word, LibreOffice, texte enrichi), PDF, feuilles de calcul, présentations, livres EPUB, images et croquis Excalidraw, avec ouverture directe dans Obsidian et icônes adaptées.
- Importation directe de fichiers externes vers les dossiers de Recherche et réorganisation manuelle des éléments et sous-dossiers.
- Actions rapides de création et interactions enrichies sur chaque ligne de la Recherche.

### Brouillons

- Intégration des brouillons rapides au flux de travail du projet : une action dédiée permet de déplacer un brouillon vers le dossier ou chapitre de son choix dans le manuscrit, qu’il s’agisse du projet actif ou d’un autre projet du coffre.

### Internationalisation

- Prise en charge complète des interfaces en français et en anglais, avec l’anglais comme repli technique standard.
- La structure et les dossiers par défaut des nouveaux projets s’adaptent automatiquement à la langue d’interface active.
- Les statuts, étiquettes et filtres sont traduits à l’affichage tout en conservant des identifiants stables indépendants de la langue.
- Les projets existants créés en français ou en anglais restent reconnus automatiquement.
- Changer la langue d’interface dans Obsidian ne renomme aucun dossier existant et ne modifie aucune donnée du projet.

## 3.0.1 — 2026-09-16

### Journal

- Ajout d'un suffixe facultatif et configurable pour les fichiers quotidiens, par exemple `2026-09-15-log.md`, sans renommage ni duplication des entrées existantes.
- Les statistiques quotidiennes sont désormais enregistrées séparément pour chaque projet et actualisées indépendamment de l'ouverture du Tableau.
- Le calendrier devient entièrement utilisable au clavier, distingue le jour courant du jour sélectionné et permet de revenir directement à aujourd'hui.
- Le nom et les notifications du carnet compilé sont localisés en français et en anglais ; un carnet existant conserve son nom lors d'un changement de langue afin d'éviter les doublons.

## 3.0.0 — 2026-09-15

### Écriture et structure

- Création rapide de brouillons et modèle d’export simple pour les documents autonomes.
- Gestion d’œuvres éditoriales imbriquées : un projet peut contenir plusieurs manuscrits composés et exportés indépendamment, chacun avec sa propre composition.
- Correction des séparateurs entre scènes, de la portée d’export et de la traversée des chapitres imbriqués afin que l’Aperçu et les exports suivent la même structure.

### Recherche et citations

- Recherche contextualisée le long de la branche du feuillet actif, sans faire apparaître les recherches de dossiers frères.
- Un dossier ou un feuillet peut désigner sa propre Recherche associée, y compris pour les ressources bibliographiques.
- Prise en charge des fichiers BibTeX `.bib` et des styles CSL facultatifs placés dans la Recherche d’un espace de travail.
- Saisie de citekeys avec `[@` : recherche, sélection de plusieurs références et localisateurs de page.
- Bibliographie des citekeys réellement utilisés, visible dans le panneau Recherche et générable en Markdown ; les Sources Feuillets existantes restent prises en charge.

### Aperçu et export

- L’Aperçu résout les citations BibTeX selon la branche physique du feuillet, qu’un dossier soit isolé ou non.
- Les exports natifs conservent les citekeys Markdown ; la bibliographie simple peut être générée à partir des références citées.
- Ajout du **paquet Pandoc (.zip)** : un export portable contenant le manuscrit Markdown, les fichiers `.bib`, le CSL éventuel et les médias locaux. Feuillets n’installe ni n’exécute Pandoc, Zotero ou Better BibTeX.

## 2.9.0 — 2026-09-06

### Workspaces

- Espaces de travail attachés aux dossiers, réglages locaux hérités, objectifs, workflow et typographie, avec continuité du projet partagé.

### Binder

- Binder conscient de l’espace, double vue, séparation Recherche / Espaces et grammaire harmonisée des menus.

### Board

- Portée par dossier dans les modes du Tableau, avec extraction du Plan et de la Chronologie hors du module principal et adaptation du Chemin de fer à la portée active.

### Research

- Couches Projet / Espace, héritage, associations directes de feuillets et exclusion des branches sœurs.

### Timeline

- Recherche contextualisée par espace, intégration de la chronologie, restauration du tri temporel et de l’ordre narratif des jalons.

### Project presets

- Presets de création Fiction, Non-fiction et Libre, indépendants des capacités disponibles à l’exécution.

### Citations

- Registre de provenance des citations et maintenance lors des renommages.

### Bibliography

- Bibliographie limitée aux Sources réellement citées dans la portée compilée, avec autorité du registre moderne et repli historique.

### Documentation

- Guides dédiés aux espaces de travail et réécriture des documents de découverte, du parcours auteur, des fonctionnalités et de l’architecture.

## 2.8.3

- Raffinements de l’interface, des workflows projet et des modales, avec ajustements de l’interface des citations.

## 2.8.2

- Publication corrective ; aucun changement fonctionnel distinct n’est documenté dans les commits de cette version.

## 2.8.1

- Améliorations de découverte et de présentation visuelle, avec documentation de la version 2.8.0.

## 2.8.0

### Notes de bas de page paginées

- Dans l’**Aperçu** et le PDF, les notes de bas de page sont désormais composées au pied de la page où apparaît leur premier appel, au lieu d’être regroupées en fin de chapitre.
- La pagination réserve réellement l’espace nécessaire aux notes ; si une note impose de réduire le corps de texte, l’appel et sa note restent associés à la bonne page.
- Un appel répété ne réserve pas une seconde fois la définition de la note. En mise en page multicolonne, les notes restent sur toute la largeur sous les colonnes.
- Les marqueurs affichés utilisent une numérotation typographique sans crochets, tandis que le Markdown source `[^1]` reste inchangé.
- Limitation connue : une note individuelle plus haute que la hauteur utile d’une page n’est pas encore fragmentée sur plusieurs pages.

### Aperçu des citations Pandoc / Zotero

- Ajout d’un **aperçu auteur-date facultatif** pour les citekeys Pandoc/Zotero, configuré par projet à partir d’un fichier bibliographique `.bib` du coffre.
- Par exemple, `[@smith2024]` peut être affiché comme `(Smith, 2024)`, avec prise en charge des localisateurs et des groupes de citations simples.
- Le Markdown source n’est jamais modifié : les citekeys restent brutes dans les fichiers et dans les exports natifs Feuillets.
- Les citekeys inconnues ou les syntaxes non prises en charge restent affichées telles quelles.
- Cet aperçu n’est pas un moteur CSL complet : un flux Pandoc externe peut continuer à appliquer le style CSL final de son choix.
- Le fichier `.bib` est relu lorsque sa date de modification change afin que l’Aperçu reflète les mises à jour bibliographiques.

### Pagination et qualité

- Le chemin de mesure des zones réservées utilise désormais des primitives DOM compatibles avec Chromium standard tout en conservant le comportement Obsidian.
- Le baseline historique sans notes reste inchangé.

## 2.7.0

### Carnets, Plan du Binder et mindmaps

- Les dossiers du manuscrit peuvent désormais disposer de leur **propre Carnet Canvas**, en plus du Carnet global du projet.
- Un Carnet de dossier conserve une identité stable lors des renommages et déplacements ; un dossier Recherche explicitement associé peut partager le même Carnet logique que son dossier du Classeur.
- Ajout du **Plan du Binder** dans le Carnet : la structure peut être préparée visuellement puis appliquée explicitement au Classeur après validation complète.
- Le Plan permet de créer et réorganiser feuillets et dossiers, d’indenter ou désindenter la structure et de modifier le titre court des feuillets existants sans renommer leur fichier Markdown.
- Les modifications du Plan restent un brouillon tant que **Appliquer au Binder** n’est pas utilisé ; aucun élément existant n’est supprimé silencieusement.
- Ajout des **mindmaps** natives au Canvas : enfants, frères, reparentage, repli des branches, orientations horizontale/verticale et réorganisation explicite.
- Le fonctionnement principal du Carnet, du Plan et des mindmaps reste disponible sans dépendre d’Advanced Canvas.

### Publication sémantique

- Ajout de **rôles sémantiques facultatifs** permettant d’identifier certaines parties du texte sans transformer le Markdown en format propriétaire.
- Ajout des **variantes**, **extractions** et **collections**, intégrées à la compilation et aux exports : le manuscrit source reste unique.

### Présentation

- Le même Markdown peut désormais alimenter une **Présentation 16:9** sans créer une seconde source.
- Ajout d’un moteur de rendu dédié, de thèmes, de mises en page, d’ajustements locaux et de la planification automatique des diapositives.
- Les notes de présentation restent séparées du contenu projeté ; les présentations peuvent être contrôlées dans un aperçu dédié et exportées en PDF.

### Projets transportables

- Ajout du format **`.feuil`** pour exporter un projet Feuillets dans une archive transportable.
- Un projet exporté peut être réimporté avec sa structure et les réglages pris en charge, sans format propriétaire pour les fichiers Markdown.

### Écriture, mise en page et export

- Correction de l’espacement des paragraphes dans l’éditeur Markdown et dans **Continu**.
- Ajout de primitives de mise en page documentaire et actualisation du modèle de document moderne.
- Les évolutions de publication restent intégrées au flux **Composition → Mise en page → Exporter**.

### Qualité et documentation

- Nettoyage des avertissements et erreurs ESLint/Obsidian et suppression de code devenu inutile.
- Documentation française et anglaise étendue pour les Carnets de dossier, le Plan du Binder, les mindmaps, la publication sémantique et la Présentation.
- Les instantanés et le comparateur sont davantage présentés comme un flux de réécriture non destructif : **instantané → réécriture → comparaison → restauration éventuelle d’un passage**.

### Publication sémantique et variantes

- Variantes, extractions et collections sont intégrées à la compilation et aux exports sans dupliquer la source Markdown.

## 2.6.0

### Écriture et réorganisation

- Ajout de **Réorganiser le texte** dans l’éditeur Markdown et dans **Continu** : les paragraphes peuvent être déplacés par glisser-déposer et une sélection contenue dans un même paragraphe peut être déplacée comme fragment.
- Les déplacements conservent le Markdown exact et constituent chacun une seule étape d’annulation.
- Dans Continu, la réorganisation reste limitée au feuillet source : un passage ne peut pas être déplacé accidentellement à travers une frontière de fichier.
- Les actions d’écriture sont regroupées dans les menus contextuels adaptés à chaque éditeur, sans barre d’écriture supplémentaire.

### Continu

- **Continu** prend désormais en charge les titres Markdown H1 à H6 avec un rendu cohérent avec l’éditeur.
- Son menu contextuel réunit Couper/Copier/Coller, notes de bas de page, **Annotation…**, capture d’idée et **Réorganiser le texte**.
- Les annotations de travail sont pleinement utilisables dans Continu tout en restant rattachées au vrai fichier Markdown source et hors du manuscrit.
- Undo/Redo reste propre au document Continu et les séparations entre feuillets demeurent protégées.
- Avant un export, les modifications encore en attente dans Continu sont enregistrées dans leurs fichiers sources ; l’export est interrompu si cette étape ne peut pas être sécurisée.

### Aperçu et performances

- L’**Aperçu** des grandes portées devient progressif : une première portion peut apparaître rapidement pendant que le document complet termine sa pagination.
- La pagination complète de l’Aperçu cède régulièrement la main à l’interface afin d’éviter les blocages sur les manuscrits volumineux.
- Les petites et moyennes portées conservent leur rendu direct.
- L’export reste toujours fondé sur la portée complète demandée et ne nécessite pas d’ouvrir l’Aperçu.

### Annotations et menus d’écriture

- Le flux des annotations est unifié autour de **Annotation…** dans Markdown et Continu.
- Une annotation existante peut être retrouvée depuis son passage ; les annotations imbriquées restent possibles lorsqu’une nouvelle sélection le justifie.
- Les annotations restent entièrement hors du Markdown et ne sont jamais exportées.
- Les notes de bas de page restent accessibles même lorsque l’environnement Obsidian ne fournit pas de sous-menu natif.

### Qualité, distribution et documentation

- Le bundle de production est désormais minifié afin de réduire sensiblement la taille distribuée, sans obfuscation ni changement du code source.
- Le workflow de release exécute désormais les deux lints avant les tests et le build.
- Suppression des éléments résiduels de l’ancienne barre d’écriture abandonnée.
- Documentation FR/EN mise à jour et nouvelle page **Découvrir Feuillets**, organisée autour des besoins réels de l’auteur et des fonctions faciles à manquer.

### Stabilisation de l’interface

- Avec Feuillets 2.6, l’architecture générale de l’interface est considérée comme **stabilisée**.
- Les prochaines évolutions privilégieront les corrections, l’ergonomie locale, les performances, la lisibilité et la découvrabilité plutôt que de nouvelles réorganisations globales.
- Un déplacement majeur de fonction ou une refonte de la géographie générale de Feuillets devra désormais répondre à un problème utilisateur démontré.

## 2.5.2

### Plan, Cartes et Couloirs

- Finalisation de **Plan** et **Cartes** comme surfaces d’organisation directement éditables.
- Édition en ligne améliorée des informations de structure, notamment dates, personnages et fils narratifs.
- Finalisation de la vue **Couloirs** pour suivre les fils du manuscrit avec une grammaire cohérente avec les autres vues d’organisation.
- Suppression de l’ancienne sous-vue narrative devenue redondante.

### Classeur et inspecteur

- Restauration de **Recherche** et **Versions** dans la double vue du Classeur.
- Restauration et amélioration des **statistiques** dans l’inspecteur, avec réglage d’affichage correspondant.
- Simplification de l’espace **Relecture** et meilleur alignement avec la grammaire visuelle de l’inspecteur.

### Compatibilité et maintenance

- Préservation des alias existants lors de l’écriture des propriétés YAML afin d’éviter leur normalisation destructive.
- Ajustement des statistiques de langage GitHub pour refléter le code applicatif TypeScript sans compter les tests JavaScript.

## 2.5.0

### Écriture et navigation

- Ajout du **mode Continu** : plusieurs feuillets deviennent un seul document réellement éditable, sans fichier composite ni multiplication d'onglets, avec sauvegarde dans les fichiers Markdown sources.
- Synchronisation de portée, navigation et corps de texte entre **Continu** et **Aperçu**.
- Simplification du **Classeur**, des **Cartes** et du **Plan** ; isolation d'un dossier, retour au projet, tri naturel de repli et retour à la ligne optionnel des colonnes longues du Plan.
- Restauration de la **double vue** historique du Classeur : structure des dossiers du Manuscrit à gauche, Classeur 2.5 inchangé à droite, avec un accès documentaire léger et non destructif au Coffre.

### Projet, propriétés et Recherche

- Réglages **propres au projet** pour objectifs, statuts, labels et tags favoris, avec repli compatible sur les réglages historiques.
- **Remappage des propriétés YAML** existantes pour synopsis, résumé, statut, POV, label, objectif, fil narratif, personnages et date, sans migration destructive.
- Les dossiers Recherche existants peuvent être associés à des feuillets/dossiers du Classeur et sont désormais visibles directement dans le panneau Recherche, y compris hors du projet ; leurs fichiers peuvent être ouverts dans un nouvel onglet ou côte à côte sans rendre ces dossiers administrables par Feuillets.
- Rationalisation de la structure des projets, de Recherche, Sources/Bibliographie, Ressources et chemins legacy.

### Annotations, relecture et versions

- Ajout des **annotations de travail** externes au Markdown : surlignage, édition, suppression et liste centralisée.
- Ajout de la **relecture collaborative native** par paquets `.feuillets` : portée feuillet/dossier/projet, copie de travail côté relecteur, notes ancrées, retours, analyse à trois états, décisions auteur, fils et plusieurs tours.
- Nouveau **comparateur** avec ajouts/suppressions/remplacements, détection de déplacements, repères `[…]`, restauration de passage, double-clic de recentrage, navigation précédent/suivant, modes **Changements / Versions** et défilement synchronisé optionnel.
- Révision DOCX déplacée sous **Relecture** et alignée avec la nouvelle grammaire de comparaison.

### Édition, mise en page et export

- Nouvel espace central **Édition** avec deux modes : **Composition** et **Mise en page** ; l'export devient une action de la barre et non un troisième onglet.
- Composition réorganisée autour du contenu du manuscrit, de la **Première page** unique, des pages liminaires, éléments générés, bibliographie, annexes et structure.
- Mise en page simplifiée en **Page / Corps de texte / Titres / Citation**.
- Nouveau modèle de **gabarits V2** partagé entre Aperçu et exports, avec gabarits personnalisés, import Ulysses et import de modèles Word.
- Pagination Preview/PDF fiabilisée, prise en charge des colonnes PDF et meilleure fidélité des styles.
- Export renforcé : résolution unique du nom de sortie, remplacement sûr des fichiers existants malgré les différences de casse sur macOS, gestion d'erreur couvrant la compilation.

### Import et compatibilité

- L'import Scrivener et l'import de plans conservent explicitement **l'ordre de la source** au lieu de dépendre du tri du coffre.
- Import Scrivener réaligné sur la structure canonique des projets Feuillets.
- Compatibilité conservée avec les projets et réglages historiques sans migration destructive automatique.

### Interface et qualité

- Panneau droit rationalisé en **Feuillet / Recherche / Journal / Projet / Relecture**.
- Documents éditoriaux et Édition intégrés comme surfaces centrales plutôt que vues imbriquées.
- Passe i18n FR/EN sur Mise en page, Première page et menus contextuels.
- Plus de 3 400 tests automatisés au moment du gel fonctionnel, avec build, lint et règles de revue Obsidian validés.

## 2.0.5

### Maintenance

- Suppression du dernier avertissement signalé par la Community Review Obsidian.

## 2.0.4

### Maintenance et conformité

- Suppression des derniers avertissements de la Community Review Obsidian.
- Remplacement des créations DOM signalées dans les services d’export.
- Suppression d’une assertion TypeScript redondante.
- Réduction des accès globaux au coffre sans limiter l’association de dossiers de Recherche externes au projet.
- Aucun changement fonctionnel des exports, de la revue DOCX ou du flux d’écriture.

## 2.0.3

### Maintenance et conformité

- Réduction des avertissements CSS de la Community Review Obsidian.
- Suppression des usages de `:has()`, `text-indent` et `!important`.
- Conservation du rendu typographique et des comportements existants.
- Retrait du réglage accessoire de masquage du sélecteur de coffre.

## 2.0.2

### Maintenance et conformité

- Suppression d’un accès au presse-papiers système devenu inutile.
- Suppression du code dynamique historique `new Function` provenant des polyfills embarqués par JSZip/docx.
- Aucune modification du comportement des exports EPUB/DOCX.

## 2.0.1

### Corrigé

- Description du plugin ajustée pour respecter les règles du répertoire communautaire.
- Corrections mineures de conformité à l’API Obsidian, sans changement du fonctionnement attendu.

## 2.0.0

### Écrire d’abord

- **Positionnement élargi** : Feuillets accompagne désormais aussi bien un article, une nouvelle ou un essai qu’un recueil, un projet non-fiction ou un roman.
- **Trois points de départ** : Fiction, Non-fiction et Libre. Le mode Libre démarre avec un seul texte, sans hiérarchie éditoriale imposée.
- **Dossiers existants** : un dossier Obsidian peut devenir un projet Feuillets sans déplacer, renommer ni restructurer son contenu personnel.

### Atelier et organisation

- **Inspecteur unifié** en cinq espaces : Feuillet, Recherche, Journal, Édition et Relecture.
- **Relecture native** : détection des répétitions rapprochées même sans module compagnon ; les fournisseurs linguistiques peuvent ajouter leurs propres signalements.
- **Cartes et Plan adaptés au type de projet** au premier démarrage, tout en laissant ensuite les choix de l’auteur prioritaires.
- **Classeur et compilation** fiabilisés pour les fichiers, dossiers, sélections et déplacements vers la racine.
- **Édition** regroupe les documents éditoriaux, la révision DOCX et l’intégration facultative avec Courrier.

### Structure Feuillets 2

- **Nouvel espace auxiliaire canonique `_Feuillets`** pour Recherche, Ressources, Edition, Journal, Snapshots, Backups et Sortie.
- **Compatibilité conservée avec les anciens projets** : les anciens chemins restent reconnus lorsqu’ils existent, sans migration, déplacement ou renommage automatique.
- **Recherche et Chronologie** utilisent désormais les résolveurs V2 et ne recréent plus de nouveaux chemins legacy.
- **Sauvegardes et instantanés** respectent la racine réelle du projet et excluent leurs propres destinations.

### Composition, export et qualité

- **Exports natifs** Markdown compilé, DOCX, EPUB, ODT et PDF, sans Pandoc.
- **Flux éditorial DOCX** renforcé, y compris la préparation facultative d’une soumission vers Courrier.
- **Documentation FR/EN** réalignée sur l’architecture et l’interface Feuillets 2.
- **Validation de release** : plus de 2 000 tests automatisés, typecheck, build, lint général et lint Obsidian.

## 1.7.2

### Maintenance

- **Publication indépendante de Feuillets-Grammalecte** : le compagnon est désormais maintenu dans son propre dépôt, sans modification du runtime ni de l'API de Feuillets.
- **Validation de release** : typecheck, lint, revue Obsidian, tests et build vérifiés avant publication.

## 1.7.1

### Refonte de sécurité et conformité Obsidian

- **Suppression de l'intégration Pandoc** : Retrait complet du moteur Pandoc et de ses dépendances systèmes (`child_process`, détection de binaires sur disque). Les exports natifs (DOCX, PDF, ODT, EPUB, Markdown) fonctionnent en totale autonomie.
- **Suppression des accès privilèges sur disque (`fs`)** : Conversion de l'ensemble des lectures de fichiers externes vers des API Web standard (`File`, `FileList`, `JSZip`, `webkitGetAsEntry`).
- **Import DOCX via API Web File** : Sélection et lecture binaire en mémoire du fichier `.docx` sans écriture intermédiaire ni dépendance Node.js.
- **Import Scrivener hybride (ZIP & Glisser-déposer)** : Prise en charge des projets Scrivener sous forme d'archives `.zip` et par glisser-déposer direct du paquet `.scriv` via l'API Web `webkitGetAsEntry()`.
- **Corrections de conformité Obsidian** : Suppression de `localStorage`, remplacement des accès `window` par les API Obsidian dédiées, et éradication des risques d'exécution de code privilégié.

## 1.7.0

### Ajouté et amélioré

- **Modernisation des réglages** : Nouvelle interface de paramètres structurée par catégories et onglets pour une navigation plus fluide et intuitive.
- **Amélioration de la vue Aperçu (PreviewView) et synchronisation** : Expérience de relecture enrichie, suivi et synchronisation du défilement optimisés entre l'éditeur et l'aperçu.
- **Stabilisation des exports natifs** : Prise en charge fiabilisée et harmonisée des exports manuscrits en formats DOCX, PDF, ODT, EPUB et Markdown.
- **Amélioration de la compatibilité desktop/mobile** : Isolation stricte et chargement paresseux des modules Node (`vm`, `zlib`) pour une exécution sans erreur sur les appareils mobiles.
- **Mise à jour du compagnon Feuillets-Grammalecte** : Améliorations de l'adaptateur Grammalecte 2.2.0 et des garde-fous de plateforme.
- **Corrections et couverture de tests** : Ajout de nombreuses suites de tests automatisées (export EPUB, onglets de réglages, synchronisation) et corrections d'incompatibilités d'API.

## 1.6.0

### Ajouté et amélioré

- **Nouvelle API publique de greffons d'analyse** : Feuillets expose une interface générique (`TextAnalysisRegistry`, accessible via `app.plugins.plugins["feuillets"].api`) permettant aux plugins compagnons tiers d'enregistrer leurs moteurs d'analyse linguistique de façon modulaire.
- **Compatibilité complète avec Feuillets Grammalecte** : Prise en charge du compagnon local `Feuillets Grammalecte 1.0.0` pour la correction orthographique, grammaticale et l'analyse linguistique avancée.
- **Amélioration de la vue Relecture** :
  - Épuration des cartes de signalement (catégorie, règle, extrait, masquage du chemin pour le feuillet courant et affichage discret pour le roman).
  - Soulignements dans l'éditeur Markdown (rouge pour l'orthographe, bleu pour la grammaire).
  - Menu contextuel unifié (clic droit sur carte ou dans l'éditeur) proposant les suggestions de remplacement, l'ignorance d'occurrence (session) et l'apprentissage de mots (orthographe).
- **Analyse automatique temporisée (Debounce)** :
  - Relance automatique de l'analyse du feuillet courant 1 seconde après l'arrêt de la frappe lorsque l'onglet Relecture est ouvert.
  - Conservation automatique du focus éditeur et exclusion de l'analyse automatique sur le roman complet pour préserver les performances.
- **Corrections d'offsets, de remplacement et de focus** :
  - Remplacement exact des mots fautifs sans concaténation avec l'ancien mot.
  - Repositionnement automatique du curseur après le mot corrigé.
  - Conversion stricte des offsets avec compensation du frontmatter et des sélections.
- **Améliorations du masquage Markdown** :
  - Masquage des titres, puces, marqueurs d'emphase, code, LaTeX et liens à longueur strictement constante.
  - Préservation intégrale des apostrophes, tirets de mots composés et caractères accentués.

## 1.5.0

### Retiré

- **Correction grammaticale.** Feuillets n'intègre plus de correcteur et n'en télécharge aucun. Les moteurs Grammalecte et Harper (jusqu'à 26 Mo téléchargés puis exécutés après installation) et LanguageTool (qui envoyait le texte du manuscrit à un service distant) sont supprimés, ainsi que l'onglet Grammaire, le soulignement des fautes, les mots appris et les commandes de vérification. Pour l'orthographe et la grammaire, installe un greffon dédié depuis la galerie communautaire d'Obsidian.
- **Rubriques « Vocabulaire » du panneau Analyse** (lemmes favoris, richesse lexicale, voix passive, adverbes en -ment). Elles reposaient sur un moteur morphologique exclusivement français ; Feuillets ne dépend plus d'aucune langue en particulier.

### Sécurité

- **Plus aucune exécution de code dynamique** : ni `eval`, ni `new Function`, ni `vm`, ni WebAssembly.
- **Plus aucun code téléchargé puis exécuté.** Tout ce que Feuillets exécute est contenu dans la release et déterminé au moment du build.
- **Plus aucune requête réseau.** Le greffon ne contacte plus aucun serveur.
- Suppression du téléchargeur d'archives, qui ne vérifiait pas l'intégrité de ce qu'il extrayait et n'était pas protégé contre le zip-slip.
- Plus aucun code tiers n'est redistribué dans la release en dehors des bibliothèques npm.

### Conservé

- Le panneau Analyse garde tous les outils indépendants de la langue : répétitions, équilibre des chapitres, ratio de dialogue, courbe narrative, tableau de bord. Ils fonctionnent sur toute langue en écriture latine.
- `main.js` passe de 2,4 à 2,1 Mo.

### Migration

- Les réglages de correction devenus inutiles sont retirés de `data.json` au premier démarrage, et les moteurs téléchargés par les versions antérieures sont supprimés du dossier du greffon. Les mots appris ne sont pas effacés.

## 1.4.4

### Corrigé et amélioré

- Nettoyage et modernisation progressive pour la revue Obsidian.
- Réduction des avertissements de typage et d'API.
- Compatibilité maintenue avec Obsidian 1.7.2.
- Amélioration des tests automatisés.
- Restauration et stabilisation de l'export PDF.
- Nettoyage CSS prudent.
- Aucun changement volontaire du format des projets existants.

## 1.4.3

### Modifié & Corrigé

- **Qualité du code & Revue Obsidian** :
  - Réduction importante des alertes de typage Obsidian.
  - Amélioration des types CodeMirror et des données externes.
  - Corrections sûres autour des sauvegardes, du frontmatter, des citations, du XML, du DOCX et de la recherche.
  - Remplacement de plusieurs API ou usages dépréciés simples.
  - Aucun changement fonctionnel intentionnel.

## 1.4.2

### Corrigé

- **Qualité du code** : reformulation d'un commentaire d'exception dans le correcteur Harper, qui était accidentellement interprété comme une directive ESLint mal formée (règle `eslint-comments/require-description`).

## 1.3.6

### Modifié

- **Qualité du code** : ajout de contrats JSDoc aux frontières du plugin, aux services de structure et de frontmatter, ainsi qu'aux utilitaires de texte et de notes. Les règles `no-unsafe-*` sont désormais ciblées sur ces modules déjà typés, tout en étant neutralisées dans les couches UI Obsidian dynamiques où elles ne produisaient pas de signal exploitable.

## 1.3.5

### Corrigé

- **Réglages** : remplacement de l'affectation directe de style par l'API Obsidian `setCssProps`, afin de respecter la règle de revue `obsidianmd/no-static-styles-assignment`.

## 1.3.4

### Corrigé

- **Réglages** : Réécriture de la méthode d'organisation des panneaux. L'approche précédente (déplacement de nœuds DOM actifs + toggleVisibility) causait des panneaux vides sur certaines versions d'Obsidian. La nouvelle approche classe d'abord les nœuds, vide le conteneur, puis reconstruit proprement — garantissant que tous les onglets affichent bien leur contenu.

## 1.3.3

### Corrigé

- **Réglages** : Toutes les sous-sections des panneaux de réglages (Numérotation, Statuts & Labels, Objectifs, Historique, Apparence, Typographie, Mode concentration, Interface sobre, Fusion de scènes, Panneau Cartes, Panneaux au démarrage, Vues actives, Binder, Panneau Notes, Correcteur grammatical, Compilation, Préréglages de compilation, Export) s'affichaient vides car elles étaient repliées par défaut. Elles sont désormais toutes ouvertes à l'ouverture du panneau de réglages.

## 1.3.2

### Modifié & Corrigé

- **Revue Obsidian** : Correction finale des faux-positifs de linting (no-undef pour require, no-misleading-character-class).
- **Typage** : Initialisation du typage JSDoc sur `constants.js` et `main.js` pour éliminer les alertes TypeScript sous-jacentes.

## 1.3.1

### Modifié & Corrigé

- **Hygiène du code & revue Obsidian** : Harmonisation et documentation explicite de tous les blocs `catch` du projet. Nettoyage des variables inutilisées et suppression des avertissements de linter. Passage à 0 erreur au test de revue officiel `eslint-plugin-obsidianmd`.
- **Correcteur LanguageTool** : Passage au transport `requestUrl` natif d'Obsidian afin de contourner les politiques CORS sur les serveurs LanguageTool locaux (`http://localhost:8081`).

## 1.3.0

### Modifié

- **Le bundle publié n'est plus minifié.** `main.js` passe de 1,5 à 2,4 Mo,
  mais devient lisible et vérifiable ligne à ligne — ce que la revue
  d'Obsidian valorise explicitement (son contrôle « Code obfuscation »
  avait déjà signalé le plugin). Effet mesuré sur l'analyse automatique du
  fichier publié : **3 184 → 1 241 remarques, soit −61 %**, la minification
  produisant à elle seule des milliers de motifs que les règles signalent
  légitimement. Aucun impact sur les performances à l'exécution : c'est un
  téléchargement unique.

### Corrigé

- **Fenêtres détachées** : 37 appels à `setTimeout` / `clearTimeout` /
  `requestAnimationFrame` passent par `window.…`. Sans ça, une vue ouverte
  dans une fenêtre séparée s'appuyait sur les minuteries de la fenêtre
  principale — source de comportements erratiques (rendus différés qui ne
  partent jamais, anti-rebond qui ne se réarme pas).
- Ajout d'un guide de contribution (`CONTRIBUTING.md`), qui consigne les
  conventions imposées par la revue d'Obsidian : pas de style en ligne,
  pas d'`innerHTML`, pas d'élément `<style>`, minuteries via `window`,
  modules Node derrière un garde `Platform`.

### Non modifié, volontairement

- Les 4 avertissements « `@codemirror/state` should be listed in the
  project's dependencies » restent en l'état. Ces paquets sont marqués
  `external` dans la configuration esbuild : ils sont **fournis par
  Obsidian à l'exécution**, jamais embarqués dans le bundle — les déclarer
  en dépendance serait donc faux. Les ajouter casse d'ailleurs
  l'installation : `obsidian` les épingle en version exacte comme
  `peerDependencies`, et `eslint-plugin-obsidianmd` embarque une autre
  version d'`obsidian` qui en épingle une autre, ce qui rend `npm ci`
  insoluble.
- Les 21 avertissements « Do not import Node.js built-in module » restent
  en l'état : ces `require("fs")` / `require("path")` sont déjà protégés,
  soit par `Platform.isMobile` (les correcteurs grammaticaux ne sont même
  pas instanciés sur mobile), soit par un `try/catch` qui affiche un
  message à l'utilisateur. La règle ne peut pas voir ces gardes ; il n'y a
  rien à corriger, seulement un compteur à ne pas faire baisser
  artificiellement.

## 1.2.10

### Corrigé

- Dernière écriture `innerHTML` retirée (section des notes de bas de page
  de l'export PDF). Le contenu d'une note est du HTML issu du rendu
  Markdown d'Obsidian : il est désormais analysé dans un document inerte
  (`DOMParser`, qui n'exécute ni script ni gestionnaire d'événement et ne
  touche pas au document courant), puis ses nœuds sont déplacés dans le
  `<li>`. La liste elle-même est construite avec l'API DOM. L'export EPUB
  continue d'utiliser la chaîne HTML, ce qui est légitime : il écrit un
  fichier, il ne manipule pas le DOM de l'application.

## 1.2.9

### Modifié

- **Les 106 styles posés en ligne (`element.style.x = "…"`) passent dans
  `styles.css`.** Ils sont désormais surchargeables par un thème, ne sont
  plus dupliqués d'un fichier à l'autre, et le rendu ne change pas : les
  valeurs sont reprises à l'identique. Les bascules d'affichage utilisent
  l'API officielle (`show()` / `hide()` / `toggleVisibility()`) plutôt que
  d'écrire `display` à la main.
- Deux cas méritaient mieux qu'un simple déplacement :
  - Les pastilles de dossier du panneau Notes recevaient un
    `style.cssText` entièrement en `!important`, qui écrasait les règles
    `.feuillets-notes-folder-links` / `.feuillets-notes-folder-link`
    existantes — celles-ci n'étaient donc jamais appliquées. Les valeurs
    réellement rendues ont été reportées dans ces règles (le fond gris et
    la couleur du texte restent codés en dur : ils gagneraient à passer
    sur les variables de thème, c'est noté pour plus tard).
  - L'accueil du Binder (aucun projet ouvert) construisait ses cartes
    entièrement en styles en ligne alors que les éléments portaient déjà
    les classes `feuillets-project-hub` / `feuillets-hub-card` : ces
    classes ont simplement récupéré leurs propriétés.
- Les zones de texte qui s'ajustent à leur contenu retirent maintenant
  l'override en ligne (`style.removeProperty("height")`) avant de mesurer,
  la hauteur `auto` vivant dans la classe `.feuillets-autosize` — même
  résultat, sans style statique en JavaScript.

## 1.2.8

### Corrigé

- **Le CSS des modèles d'export ne repeint plus toute l'interface.** Les
  aperçus de mise en page injectaient le CSS du modèle dans un `<style>`
  ajouté au DOM d'Obsidian ; ses règles `body { … }` (police, taille,
  interlignage, marges) s'appliquaient donc au `<body>` de l'application
  elle-même tant que la modale restait ouverte. L'aperçu vit désormais
  dans une iframe `sandbox` isolée : le rendu ne déborde plus, et il est
  au passage plus fidèle au fichier exporté puisqu'il n'hérite plus du
  thème d'Obsidian.
- Les 21 « titres » de sections des réglages n'en étaient pas : ces `h3`
  servaient uniquement de marqueurs, lus puis retirés du DOM par
  `organizeSections()`, leur texte devenant le résumé d'un repli. Ils
  deviennent des `div` porteurs d'une classe — sémantiquement juste, et
  conforme à l'ESLint officiel d'Obsidian qui réserve les titres à
  `new Setting().setHeading()`. Le titre « Feuillets » de l'en-tête passe
  lui aussi en `div` : son apparence est entièrement définie par
  `.feuillets-settings-title`, rien n'y dépendait des styles par défaut
  d'un `h2`.
- Contenus de démonstration des aperçus construits avec l'API DOM au lieu
  d'`innerHTML`.

### Connu

- Une écriture `innerHTML` subsiste (`services/export-pdf.js`, section des
  notes de bas de page) : le HTML des notes est nettoyé par expressions
  régulières sur la chaîne sérialisée. S'en passer demande de faire
  circuler des nœuds DOM dans toute la chaîne de rendu — un changement
  plus profond, à faire délibérément.

## 1.2.7

### Corrigé

- 140 des erreurs « Uses Obsidian APIs newer than the declared
  `minAppVersion` » du tableau de bord tenaient toutes à une seule chose :
  Obsidian 1.13.0 a documenté `Plugin.settings?: unknown` dans son API, et
  l'analyseur résolvait chaque `this.settings` du plugin vers ce membre
  marqué `@since 1.13.0`. Aucune incompatibilité réelle — c'est une
  déclaration de type, sans effet à l'exécution, et y affecter les réglages
  est précisément l'usage documenté (une simple propriété d'instance sur
  les versions antérieures). `FeuilletsPlugin` déclare désormais
  explicitement sa propriété `settings` typée, comme le demande la doc
  d'Obsidian. `minAppVersion` reste donc à 1.7.2 : rien ne justifiait
  d'exclure les utilisateurs des versions 1.7.2 à 1.12.x.

## 1.2.6

### Corrigé

- **Vraie cause, enfin identifiée, des échecs à répétition du contrôle
  « Source code » du tableau de bord d'Obsidian** — reproduite localement
  en installant leur propre outil (`eslint-plugin-obsidianmd`) : leur
  règle `obsidianmd/no-sample-code` plante avec un `TypeError` sur
  `window.setInterval(() => f(), …)`. Elle lit
  `callback.body.callee?.property.type` sans `?.` sur `property`, qui vaut
  `undefined` dès que la fonction fléchée appelle un identifiant simple.
  Ce plantage interrompait toute l'analyse — d'où le message d'erreur
  générique, sans jamais aucun fichier ni ligne cité. `registerAutoBackup`
  passe désormais `tick` par référence (strictement équivalent, et forme
  plus idiomatique) au lieu de l'envelopper dans une fonction fléchée.
- Retiré `.eslintignore` (format hérité, désormais redondant avec
  `ignores` dans `eslint.config.mjs` — il déclenchait un avertissement de
  dépréciation à chaque analyse) et `.eslintrc.json` (ajouté en 1.2.3 sur
  l'hypothèse, désormais réfutée, d'un scanner sous ESLint 8 ; le support
  d'eslintrc a de toute façon été supprimé dans ESLint 10). La
  configuration flat `eslint.config.mjs` est la seule source de vérité.

## 1.2.5

### Corrigé

- Cause probable, enfin trouvée, des échecs répétés du contrôle « Source
  code » du scanner d'Obsidian : `eslint.config.mjs` importait le paquet
  npm `globals`. Si le scanner clone le dépôt et lance ESLint sans lancer
  `npm install` au préalable, cet `import` échoue au chargement même de la
  configuration (`ERR_MODULE_NOT_FOUND`) — avant d'avoir ouvert le moindre
  fichier source, ce qui correspond exactement à l'erreur générique et
  sans fichier/ligne observée à chaque fois. Remplacé par une liste de
  globals écrite à la main (aucune dépendance externe dans la config
  ESLint désormais) ; `no-undef` passé de `error` à `warn` puisque cette
  liste manuelle est nécessairement moins exhaustive que celle du paquet.
  Dépendance `globals` retirée de `package.json`.

## 1.2.4

### Corrigé

- Retiré `/Candide - Voltaire/` du suivi git (reste sur le disque local,
  mais ne doit jamais avoir été commité) — un vault de test/démo, pas du
  code du plugin.
- Réconcilié la configuration ESLint : `eslint.config.mjs` (paquet
  `globals`, couvre aussi `scripts/`/`test/`/`esbuild.config.mjs`) est
  désormais la seule config flat active — `eslint.config.js` supprimé pour
  éviter que les deux coexistent silencieusement. `.eslintrc.json` a
  retrouvé son `root: true`. Le script `lint` lance maintenant vraiment
  ESLint (il ne relançait que la vérification de types).

## 1.2.3

### Corrigé

- Ajout de `.eslintrc.json` en plus de `eslint.config.js` : le scanner
  d'analyse statique d'Obsidian semble utiliser une version d'ESLint
  antérieure à la 9 (qui ne cherche que `.eslintrc.*`, pas le format flat
  config `eslint.config.js` introduit en v9) — vérifié localement avec
  ESLint 8 et 10, les deux trouvent maintenant une configuration valide.

## 1.2.2

### Corrigé

- Retiré une branche de code morte (jamais atteinte dans Electron) présente
  dans `docx` et `jszip` : un vieux polyfill IE6-8 créait un élément
  `<script>` vide uniquement pour exploiter son événement
  `onreadystatechange` comme astuce de minuterie — jamais de `src` assigné,
  aucun chargement de code externe. Patché via un script `postinstall`
  (`scripts/patch-script-polyfills.mjs`) pour ne plus déclencher les
  scanners de sécurité qui détectent la création dynamique de `<script>`
  sans distinguer ce cas mort du vrai risque.
- CI/CD : ajout de workflows GitHub Actions (build + tests sur chaque push,
  build + tests + attestations de provenance + release automatique sur
  chaque tag).

## 1.2.1

### Corrigé

- `minAppVersion` relevé de 1.4.0 à 1.7.2 : plusieurs propriétés CSS déjà
  utilisées (`scrollbar-width`, `:has()`, `text-decoration-color`) sont
  plus récentes que le Chromium embarqué dans Obsidian 1.4.x — le déclarer
  correctement évite un rendu dégradé chez qui serait resté sur une
  version aussi ancienne, plutôt que de réécrire ces règles.
- Ajout de `eslint.config.js` (ESLint 9+ refuse de tourner sans fichier de
  configuration présent).

## 1.2.0

### Ajouté

- **Correction grammaticale anglaise, via [Harper](https://writewithharper.com).**
  S'ajoute à Grammalecte (français) : les deux moteurs tournent 100% en
  local, choisis automatiquement selon la langue active, sans dépendance à
  un service tiers.
- **Téléchargement à la demande des moteurs locaux.** Les dictionnaires/
  binaires de Grammalecte et Harper (~9 Mo / ~17 Mo) ne sont plus embarqués
  dans le plugin — un bouton dédié par langue dans les réglages les
  télécharge une seule fois depuis les releases publiques de
  [`Sargon01/feuillets-assets`](https://github.com/Sargon01/feuillets-assets),
  mis en cache sur disque ensuite. Chaque langue se télécharge
  indépendamment.
- **Gestion des mots appris / fautes ignorées** via une modale dédiée
  (filtre de recherche, suppression individuelle, tout effacer), à la place
  d'une liste illimitée directement dans les réglages. Ces données sont
  stockées à part (`resources/grammar-user-data.json`), plus dans
  `data.json`.
- **Nouvel onglet de réglages « Interface »** — regroupe Apparence (langue
  de l'interface, taille de police, échelle, hauteur de ligne, largeur de
  texte, police, couleur d'accent), Mode concentration, et une nouvelle
  section **Interface épurée** : masquer les propriétés (YAML)/le titre du
  feuillet/la barre d'onglet/le ruban entier/le sélecteur de coffre, fonds
  transparents (panneaux latéraux et bande d'onglets), estomper les icônes
  d'action des onglets et les onglets latéraux non actifs. Un bouton
  « Valeurs suggérées » pré-remplit ces réglages sans rien masquer ni
  verrouiller. La plupart de ce qui nécessitait un thème/des plugins tiers
  (voir [`SETUP-INTERFACE.md`](./docs/SETUP-INTERFACE.md)) est donc désormais
  natif.
- Onglets de réglages réorganisés : Numérotation en position 2 dans Projet
  (juste après Dossier & Gestion des projets), Tags favoris déplacés vers
  Projet (avec Statuts & Labels), Correction grammaticale et
  Tableau/Panneaux latéraux fusionnés/renommés en onglets propres
  (« Correcteur », « Panneaux »).
- En-tête des réglages : titre agrandi, slogan, liens GitHub/README/
  Fonctionnalités.

### Corrigé

- Le texte n'était jamais vérifié dans la langue réellement active : le
  code lisait un réglage inexistant (`settings.locale`) au lieu de la
  langue d'interface effective.
- L'en-tête des réglages (titre/slogan/liens) et la langue d'interface
  étaient aspirés dans l'onglet « Projet » au lieu de rester fixes
  au-dessus de la barre d'onglets.
- Trois interrupteurs « révélé(e) au survol » (bande d'onglets, ruban,
  binder) ont été essayés puis retirés : trop instables (chevauchement
  avec les boutons de fenêtre macOS, survol peu fiable) et redondants avec
  les gestes tactiles déjà en place pour le binder.

## 1.1.0

### Ajouté

- **Statuts entièrement personnalisables** (nom + couleur), au même titre
  que les labels — plus de liste figée ni de couleur déterminée par la
  position dans la liste. Migration automatique des anciens statuts
  personnalisés.
- **Première étape d'internationalisation : vocabulaire frontmatter en
  anglais.** Les clés YAML des fiches (scènes, personnages, lieux,
  sources…) passent en anglais — `title`, `short_title`, `subtitle`,
  `order`, `status`, `goal`, `summary`, `thread`, `characters`, `author`,
  `publisher`, `pace`, `role`, `end_date`, `birth`, `death`, `compile`.
  Les anciennes clés françaises (`titre`, `statut`, `ordre`, `resume`,
  `objectif`, `fil`, `personnages`, `auteur`, `rythme`, `editeur`/`edition`,
  `sous_titre`, `arc_secondaire`, `fonction`, `date_fin`, `naissance`,
  `mort`, `nom`, `prénom`, `compiler`) restent lues indéfiniment en repli
  sur toute fiche déjà écrite — **aucun fichier existant n'est réécrit de
  force.** Seules les nouvelles fiches et les nouvelles écritures (via
  l'éditeur, les menus, les imports Scrivener/plan) utilisent les clés
  anglaises. Concerne aussi les colonnes du Plan et le contenu affiché sur
  les tuiles (`resume`→`summary`, `compiler`→`compile` dans les réglages,
  migrés automatiquement).
- **Interface entièrement bilingue (français/anglais).** Nouveau mécanisme
  `src/i18n/` (dictionnaire plat `t(clé, paramètres)`, détection automatique
  de la langue d'Obsidian, réglage de substitution `language` —
  Automatique/Français/English). Traduction complète : tous les panneaux
  (Binder, Cartes/Plan, Notes, Propriétés, Recherche, Projet & export,
  Journal, Analyse, Révision .docx, Correcteur grammatical, Chercher et
  remplacer), l'intégralité de l'onglet Réglages, toutes les commandes et
  notifications de `main.js`, et toutes les modales (import Scrivener,
  mise en page/export, gestion de projets, comparaison de snapshots, etc.).
  Les identifiants internes (clés frontmatter, valeurs de réglages stockées,
  rôles de la page de titre) ne sont jamais traduits — seul le texte affiché
  à l'écran change avec la langue.
- **Deuxième étape d'internationalisation : noms de dossiers en anglais.**
  Les nouveaux projets créent désormais `Research` (Recherche), `Resources`
  (Ressources) et ses sous-dossiers `Assets`/`Layouts` (Visuels/Modèles), et
  les catégories de recherche `Characters`/`Places`/`Glossary`/`Events`/
  `Bibliography` (Personnages/Lieux/Glossaire/Événements/Bibliographie).
  Comme pour le frontmatter : **aucun dossier existant n'est renommé de
  force** — l'ancien nom français reste détecté indéfiniment (voir
  `getResourcesRoot`/`getResearchRoot` dans `services/folder-structure.js`
  et `services/research.js`, `LEGACY_RESEARCH_LABELS` dans
  `utils/project-modes.js`). `Front`, `Snapshots`, `Journal` (déjà
  configurable) et le sous-dossier `Templates` n'ont pas changé — déjà
  anglais ou déjà neutres.

### Corrigé

- `workspace.activeLeaf` (API dépréciée par Obsidian) retiré de
  `getActiveFileSafe` — remplacé par `getMostRecentLeaf()`.
- Description du manifeste en anglais (texte affiché dans le catalogue
  Community Plugins quelle que soit la langue de l'interface).
- Un statut personnalisé au-delà des 5 par défaut n'avait aucune couleur
  définie.

## 1.0.1

### Corrigé

- **Glisser-déposer vers un dossier vide** (ex. `Front`) : aucune cible de
  dépôt n'existait pour un dossier sans le moindre feuillet — ajout d'une
  zone de dépôt de secours sur le message "Aucun feuillet…".
- **Glisser-déposer entre enfants directs du même dossier** : déposer un
  feuillet sur un dossier frère (même parent, ex. tous deux à la racine du
  projet) ne faisait que réordonner les frères au lieu de déplacer le
  feuillet dedans.
- **Réorganisation de dossiers entre eux** (Cartes, Plan) : la correction
  précédente avait involontairement cassé le réordonnancement de deux
  dossiers frères (interprété comme un emboîtement) — limité désormais aux
  fichiers déposés sur un dossier.
- **Vue Plan (outline)** : les dossiers n'avaient ni repli/dépli, ni aucun
  écouteur de glisser-déposer.
- **Vue Cartes, mode "Tout le manuscrit"** : les en-têtes de dossier
  n'étaient pas repliables de façon fiable (pas de retour visuel) et pas
  du tout déplaçables.
- **Navigation clavier (flèches ↑/↓) dans le Binder** : ne fonctionnait pas
  après un simple clic sur une fiche (le focus quittait le Binder vers
  l'éditeur) ; ne faisait pas suivre le dossier sélectionné quand la fiche
  voisine appartenait à un autre dossier ; pouvait être intercepté par des
  plugins tiers basés sur React (ex. Notebook Navigator) qui posent leurs
  propres écouteurs en phase de capture.
- **Gestes de balayage trackpad** : le réglage annonçait "trackpad /
  tactile" mais seul le tactile (écran tactile) était réellement câblé —
  un trackpad n'envoie jamais d'événements tactiles. Ajout du support
  `wheel` pour trackpad, avec les mêmes soucis de priorité face aux
  plugins React que la navigation clavier, plus un bug de capture figée de
  `leftSplit`/`rightSplit` avant que la mise en page d'Obsidian soit prête
  (rendait le geste inopérant même une fois câblé).
- **Volet droit** : aucun geste ne l'ouvrait/fermait — seul le volet gauche
  (Binder) était géré. Ajout d'une bascule ouvert/fermé symétrique.
- **Dossier "vide" en apparence** : déplacer un feuillet dans un dossier
  qui finit par porter exactement le même nom que ce feuillet le
  transforme silencieusement en note de dossier (convention volontaire,
  voir `folder-notes.js`) — le feuillet n'apparaissait plus nulle part sans
  explication. Une notification prévient désormais explicitement.

### Modifié

- Seuil de déclenchement du geste trackpad abaissé pour une réaction plus
  rapide (moins de distance de glissement nécessaire).
