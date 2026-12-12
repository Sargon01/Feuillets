# Compagnons et intégrations

[English](COMPANIONS-AND-INTEGRATIONS.md) · [Documentation](README.md) · Feuillets 4.1.0

Vous pouvez écrire, structurer, réviser et composer un projet avec Feuillets seul. Activez un compagnon dans le coffre lorsque vous avez besoin de sa fonction.

## Choisir et installer un compagnon

Ouvrez **Réglages → Modules complémentaires → Parcourir**, cherchez le nom exact, installez et activez le module. Pour une installation manuelle, suivez le README du compagnon et utilisez les fichiers fournis par sa release. CSL et Grammalecte requièrent Feuillets actif. Courrier peut aussi fonctionner seul pour gérer des lettres et des contacts.

| Compagnon | Quand l’utiliser | Flux natif utilisable sans lui |
|---|---|---|
| **Feuillets CSL 0.1.5** | Appliquer un style CSL aux citations et à la bibliographie. Sélectionnez les ressources et le mode **CSL natif** dans Feuillets. Les locales embarquées sont `fr-FR` et `en-US`. [Annuaire](https://community.obsidian.md/plugins/feuillets-csl) · [Dépôt](https://github.com/Sargon01/Feuillets-CSL) | Les fiches Source, le mode auteur-date léger et le paquet Pandoc restent utilisables. Le mode CSL peut laisser les appels bruts lorsque le fournisseur ou les ressources ne sont pas disponibles. |
| **Feuillets Grammalecte 1.1.2** | Vérifier orthographe et grammaire françaises et utiliser l’analyse linguistique locale, sur ordinateur. [Annuaire](https://community.obsidian.md/plugins/feuillets-grammalecte) · [Dépôt](https://github.com/Sargon01/Feuillets-Grammalecte) | Les métriques du texte, répétitions et autres écrans de relecture restent accessibles dans Feuillets. |
| **Courrier 0.2.2** | Gérer lettres, profils de correspondance et contacts, ou reprendre le suivi d’une soumission dans Courrier. L’interface de Courrier est française. [Annuaire](https://community.obsidian.md/plugins/courrier) · [Dépôt](https://github.com/Sargon01/Courrier/blob/main/README-fr.md) | Le Dossier éditorial prépare et assemble les pièces. Courrier est requis pour la préparation et le suivi intégrés, y compris le parcours sans lettre. |

[Compatibilité et limites](COMPATIBILITE-ET-LIMITES.md) · [Citations BibTeX](CITATIONS-BIBTEX-ET-PANDOC.md) · [Écrire et corriger](ECRIRE-ET-CORRIGER.md) · [Soumissions](SOUMISSIONS-EDITORIALES.md)

## Travailler avec d’autres outils

- **Canvas** est le support natif du [Carnet](HOW-TO-CARNET.md). **Advanced Canvas** peut ajouter ses menus contextuels. Les Carnets et Mindmaps de Feuillets fonctionnent sur Canvas sans lui.
- **Excalidraw** peut créer un dessin depuis Recherche lorsqu’il est installé. Feuillets peut aussi ranger des notes, Canvas, Bases et pièces jointes dans Recherche. [Recherche et dossiers associés](RECHERCHE-ET-DOSSIERS-ASSOCIES.md)
- **Zotero** peut fournir un export BibTeX. Feuillets sait lire certaines propriétés de fiches produites avec ZotFlow. La synchronisation Zotero directe est extérieure au flux. **Pandoc** peut prendre le paquet exporté comme entrée et exécuter la conversion dans votre environnement.
- **Word** sert à lire et réviser un DOCX, actualiser ses champs et modifier les équations converties. **PowerPoint** et les outils de correction spécialisés comme **Antidote** peuvent compléter une chaîne qui demande leurs fonctions de présentation ou d’analyse.
- **Scrivener 3** est une source d’import sur ordinateur. Un style **Ulysses** ou un modèle **Word** peut fournir des propriétés de gabarit prises en charge. [Importer Scrivener](IMPORT-SCRIVENER.md) · [Importer des gabarits](COMPOSITION-ET-EXPORT.md)

## Contrats techniques

Consultez les points d’entrée de l’API de citations, du fournisseur d’analyse linguistique et du pont Courrier dans l’[architecture](ARCHITECTURE.md#compagnons-et-contrats). Le [contrat CSL](https://github.com/Sargon01/Feuillets-CSL/blob/main/docs/engine-contract.md) décrit les requêtes, les réponses et le repli.
