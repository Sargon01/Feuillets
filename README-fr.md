# Feuillets

[English](README.md) · [Site officiel](https://sargon01.github.io/feuillets-site/fr/)

## Le texte avant le système

Feuillets réunit l’écriture, la structuration, la documentation, la révision et la production éditoriale dans Obsidian. Commencez par un dossier de textes Markdown ou par le projet de démonstration **Candide**. À partir des mêmes fichiers, vous pouvez rédiger un livre, composer un chapitre de thèse, préparer un cours ou relire plusieurs comptes rendus avant de rédiger un rapport.

Accédez à l’[installation](#installation), au [démarrage avec Candide](docs/DECOUVRIR.md#découvrir-feuillets-en-cinq-minutes-avec-candide) ou aux [guides](docs/README.md).

**Feuillets 4.4.0** introduit la **Lecture active** pour les documents externes comme internes au coffre : aperçu flottant et ouverture côte à côte des PDF externes (avec mémorisation manuelle et reprise automatique à `#page=N` sur ordinateur), commande **Ouvrir avec sa fiche de lecture** plaçant le PDF à gauche et sa fiche Source éditable à droite, navigation bidirectionnelle au clic droit depuis les fiches Sources (y compris en Continu) et parité complète des bibliothèques liées du coffre avec le lecteur PDF natif d’Obsidian. [Notes de version](CHANGELOG.md#440) · [Recherche et dossiers associés](docs/RECHERCHE-ET-DOSSIERS-ASSOCIES.md) · [Compatibilité et limites](docs/COMPATIBILITE-ET-LIMITES.md)

## Choisir un parcours

| Votre situation | Premier geste | Résultat et guide |
|---|---|---|
| **Écriture littéraire.** Vous préparez un roman ou une trilogie. | Ouvrez Candide ou vos scènes dans le Classeur. | Du Carnet au manuscrit révisé et composé. [Écrire un roman ou une trilogie](docs/PARCOURS-AUTEUR.md) |
| **Écriture universitaire et recherche.** Vous rédigez une thèse, un mémoire ou un article. | Associez le dossier de sources au chapitre. | Un chapitre avec citations, notes, figures, renvois et équations. [Rédiger un chapitre de thèse](docs/PARCOURS-THESE.md) |
| **Enseignement et pédagogie.** Vous voulez donner un exercice, préparer son corrigé et projeter le cours. | Rédigez une leçon et marquez les questions et solutions. | Fiche élève, corrigé, extraits et support de présentation issus du même Markdown. [Publier depuis une source commune](docs/TUTORIEL-PUBLICATION-SEMANTIQUE.md) |
| **Activités professionnelles et documentaires.** Vous relisez plusieurs réunions avant de faire un rapport. | Ouvrez le dossier comme projet Libre et datez les comptes rendus. | Une sélection chronologique et un rapport dont vous rédigez la synthèse. [Organiser un dossier et des réunions](docs/GESTION-DES-REUNIONS.md) |
| **Composition et publication.** Votre texte est prêt pour plusieurs formats. | Ouvrez le document, le dossier ou l’ouvrage à composer. | Un livrable contrôlé dans son format de destination. [Composer et exporter](docs/COMPOSITION-ET-EXPORT.md) |
| **Dossiers et soumissions éditoriales.** Vous préparez des pièces pour un destinataire. | Ouvrez le Dossier éditorial et préparez un extrait, un pitch ou une note d’intention. | Un dossier à transmettre, avec suivi intégré si Courrier est activé. [Préparer une soumission](docs/SOUMISSIONS-EDITORIALES.md) |

## Du dossier au document

1. **Organiser.** Le [Classeur](docs/CLASSEUR-ET-NAVIGATION.md) parcourt les dossiers et les titres internes de chaque feuillet. Passez de **Cartes** à **Plan** pour consulter les mêmes textes par synopsis, date ou statut. Le [Carnet](docs/HOW-TO-CARNET.md) rassemble des idées et des documents sur un Canvas et peut transformer une idée en feuillet.
2. **Écrire et documenter.** Sélectionnez des feuillets et ouvrez-les en [Continu](docs/MODE-CONTINU.md) pour rédiger dans une seule vue. Les modifications reviennent dans chaque source. Associez des fiches de [Recherche](docs/RECHERCHE-ET-DOSSIERS-ASSOCIES.md). [Contexte](docs/How-to-Contexte-Feuillets.md) fait remonter les fiches et passages associés aux mots, alias ou tags près du curseur. Les mêmes dates servent à [la Chronologie et au suivi de cohérence](docs/CHRONOLOGIE-ET-COHERENCE.md).
3. **Réviser.** Suivez les répétitions ou l’équilibre des chapitres, prenez un instantané ou activez l’[historique des réécritures](docs/REWRITE-HISTORY.md#historique-automatique-des-réécritures). Comparez deux états avant de reprendre un passage. Partagez un [paquet de relecture](docs/RELECTURE-COLLABORATIVE.md) ou traitez un [retour DOCX](docs/HOW-TO-REVISION-DOCX.md) dans Word et Feuillets.
4. **Composer.** Choisissez la portée, le contenu, le gabarit et le format. L’Aperçu permet de vérifier pages de titre, légendes, notes et renvois. L’export compose une sortie depuis les sources existantes. [Composition et export](docs/COMPOSITION-ET-EXPORT.md)

![Le premier chapitre de Candide dans le Classeur, l’éditeur Markdown et l’Aperçu paginé.](docs/media/4.1.1/fr/candide.png)

**Démonstrations** · [Organiser le Classeur (GIF)](docs/media/4.1.1/fr/binder.gif) · [Éditer deux chapitres en Continu](https://sargon01.github.io/feuillets-site/fr/#demo-continuous) · [Composer un document paginé](https://sargon01.github.io/feuillets-site/fr/#demo-composition)

## Travailler avec les mêmes sources

- **Commencer avec ses textes.** Utilisez un dossier tel quel. Les préréglages Fiction, Non-fiction et Libre proposent une structure et des propriétés initiales. Le [remappage YAML](docs/PROJET-ET-PROPRIETES-YAML.md) permet de réutiliser les champs pris en charge de vos notes.
- **Adapter la portée.** Un tome peut avoir sa propre composition et un [espace de travail](docs/ESPACES-DE-TRAVAIL.md) peut hériter de réglages et de ressources du projet. Les ouvrages et les espaces s’appliquent aux dossiers existants.
- **Décliner un document.** Des rôles sémantiques facultatifs dans le Markdown permettent de masquer les solutions pour la fiche élève, de les inclure dans le corrigé et de recueillir les définitions pour les révisions. La [Présentation](docs/PRESENTATION.md) utilise la même leçon pour la projection et le polycopié.

### Lecture active et ressources documentaires

Fidèle au principe **« Le texte avant le système »**, Feuillets n’est pas une GED : il **centralise les usages sans centraliser les données**. Qu’un document se trouve dans Recherche du projet, Recherche de l’espace, une bibliothèque liée dans le coffre ou un dossier externe sur votre ordinateur, vos bibliothèques originales restent intactes et non copiées tout en devenant directement exploitables dans le contexte de vos projets, espaces et feuillets.

- **Ressources documentaires externes (ordinateur)** : depuis **Recherche → Dossiers** ou le menu Recherche du Classeur, associez des dossiers ou fichiers externes, glissez-déposez depuis votre gestionnaire de fichiers ou enregistrez une **racine documentaire réutilisable**. Le parcours s’effectue à la demande et en lecture seule (les fichiers techniques système tels que `.DS_Store` et `Thumbs.db` sont masqués sans jamais être supprimés).
- **Consultation intégrée des PDF externes (ordinateur)** : au survol ou au focus d’un PDF externe, le même **bouton œil** que pour les PDF internes ouvre un aperçu flottant via la visionneuse PDF native de Chromium (URL Blob temporaire systématiquement révoquée à la fermeture ou au déchargement du plugin), et le menu contextuel propose **Ouvrir côte à côte**. Le clic sur le nom continue d’ouvrir l’original dans l’application système. Une action discrète **marque-page** dans l’en-tête du volet PDF permet de mémoriser une page localement par document et de reprendre automatiquement à `#page=N` après redémarrage.
- **Lecture active (parité interne et externe)** : choisissez **Ouvrir avec sa fiche de lecture** (`book-open`) sur tout PDF — interne ou externe — pour ouvrir le PDF à gauche et sa **fiche Source** éditable à droite (réutilisation des volets existants sans remplacer un brouillon en cours, création depuis le modèle `Sources.md` si aucune fiche n’existe, ou sélecteur désambiguïsé si plusieurs fiches sont associées). Le clic droit sur un lien PDF dans une fiche Source (Source, Aperçu en direct, Mode lecture ou Continu) ouvre le PDF à gauche tout en conservant la fiche à droite. Les PDF internes utilisent exclusivement le lecteur PDF natif d’Obsidian, et toute nouvelle fiche issue d’un document lié est créée dans le dossier `Sources` canonique du projet ou de l’espace actif.

**Limites connues :** les API Web publiques de Chromium ne donnent pas accès à la page courante d’un PDF externe, d’où une mémorisation manuelle pour la reprise automatique à `#page=N` ; pour les PDF internes, Feuillets s’appuie sur le lecteur PDF natif d’Obsidian (en prenant en charge `#page=N` lorsqu’il figure dans un lien). Une racine externe inconnue peut demander une saisie unique du chemin absolu, les permissions de lecture peuvent devoir être renouvelées après redémarrage et les liens `file:///` pointent vers un chemin absolu local. L’exploration et la consultation des ressources hors coffre sont réservées à l’ordinateur ; sur mobile, les fiches Sources et la lecture active des PDF internes restent disponibles tandis que les commandes d’exploration externe sont masquées. Voir [Recherche et dossiers associés](docs/RECHERCHE-ET-DOSSIERS-ASSOCIES.md#lecture-active-et-ressources-documentaires-externes).

## Sorties, échanges et compagnons

Exportez en **Markdown, PDF, DOCX, EPUB, ODT** ou en [paquet Pandoc](docs/CITATIONS-BIBTEX-ET-PANDOC.md#utiliser-un-paquet-pandoc) pour une chaîne externe. Le PDF utilise l’impression système sur ordinateur. Vérifiez la [compatibilité](docs/COMPATIBILITE-ET-LIMITES.md) pour les couvertures, les lettrines, les équations, le rendu des notes et les restrictions mobiles.

Le fichier [`.feuil`](docs/PROJET-PORTABLE-FEUIL.md) transfère un projet et les ressources prises en charge. Le paquet [`.feuillets`](docs/RELECTURE-COLLABORATIVE.md) échange les textes d’une relecture asynchrone sous forme de ZIP lisible. Le Markdown local reste le format de travail. Feuillets fonctionne localement et hors ligne, sans compte Feuillets et sans télémétrie. [Confidentialité](PRIVACY.md)

| Compagnon facultatif | Ce qu’il apporte |
|---|---|
| [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) | Rendu CSL local à partir de citations et bibliographies BibTeX compatibles. |
| [Feuillets Grammalecte](https://github.com/Sargon01/Feuillets-Grammalecte) | Correction et analyse linguistique en français, sur ordinateur. |
| [Courrier](https://github.com/Sargon01/Courrier/blob/main/README-fr.md) | Lettres et contacts, préparation et suivi intégrés des soumissions. |

Consultez les [conditions d’installation et intégrations](docs/COMPAGNONS-ET-INTEGRATIONS.md). Vous pouvez aussi [importer un projet Scrivener 3](docs/IMPORT-SCRIVENER.md) sur ordinateur ou [reprendre certains réglages d’un modèle Word ou d’un style Ulysses](docs/COMPOSITION-ET-EXPORT.md#imports-de-gabarits-et-stabilisation-dédition).

## Installation

Feuillets 4.4.0 requiert **Obsidian 1.13.0 ou ultérieur**.

### Modules complémentaires

Ouvrez **Réglages → Modules complémentaires → Parcourir**, cherchez **Feuillets**, puis installez et activez le module. [Fiche Obsidian](https://community.obsidian.md/plugins/feuillets)

### Installation manuelle

Téléchargez `main.js`, `manifest.json` et `styles.css` depuis la [release 4.4.0](https://github.com/Sargon01/Feuillets/releases/tag/4.4.0). Placez les trois fichiers dans `.obsidian/plugins/feuillets/` dans le coffre, rechargez Obsidian et activez Feuillets dans les modules complémentaires.

## Documentation

[Découvrir](docs/DECOUVRIR.md) · [Apprendre et approfondir](docs/README.md) · [Compatibilité et limites](docs/COMPATIBILITE-ET-LIMITES.md) · [Site officiel](https://sargon01.github.io/feuillets-site/fr/) · [Sécurité](SECURITY.md)

<details>
<summary>Liens vers les anciennes sections</summary>

- <a name="écrivez-organisez-et-publiez-vos-projets-dans-obsidian"></a>[Écrivez, organisez et publiez vos projets dans Obsidian.](#choisir-un-parcours)
- <a name="le-manuscrit-reste-du-markdown"></a>[Le manuscrit reste du Markdown](#travailler-avec-les-mêmes-sources)
- <a name="un-même-manuscrit-plusieurs-façons-de-travailler"></a>[Un même manuscrit, plusieurs façons de travailler](#choisir-un-parcours)
- <a name="travailler-localement-sans-diviser-le-projet"></a>[Travailler localement sans diviser le projet](docs/ESPACES-DE-TRAVAIL.md)
- <a name="une-chaîne-de-travail-dauteur"></a>[Une chaîne de travail d’auteur](docs/PARCOURS-AUTEUR.md)
- <a name="aucune-méthode-décriture-imposée"></a>[Aucune méthode d’écriture imposée](docs/PHILOSOPHIE.md)
- <a name="du-feuillet-au-manuscrit"></a>[Du feuillet au manuscrit](#du-dossier-au-document)
- <a name="commencer-avec-un-dossier-existant"></a>[Commencer avec un dossier existant](docs/DECOUVRIR.md#commencer-avec-vos-propres-textes)
- <a name="écrire"></a>[Écrire](docs/ECRIRE-ET-CORRIGER.md)
- <a name="organiser-avec-le-classeur"></a>[Organiser avec le Classeur](docs/CLASSEUR-ET-NAVIGATION.md)
- <a name="continu--plusieurs-fichiers-un-seul-manuscrit-éditable"></a>[Continu : plusieurs fichiers, un seul manuscrit éditable](docs/MODE-CONTINU.md)
- <a name="plusieurs-vues-des-mêmes-fichiers"></a>[Plusieurs vues des mêmes fichiers](docs/FONCTIONNALITES.md)
- <a name="le-panneau-droit"></a>[Le panneau droit](docs/SETUP-INTERFACE.md)
- <a name="recherche-adaptée-au-coffre-existant"></a>[Recherche adaptée au coffre existant](docs/RECHERCHE-ET-DOSSIERS-ASSOCIES.md)
- <a name="le-carnet--capturer-relier-et-préparer-le-manuscrit"></a>[Le Carnet : capturer, relier et préparer le manuscrit](docs/HOW-TO-CARNET.md)
- <a name="références-croisées-et-aides-dédition"></a>[Références croisées et aides d’édition](docs/CROSS-REFERENCES.md)
- <a name="propriétés-yaml-adaptées-au-projet"></a>[Propriétés YAML adaptées au projet](docs/PROJET-ET-PROPRIETES-YAML.md)
- <a name="annotations-de-travail"></a>[Annotations de travail](docs/ANNOTATIONS-DE-TRAVAIL.md)
- <a name="relecture-et-comparaison"></a>[Relecture et comparaison](docs/VERSIONNAGE-ET-SECURITE.md)
- <a name="relecture-collaborative"></a>[Relecture collaborative](docs/RELECTURE-COLLABORATIVE.md)
- <a name="édition--composition-et-mise-en-page"></a>[Édition : Composition et Mise en page](docs/COMPOSITION-ET-EXPORT.md)
- <a name="publication-sémantique-et-présentation"></a>[Publication sémantique et Présentation](docs/TUTORIEL-PUBLICATION-SEMANTIQUE.md)
- <a name="aperçu-et-export"></a>[Aperçu et export](docs/COMPOSITION-ET-EXPORT.md#aperçu)
- <a name="notes-de-bas-de-page-paginées"></a>[Notes de bas de page paginées](docs/COMPOSITION-ET-EXPORT.md)
- <a name="citations-bibtex-et-paquet-pandoc"></a>[Citations BibTeX et paquet Pandoc](docs/CITATIONS-BIBTEX-ET-PANDOC.md)
- <a name="importer-depuis-scrivener"></a>[Importer depuis Scrivener](docs/IMPORT-SCRIVENER.md)
- <a name="liberté-confidentialité-et-sécurité"></a>[Liberté, confidentialité et sécurité](PRIVACY.md)
- <a name="galerie-des-plugins-communautaires"></a>[Galerie des plugins communautaires](#modules-complémentaires)
- <a name="écosystème"></a>[Écosystème](docs/COMPAGNONS-ET-INTEGRATIONS.md)
- <a name="interface-et-langues"></a>[Interface et langues](docs/SETUP-INTERFACE.md)
- <a name="historique-automatique-des-réécritures"></a>[Historique automatique des réécritures](docs/REWRITE-HISTORY.md#historique-automatique-des-réécritures)
- <a name="historique-des-réécritures-et-caractères-invisibles"></a>[Historique des réécritures et caractères invisibles](docs/REWRITE-HISTORY.md)

</details>
