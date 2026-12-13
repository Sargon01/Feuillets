# Gérer des réunions avec Feuillets

> **Français** · [English](MEETING-MANAGEMENT.md) · [Index](README.md)

Un projet **Libre** peut réunir les ordres du jour, les documents préparatoires et les comptes rendus d’une équipe. Chaque réunion tient dans un feuillet Markdown. Le Classeur, le Plan, la Chronologie et Continu travaillent sur ces mêmes fichiers, sans module de réunion ni base supplémentaire.

## Créer le projet

Créez un projet **Libre** nommé **Maison des associations**. Dans le Classeur, créez un dossier par groupe de travail et un feuillet par réunion. Le dossier de manuscrit s’appelle ici `Manuscrit`, même s’il contient des documents professionnels.

```text
Maison des associations/
├── Manuscrit/
│   ├── Commission bâtiment/
│   │   ├── 2026-12-01 — Chauffage.md
│   │   └── 2026-12-08 — Devis.md
│   └── Groupe accueil/
│       └── 2026-12-03 — Permanences.md
└── _Feuillets/
    └── Recherche/
        └── Commission bâtiment/
            ├── Relevé des températures.md
            └── Devis chauffage.pdf
```

Dans le Classeur, ouvrez **Gérer les projets…** et définissez des statuts comme `À préparer`, `Compte rendu à relire` et `Validé`, ainsi que des labels comme `Arbitrage` ou `Information`. Choisissez des tags transversaux, par exemple `reunion`, `budget` ou `chauffage`. Créez les valeurs utilisées ci-dessous dans le projet pour les retrouver dans les filtres.

## Préparer puis compléter le feuillet

Copiez ce modèle dans **Commission bâtiment**. Pour essayer les filtres relatifs, créez trois feuillets avec la date locale d’aujourd’hui, une date antérieure et une date ultérieure. Le format ci-dessous enregistre une date civile avec heure facultative. Pour une réunion sans heure, utilisez `"2026-12-01"`.

```markdown
---
title: "Commission bâtiment — Chauffage"
date: "2026-12-01T09:30"
status: "À préparer"
label: "Arbitrage"
tags:
  - reunion
  - chauffage
---

## Ordre du jour

1. Examiner les relevés de température.
2. Comparer les devis.
3. Choisir la prochaine étape.

## Documents préparatoires

- [[Relevé des températures]]
- [[Devis chauffage.pdf]]

## Notes et questions

- La salle nord est-elle comprise dans le devis ?
- Quel délai d’intervention est proposé ?

## Compte rendu

- Présences :
- Points examinés :

## Décisions et suites

- Décision :
- Action, personne chargée du suivi et échéance :
```

`title`, `date`, `status`, `label` et `tags` sont des propriétés reconnues. Les décisions, responsables et échéances de suivi sont ici des rubriques de texte. Après la réunion, complétez le compte rendu et passez le feuillet au statut approprié. [Projet et propriétés YAML](PROJET-ET-PROPRIETES-YAML.md)

Déposez les pièces préparatoires dans **Recherche**. Depuis le menu contextuel du dossier du Classeur, associez-lui son dossier Recherche pour retrouver les pièces de la commission sans les déplacer. Vous pouvez aussi [isoler le dossier](ESPACES-DE-TRAVAIL.md) pour limiter les vues de travail à ses feuillets. [Recherche et dossiers associés](RECHERCHE-ET-DOSSIERS-ASSOCIES.md)

Dans le menu contextuel du feuillet, choisissez **Créer le Carnet** pour préparer les questions, placer des cartes de pièces et relier les idées. Le même Canvas revient avec **Ouvrir le Carnet**. Inscrivez les décisions finales dans le feuillet Markdown. [Carnet de feuillet](HOW-TO-CARNET.md#carnet-dun-feuillet)

## Retrouver les réunions et relire les comptes rendus

- **Aujourd’hui** ou **Cette semaine** dans **Filtres → Date** affiche les réunions correspondantes selon le calendrier local.
- **Passées** et **À venir** s’arrêtent de part et d’autre d’aujourd’hui. Une réunion du jour reste dans **Aujourd’hui**, même si son heure est passée.
- **Période personnalisée…** accepte une ou deux bornes inclusives. Essayez du `2026-12-01` au `2026-12-08` pour retrouver les réunions de l’exemple.
- Combinez **Date** avec les critères de la vue, puis choisissez **Enregistrer les filtres actuels…**. Par exemple, enregistrez « À relire cette semaine » avec le statut et le filtre **Cette semaine**. Le critère relatif se recalcule chaque semaine.
- Dans le **Plan**, faites glisser les en-têtes pour placer **Date**, **Feuillet**, le statut et le label dans l’ordre qui vous convient. Cliquez sur **Date** pour trier. Son menu contextuel propose les formats **Long**, **Court** et **ISO**. Les heures départagent les réunions d’un même jour.
- Ouvrez la **Chronologie** pour situer les feuillets datés. Pour relire la liste obtenue dans le Plan, choisissez **Ouvrir la sélection filtrée dans le Continu**. Dans Continu, vous pouvez choisir **Ordre chronologique croissant** ou **Ordre chronologique décroissant** sous **Ordre d’affichage**.

Le tri et les filtres règlent ce que vous voyez. Les exports gardent l’ordre du Classeur pour les éléments de la portée choisie. [Classeur et navigation](CLASSEUR-ET-NAVIGATION.md) · [Continu](MODE-CONTINU.md)

## Préparer une synthèse de plusieurs réunions

Utilisez trois feuillets dans un projet **Libre**, chacun avec une date et, si nécessaire, une heure. Associez la documentation commune au projet ou celle d’un dossier à son [espace de travail](ESPACES-DE-TRAVAIL.md). Filtrez les deux réunions pertinentes dans le Plan et ouvrez la sélection en Continu dans l’ordre chronologique. Rédigez la synthèse dans un feuillet séparé. Si vos notes portent déjà des blocs `synthese` ou `recommandation`, une [Collection](VARIANTES-EXTRACTIONS-COLLECTIONS.md) peut les réunir pour faciliter la rédaction. Composez le rapport depuis la portée voulue et ouvrez la sortie pour contrôler le titre, les sources et les annexes.

![Le rapport sur l’ouverture du quai avec l’Aperçu et les documents associés.](media/4.1.1/fr/report-and-sources.png)

## Exporter un compte rendu

Dans le menu du feuillet, choisissez **Compiler ce feuillet…**. Vérifiez la portée Feuillet et choisissez **DOCX** ou **PDF**. Sur ordinateur, enregistrez le PDF depuis le dialogue d’impression natif. [Composition et export](COMPOSITION-ET-EXPORT.md)

Courrier est un compagnon facultatif pour les correspondances liées au projet. Feuillets ne synchronise pas les calendriers externes et ne gère ni invitations ni rappels calendaires.
