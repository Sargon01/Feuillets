# Du corpus au chapitre de thèse

[English](THESIS-WORKFLOW.md) · [Documentation](README.md) · Feuillets 4.1.1

Préparez un chapitre avec une citation vérifiable, une figure légendée, un renvoi et une équation. Le même flux convient à un mémoire ou à un article.

## Préparer le corpus

Créez un projet **Non-fiction** ou [utilisez un dossier Markdown existant](CLASSEUR-ET-NAVIGATION.md). Préparez deux feuillets, « Méthode » et « Résultats », un PDF fictif de quelques pages, une image locale et, si vous travaillez avec des clés de citation, un petit fichier `.bib`. Pour le rendu CSL natif, activez [Feuillets CSL 0.1.5](COMPAGNONS-ET-INTEGRATIONS.md) et préparez un style `.csl` compatible.

1. Déposez le PDF dans **Recherche**, ou associez son dossier existant au chapitre. Ouvrez **Références** et recherchez la pièce. Pour un PDF, DOCX ou EPUB admissible qui n’est pas encore rattaché à une fiche Source, le sélecteur peut proposer de créer la fiche. Renseignez ses métadonnées et le numéro de page, puis insérez la citation. Vérifiez le lien avec la pièce d’origine. [Recherche et dossiers associés](RECHERCHE-ET-DOSSIERS-ASSOCIES.md)
2. Si vous travaillez en BibTeX, sélectionnez le `.bib`, le mode de rendu et, pour CSL natif, le `.csl` dans les réglages de références. Dans une thèse par articles, définissez des [espaces de travail](ESPACES-DE-TRAVAIL.md) par article si les bibliographies diffèrent. Vérifiez les ressources effectivement utilisées dans chaque espace, y compris les valeurs héritées du projet.
3. Insérez une clé du fichier avec `[@`, puis ajoutez un localisateur comme dans `[@dupont2024, p. 12]`. Essayez un groupe `[@dupont2024; @lee2023]` si ces deux clés existent. **Clés brutes**, **Auteur-date** et **CSL natif** changent le rendu. Le texte source conserve la notation Pandoc. Si un groupe reste brut, vérifiez les clés, la locale et le style. [Citations BibTeX et paquet Pandoc](CITATIONS-BIBTEX-ET-PANDOC.md)

## Rédiger les notes, figures et équations

1. Sélectionnez les deux feuillets dans le **Classeur** et ouvrez-les en **Continu**. Ajoutez une note Markdown `[^methode]` à un passage et vérifiez sa définition et ses appels. Pour un corpus qui contient déjà des notes Pandoc `^[…]`, vérifiez leur rendu dans l’Aperçu et dans la sortie choisie. L’index rapide de Recherche a une couverture plus étroite.
2. Dans l’éditeur Markdown, associez une légende à l’image. Avec **Référence croisée…**, liez « voir la figure » à cette illustration. Une source qui emploie déjà Pandoc peut utiliser une ancre de figure `{#fig:carte}` et un appel `@fig:carte`, ou un renvoi de section `@sec:methode` vers une ancre correspondante. [Références croisées](CROSS-REFERENCES.md)
3. Ouvrez l’Aperçu des deux feuillets, puis d’un extrait. Contrôlez la numérotation des figures, la présence de la cible et la table des illustrations si vous l’activez. Un renvoi interne et une citation bibliographique résolvent des cibles différentes. Vérifiez les images à syntaxe complexe sur la sortie demandée.
4. Ajoutez une formule simple comme `$x=\\frac{a}{b}$`. Exportez en DOCX et ouvrez le fichier dans Word pour contrôler que la formule compatible est modifiable comme équation. Vérifiez aussi les formules en note si votre manuscrit en contient. Lorsqu’une formule ne peut pas être convertie, Feuillets conserve son LaTeX si le texte source est disponible et signale le repli. [Composition et export](COMPOSITION-ET-EXPORT.md#équations-dans-word)

## Réviser et livrer

1. Exportez le chapitre en DOCX depuis Feuillets pour un aller-retour avec un relecteur Word. Demandez le suivi des modifications. Dans **Relecture → Révision DOCX**, analysez le retour, examinez les motifs des niveaux de confiance, puis décidez modification par modification ou par groupe proposé. Vérifiez les passages réintégrés dans le Markdown. Vous pouvez régénérer un DOCX révisé. [Réviser un manuscrit Word](HOW-TO-REVISION-DOCX.md)
2. Dans **Édition**, sélectionnez la portée définitive, puis le gabarit et les éléments de composition. Contrôlez notes, figures, légendes, renvois et bibliographie dans l’Aperçu. Vérifiez à nouveau dans le lecteur de destination. [Compatibilité et limites](COMPATIBILITE-ET-LIMITES.md)
3. Livrez le DOCX demandé ou, sur ordinateur, le PDF via l’impression système. Pour une chaîne externe, préparez un **Paquet Pandoc** contenant le Markdown et ses ressources résolues. Vous lancez ensuite Pandoc dans votre environnement.

**Résultat.** Vous disposez d’un chapitre composé et de ses sources Markdown intactes après l’export. Les modifications que vous avez explicitement acceptées en révision font partie du manuscrit.

## Expérience de validation

Deux recettes antérieures sur des builds préparatoires à 4.1.0 ont utilisé des corpus distincts. La recette scientifique a couvert le rendu des équations natives et leur réenregistrement dans Word pour Mac avec un document témoin. La recette en sciences humaines a examiné des sorties de composition et des éléments OOXML pour les citations, notes, liens et illustrations. Les corpus et pièces de ces recettes restent privés. Ces observations portent sur les scénarios vérifiés et les environnements utilisés.
