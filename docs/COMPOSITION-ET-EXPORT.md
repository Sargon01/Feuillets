# Composition et export

> **Français** · [English](COMPOSITION-AND-EXPORT.md) · [Index](README.md)

## Écrire n’est pas mettre en page

Feuillets sépare l’apparence confortable de l’éditeur de la composition du document destiné à être lu, imprimé ou envoyé.

## Composer un document existant

Partez d’un texte révisé, d’une couverture ou d’une illustration et d’une page de titre. Si le projet contient plusieurs ouvrages, ouvrez celui que vous voulez composer et vérifiez la portée affichée dans **Édition**.

1. Choisissez le feuillet, dossier, la sélection, l’ouvrage ou le projet selon la sortie.
2. Dans **Composition**, incluez la page de titre, les liminaires, tables, bibliographie et annexes nécessaires.
3. Choisissez un gabarit dans **Mise en page** et vérifiez les polices du corps et des titres. Importez au besoin les réglages pris en charge d’un modèle Word ou d’un style Ulysses.
4. Ouvrez l’**Aperçu** pour ajuster la page de titre et contrôler les sauts, lettrines et le placement de l’image avec sa légende.
5. Vérifiez les renvois, notes, cadrage de couverture et numérotation qui dépendent de la portée choisie.
6. Exportez et ouvrez le fichier dans son lecteur de destination. Pour transférer l’environnement de travail et les ressources prises en charge, utilisez [`.feuil`](PROJET-PORTABLE-FEUIL.md). [Parité des sorties](COMPATIBILITE-ET-LIMITES.md#sorties-de-composition)

## Dossier éditorial et soumissions

Pour une première soumission, suivez le [parcours guidé](SOUMISSIONS-EDITORIALES.md) depuis le manuscrit jusqu’au suivi.

Dans le Classeur, ouvrez **Dossier éditorial** avec l’icône de dossier et roue dentée. Ouvrez une note dans l’éditeur central. **Composition** et **Mise en page**, à droite, s’appliquent à cette note. Ses réglages sont indépendants de ceux du manuscrit et des autres notes.

Choisissez pour chaque note son propre gabarit et ses réglages dans Édition. Feuillets seul peut composer, enregistrer et dupliquer une configuration, produire les pièces. [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) ou ultérieur, une fois activé, prend en charge le formulaire, la lettre créée à partir du modèle Markdown et le suivi des soumissions. Une version plus ancienne peut proposer le sélecteur de pièces individuel. Le parcours à partir d’une lettre existante exige la prise en charge de sa copie par Courrier. Les fichiers sont à transmettre vous-même.

1. Cliquez sur **Composer le dossier**. Cochez les documents, placez-les dans l’ordre souhaité et choisissez **PDF composite**, **PDF séparés** ou **DOCX séparés**. Le manuscrit ou un extrait ainsi que l’en-tête auteur et titre sont facultatifs. Enregistrez la configuration pour la retrouver, la modifier ou la dupliquer.
2. Utilisez **Aperçu** pour les sorties de travail. La première sortie enregistrée crée le dossier de travail. Changez le nom du fichier pour conserver les deux sorties, ou confirmez son remplacement. Un DOCX existant est copié comme pièce séparée.
3. Avec Courrier actif, utilisez **Préparer une soumission** selon l’un de ces parcours.

   - **Depuis la lettre générique.** Activez **Modèle de lettre**. Courrier reprend le texte du modèle du projet dans une nouvelle lettre à personnaliser pour le destinataire choisi.
   - **Depuis une lettre Courrier existante.** Sélectionnez-la dans la liste des documents. Courrier conserve la mise en page et préremplit le destinataire. La confirmation crée une copie indépendante. La lettre source reste disponible pour d’autres envois. Une lettre déjà suivie ouvre sa fiche existante.
   - **Sans lettre.** Désactivez **Modèle de lettre**, ne sélectionnez aucune lettre Courrier et ajoutez les documents voulus. Courrier crée une fiche de suivi pour le destinataire ou le portail.

4. Dans **Suivi des soumissions**, cliquez sur le destinataire pour ouvrir sa fiche. Le menu donne accès à **Aperçu et export**, au dossier à envoyer et à la version archivée. Pour produire un PDF sur ordinateur, choisissez **Imprimer ou enregistrer en PDF**. Dans le dialogue natif, choisissez vous-même le nom et la destination affichés. Feuillets détecte le fichier enregistré directement dans **Dossier à envoyer**. **Intégrer un PDF** permet de sélectionner un fichier enregistré ailleurs.
5. Après transmission des fichiers, choisissez **Marquer comme envoyée**. Courrier vérifie et copie le dossier dans **Versions envoyées**, puis enregistre la date d’envoi et la relance. **Dupliquer la soumission** réutilise la configuration pour un autre destinataire.

Annuler le formulaire Courrier ramène au compositeur. Annuler le dialogue d’impression laisse le fichier en attente. Le dialogue natif contrôle l’enregistrement, la destination et les options d’impression. Pour un dossier composite, vérifiez les tailles et marges des différentes parties dans le PDF produit, car leur respect dépend du dialogue et du pilote. Une source supprimée ou déplacée hors du périmètre éditorial reste signalée dans la configuration. Restaurez-la ou retirez-la de la composition avant de la produire.

Feuillets contrôle la structure minimale des PDF intégrés ou trouvés au chemin attendu et signale les fichiers invalides ou tronqués. Ce contrôle ne vérifie pas le contenu des pages. Les archives `.feuil` transportent les pièces et configurations éditoriales internes au projet. Les réglages de Courrier, son carnet d’adresses et ses ressources externes se transfèrent séparément. [Projet portable](PROJET-PORTABLE-FEUIL.md)

## Onglet Édition

L’onglet **Édition** contient les surfaces liées à la production du document, notamment **Composition** et **Mise en page**. Il travaille avec le vrai **Aperçu** et la barre d’export.

Deux modes seulement :

- **Composition** ;
- **Mise en page**.

L’export n’est plus un troisième onglet. La barre d’Édition regroupe : **Portée**, **Contenu**, **Format**, **Exporter** et **Actualiser l’Aperçu**.

## Composition

La page d’accueil de Composition résume le document :

### Manuscrit

- **Contenu du manuscrit** — ouvre la sélection/inclusion des feuillets ;
- **Variantes de contenu** — garde le document mais peut masquer certains rôles ;
- **Extractions de contenu** — conserve des sections entières contenant les rôles choisis ;
- **Collections de contenu** — rassemble les blocs portant les rôles choisis avec leur contexte de titres ;
- **Première page** — contenu et présentation ;
- **Pages liminaires**.

### Éléments générés

- sommaire ;
- table des matières ;
- tables.

### Fin d’ouvrage

- bibliographie ;
- annexes.

### Structure

- structure du manuscrit ;
- réglages liés aux notes de bas de page.

Les sous-pages reviennent à Composition sans ouvrir de nouvelle vue Obsidian.

## Rôles, variantes, extractions et collections

Les **rôles sémantiques** sont des annotations Markdown facultatives qui indiquent la fonction d’un passage — par exemple `definition`, `questions`, `solution`, `preuve`, `source`, `synthese` ou `recommandation`.

Ils ne remplacent ni les titres Markdown ni le texte ordinaire. Un projet peut ne jamais les utiliser.

Lorsqu’ils sont utiles, Composition peut créer :

- une **variante** : même document, certains rôles masqués ;
- une **extraction** : sections structurelles entières contenant certains rôles ;
- une **collection** : blocs portant certains rôles, avec leur contexte de titres.

Une variante peut se combiner avec une extraction ou une collection. Une extraction et une collection sont deux dérivations alternatives : on choisit l’une ou l’autre.

Voir [Rôles sémantiques](ROLES-SEMANTIQUES.md) et [Variantes, extractions et collections](VARIANTES-EXTRACTIONS-COLLECTIONS.md).

## Première page

Il n’existe qu’une seule entrée **Première page** dans Édition : **Composition → Première page**.

Elle réunit le contenu/inclusion et les exceptions de présentation propres à cette page. Elle utilise le même modèle de gabarit et la même miniature que le reste de la chaîne de mise en page.

## Couverture pleine page

Dans **Édition → Composition → Avant le manuscrit → Pages liminaires**, choisissez une image du coffre. Feuillets active la couverture avec le cadrage **Remplir**, qui conserve les proportions et recadre au centre si nécessaire. **Ajuster** centre l’image entière, avec des bandes blanches si les proportions diffèrent. Vous pouvez désactiver la couverture, remplacer l’image ou la retirer.

La couverture s’applique au projet ou à l’ouvrage complet dans l’Aperçu, le PDF et le DOCX. Elle précède les autres pages liminaires, suit le format et l’orientation du gabarit et compte parmi les pages du document sans folio visible. En PDF deux poses, elle occupe une page logique. Si l’image devient inaccessible, les autres pages restent disponibles. Les exports EPUB et ODT omettent cette couverture pleine page. L’impression physique bord à bord exige un format et un mode sans bordure pris en charge par l’imprimante et son pilote.

Une archive `.feuil` transporte le réglage et son image lorsque le fichier est accessible. Les sauvegardes ZIP de l’arborescence incluent les images stockées dans le projet selon leur emplacement habituel.

![La couverture du tome II occupe une page dans l’Aperçu.](media/4.1.1/fr/full-page-cover-poster.png)

## Placement des illustrations

En Aperçu et en PDF, une illustration trop grande peut être réduite proportionnellement pour tenir avec sa légende. Si l’ensemble tient sur une page vide, Feuillets le déplace en conservant la taille de l’image. Le DOCX adapte les illustrations à la géométrie du gabarit et conserve les légendes mises en forme ainsi que les images locales prises en charge dans les notes de bas de page.

![L’Aperçu paginé garde la carte des relevés et sa légende sur la même page.](media/4.1.1/fr/figure-caption.png)

## Équations dans Word

Les formules Markdown en ligne (`$…$`) et en bloc (`$$…$$`) sont exportées comme équations Word modifiables lorsqu’elles sont convertibles, y compris dans les notes de bas de page. Si la conversion échoue, le DOCX conserve la formule LaTeX sous forme de texte quand sa source est disponible, ou affiche un marqueur explicite.

## Mise en page

Les catégories sont :

- **Page** — format, orientation, marges, marges miroir, colonnes, gouttière, en-tête et pied ;
- **Corps de texte** — police, taille, interligne, alignement, retraits, espacements, césure, profil et typographie française à l’export ;
- **Titres** — styles des niveaux de titre, espacements et sauts de page ;
- **Citation** — citations, retraits, marges, couleur, italique et séparateur de scène.

Les contrôles qui n’ont pas de sens restent masqués : par exemple la gouttière avec une seule colonne ou les détails d’en-tête lorsque l’en-tête est désactivé.

## Gabarits V2

L’Aperçu et les exports partagent le même modèle de gabarit. Vous pouvez :

- utiliser les gabarits intégrés ;
- créer ou dupliquer un gabarit ;
- renommer/supprimer un gabarit personnalisé ;
- importer un style Ulysses ;
- importer un modèle Word `.docx` ou `.dotx` pour les propriétés représentables.

### Lettrines

Dans **Mise en page → Corps de texte → Paragraphes**, activez **Lettrines** et choisissez H1, H2 ou les deux. Une lettrine **tombante** occupe de 2 à 5 lignes. Une lettrine **montante** repose sur la ligne de base de la première ligne et grandit au-dessus d’elle. Sa taille est calculée à partir du corps et de son interligne.

Pour les **paragraphes courts**, l’**adaptation automatique** réduit la hauteur tombante aux lignes disponibles ou utilise une montante si le paragraphe tient sur une seule ligne. Vous pouvez aussi choisir **Montante**, **Petites capitales** ou **Aucune lettrine**. Pour les **ouvertures dialoguées** au tiret cadratin ou demi-cadratin, les petites capitales sont proposées par défaut. Elles portent sur les trois premiers mots, en conservant la capitale initiale et le tiret à leur taille habituelle. Les guillemets seuls suivent le traitement de la prose ordinaire.

La police et la couleur de la lettrine héritent du corps. Videz le champ Police ou réinitialisez la couleur pour retrouver cet héritage. L’espacement horizontal de la lettre agrandie va de 0 à 36 pt. Tout traitement appliqué supprime l’alinéa de l’ouverture. **Aucune lettrine** conserve l’alinéa habituel. Les gabarits V2 conservent ces réglages lors d’une duplication ou d’un transfert de leur fichier. Les échanges .feuil incluent également les gabarits indépendants des documents éditoriaux.

Une suite de titres comprenant un niveau sélectionné donne une seule lettrine au premier paragraphe de prose. Les titres Markdown et ceux générés par la composition suivent la même règle. Les sous-titres et les paragraphes vides laissent la lettrine en attente. Un séparateur de scène ou un saut de page manuel interrompt cette attente. Un titre sélectionné placé après un saut peut à nouveau ouvrir une section.

Les pages liminaires, listes, tableaux, citations en bloc, légendes, bibliographies générées, notes et blocs techniques restent en corps normal. Les guillemets et tirets de dialogue restent à leur taille de lecture. Les initiales latines, grecques et cyrilliques, y compris les accents combinés, peuvent former une lettrine. Les écritures de droite à gauche et les autres systèmes d’écriture gardent leur composition habituelle. Si l’ouverture ne tient pas avec la lettrine dans une page vide, l’Aperçu et le PDF composent le paragraphe à sa taille normale.

Les lettrines sont disponibles dans l’**Aperçu**, le **PDF** et le **DOCX**. L’Aperçu et le PDF mesurent les lignes dans la colonne du gabarit. Le DOCX estime leur nombre à partir de la police, de l’alinéa et de la largeur des colonnes du document Word. Un paragraphe proche d’une limite de ligne peut donc recevoir un traitement différent dans Word. Le DOCX emploie un cadre natif pour une tombante, un caractère agrandi sur la ligne de base pour une montante et le réglage natif « Petites capitales » pour ce traitement. Les imports de styles Word et Ulysses laissent les lettrines désactivées. EPUB, ODT et Markdown exportent le texte intégral. Les feuillets Markdown sources restent intacts.

## Portée

Une composition peut viser :

- un feuillet ;
- un dossier et ses descendants ;
- une sélection de fichiers/dossiers ;
- le projet entier.

Le moteur évite les doublons lorsqu’un dossier et l’un de ses descendants sont tous deux sélectionnés.

## Export

Sur ordinateur, **Préparation du PDF…** reste affiché pendant la composition avant le dialogue natif. Feuillets attend la fin du cycle d’impression pour libérer le rendu, sans recevoir de confirmation du fichier enregistré. Les signets PDF automatiques sont indisponibles. En DOCX, les familles personnalisées des titres H1 à H6 sont prises en compte et les segments liminaires sans fichier source gardent leur type lors de la génération des signets.

La barre rapide suit quatre commandes : **Portée → Contenu → Format → Exporter**.

- **Portée** détermine les fichiers concernés : feuillet, dossier, sélection ou projet selon le contexte.
- **Contenu** choisit le document complet, une extraction ou une collection.
- **Format** choisit le format de sortie.
- **Exporter** lance l’opération avec les choix courants.

La portée utilise le même modèle `CompileScope` que le reste de la chaîne. Les menus rapides sont compacts et n’imposent pas de dupliquer les réglages dans le manuscrit.

### Composition dans un ouvrage indépendant

Un dossier déclaré comme **ouvrage** devient une racine éditoriale. Dans son contexte, la portée Projet désigne cet ouvrage, et non la série ou le recueil qui le contient. L’Aperçu et l’export respectent la même frontière.

L’ouvrage hérite d’abord de la Composition du projet principal. La personnaliser crée une composition locale sans réécrire le parent : rôles de structure et numérotation, première page, pages liminaires, contenus générés, bibliographie, annexes et choix de sortie restent rattachés au bon ouvrage. Réinitialiser la composition locale restaure l’héritage.

Avant de lancer un export, Feuillets enregistre les modifications encore en attente de Continu, puis exporte depuis les vrais fichiers sources. Si ces écritures ne peuvent pas être sécurisées, l’export ne démarre pas. Il n’est pas nécessaire d’ouvrir l’Aperçu avant d’exporter.

## Nom du fichier de sortie

Le nom du manuscrit n’est plus un champ normal de l’interface Édition. Feuillets résout un nom à partir du contexte/preset et conserve les anciennes valeurs `compileFileName` pour compatibilité.

L’écriture de sortie gère également les collisions de casse sur macOS : un `Manuscrit.md` existant peut être mis à jour même si une ancienne préférence demande `manuscrit.md`.

## Aperçu

L’Aperçu est la référence visuelle avant export. Il utilise la même logique de composition, de gabarit et de pagination que le PDF lorsque ces notions sont applicables.

Il accepte une portée feuillet, dossier, sélection ou projet. Pour une grande portée, Feuillets peut afficher rapidement une première portion, puis finaliser le document complet ; le rendu définitif remplace alors l’aperçu provisoire. L’export reste toujours fondé sur la portée complète demandée, et l’Aperçu n’est jamais obligatoire pour exporter.

### Notes de bas de page paginées

Dans l’Aperçu paginé et le PDF, Feuillets rattache chaque définition de note à la page du **premier appel** correspondant. La hauteur des notes est mesurée et réservée pendant la pagination : le corps de texte dispose donc de moins de hauteur lorsque des notes sont présentes sur la page.

Les appels répétés restent visibles dans le texte mais ne réservent pas une seconde définition. Dans une composition multicolonne, le corps conserve ses colonnes tandis que la zone de notes occupe toute la largeur au-dessous. Le Markdown source et ses marqueurs `[^1]` ne sont pas réécrits.

Une note individuelle dont la hauteur dépasse à elle seule la hauteur utile d’une page n’est pas encore fragmentée sur plusieurs pages. Cette limite ne concerne pas les notes ordinaires ou multiparagraphes qui tiennent dans la zone disponible d’une page.

[Voir les notes dans la démonstration de Composition](https://sargon01.github.io/feuillets-site/fr/#demo-composition)

### Citations BibTeX et paquet Pandoc

Un espace de travail peut résoudre un fichier `.bib` et, facultativement, un style CSL depuis son dossier Recherche associé. Le feuillet actif utilise d’abord sa propre association, puis celles de ses dossiers ancêtres physiques : la Recherche d’un espace frère n’est jamais incluse. Tapez `[@` pour rechercher le catalogue et insérer une ou plusieurs citekeys avec des localisateurs facultatifs.

Choisissez **Clés brutes**, **Auteur-date** ou **CSL natif** dans **Citations et bibliographie**. Auteur-date conserve le rendu léger de Feuillets ; CSL natif nécessite le compagnon facultatif [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL), une bibliographie `.bib` et un style `.csl`. Le CSL natif rend les citations, y compris les styles tenant compte des notes, dans l’Aperçu paginé et PDF/DOCX/EPUB/ODT, et peut inclure une bibliographie CSL lorsque celle-ci est activée dans Composition. Un résultat CSL manquant ou non sûr laisse la syntaxe brute visible. Le panneau Recherche et la bibliographie simple de Feuillets restent disponibles. Le Markdown compilé conserve toujours les citations Pandoc sémantiques.

Choisissez **Paquet Pandoc (.zip)** pour un flux Pandoc/citeproc externe indépendant, notamment pour les styles d’établissement ou de revue. Il reste disponible aux côtés du CSL natif. L’archive contient le `manuscript.md` compilé, `pandoc.yaml`, les seules bibliographies nécessaires à la portée compilée, le CSL applicable et les médias locaux copiés. Feuillets n’exécute jamais Pandoc : traitez l’archive avec votre propre installation ou flux Pandoc. Voir [Citations BibTeX et paquet Pandoc](CITATIONS-BIBTEX-ET-PANDOC.md).

## Deux pages A5 sur A4

Dans **Mise en page**, choisissez un gabarit au format **A5**. Dans les réglages de format et d’orientation de la page, sélectionnez **2 × A5 sur A4 — pages successives** pour placer deux pages A5 consécutives sur une feuille A4, ou **2 × A5 sur A4 — même page ×2** pour deux exemplaires. Contrôlez le dialogue système et le PDF produit. Les [polycopiés de diapositives](PRESENTATION.md#imprimer-les-diapositives-et-le-support) utilisent un réglage distinct.

## Formats

- **Markdown compilé** — assemblage Markdown local ;
- **DOCX** — styles Word éditables ;
- **EPUB** — texte reflowable ;
- **ODT** — OpenDocument ;
- **PDF** — desktop, via le document paginé puis la boîte d’impression système.

Le Markdown source n’est jamais remplacé par l’artefact exporté. Lorsqu’une extraction ou une collection est sélectionnée, l’export Markdown reste volontairement un export de la source ; les dérivations s’appliquent aux formats documentaires.

Pour un parcours guidé, voir [Tutoriel — publier plusieurs documents depuis une seule source](TUTORIEL-PUBLICATION-SEMANTIQUE.md).

## Renvois internes, images et tableaux

Les [références croisées internes](CROSS-REFERENCES.md) vers sections, images légendées, tableaux et annexes sont résolues d’après les fichiers et plages réellement retenus. Une cible exclue par la portée ou la dérivation conserve le texte humain du renvoi. Les compteurs de renvois sont distincts des numéros de page et de la numérotation hiérarchique des titres. Le Markdown compilé résout ces renvois, tout en conservant les citekeys bibliographiques Pandoc.

Les images portables utilisent `![Légende](chemin)` ; les ressources de plusieurs chapitres sont résolues depuis leur fichier d’origine, y compris lorsque des noms d’images se répètent. Les actions de légende et de ressources sont décrites dans [Écrire et corriger](ECRIRE-ET-CORRIGER.md).

- **DOCX** conserve les tableaux Markdown comme tableaux Word, avec en-têtes, cellules vides, alignements simples et mise en forme inline prise en charge.
- **ODT** produit des tableaux natifs et incorpore les images locales PNG, JPEG, GIF et SVG résolues, avec dimensions proportionnées et légendes. WebP n’est pas incorporé par cet exporteur ; les médias manquants ou non pris en charge sont signalés.
- **EPUB** est reflowable : ses sauts et métriques dépendent de la liseuse.
- **PDF** suit le rendu paginé desktop et l’impression système ; il ne s’agit pas d’un export mobile équivalent.

Les renvois exportés sont du texte, pas des champs recalculables Word. Les tableaux et médias ne garantissent pas une identité de mise en page entre Word, LibreOffice, Pages et une liseuse. Vérifiez le document dans l’application de destination. Les anciens [rapports de validation](validation/cross-reference-export-finish.md) précisent ce qui a effectivement été testé.

## Imports de gabarits et stabilisation d’Édition

L’import Ulysses concerne des **styles** `.ulstyle` / `.ulss`, pas l’import complet de sa bibliothèque. Un modèle Word `.docx` / `.dotx` fournit les propriétés représentables par les gabarits Feuillets, sans garantir une reproduction de toutes les fonctions Word. L’import de projet Scrivener est un autre flux, disponible sur ordinateur.

Lors des actualisations automatiques d’Édition, la sous-page, les champs en cours et le focus doivent rester utilisables. L’Aperçu peut se synchroniser avec la lecture et le curseur sans être rouvert ; cela ne dispense pas de vérifier la portée et le gabarit avant l’export.
