# Mode Continu

> **Français** · [English](CONTINUOUS-MODE.md) · [Index](README.md)

Le mode **Continu** permet d’écrire plusieurs feuillets comme un seul manuscrit sans fusionner les fichiers.

## Principe

Vous ouvrez un fichier, un dossier, une sélection ou une portée depuis le Classeur. Feuillets construit un document continu dans **un seul éditeur CodeMirror**.

Chaque feuillet reste pourtant un vrai fichier Markdown séparé. Les séparations sont visibles mais protégées ; Feuillets redistribue les modifications dans leurs fichiers source.

![Deux chapitres de Candide ouverts dans un même éditeur Continu.](media/4.1.1/fr/continuous-poster.png)

[Éditer deux chapitres en Continu](https://sargon01.github.io/feuillets-site/fr/#demo-continuous)

## Ce que Continu évite

- aucun fichier composite technique dans le coffre ;
- aucune duplication du manuscrit ;
- aucun lot de dizaines d’onglets Obsidian ;
- aucune conversion vers un format propriétaire.

## Ouvrir Continu

Depuis le Classeur ou le Plan :

- cliquez sur un dossier ou utilisez **Ouvrir en continu** selon le contexte ;
- une sélection peut former une portée commune ;
- l’isolation d’un dossier permet de concentrer ensuite les autres actions sur ce sous-ensemble ;
- depuis le **Plan** (menu des filtres ou options du Plan), ouvrez la portée courante — avec son filtre actif et son tri par date éventuel — directement en Continu.

## Ordre chronologique et filtrage

Les commandes **Filtrer les feuillets** et **Ordre d’affichage** sont accessibles depuis le **menu contextuel du Continu** (clic droit dans l’éditeur), le **menu natif de l’onglet** (clic droit sur l’onglet) ainsi que l’en-tête de la vue lorsqu’il est affiché :

- **Ordre d’affichage** : **Ordre du Classeur** (par défaut), **Ordre chronologique croissant** ou **Ordre chronologique décroissant**, selon le même comparateur de dates que le Plan et la Chronologie (dates partielles, heures, dates historiques ; feuillets sans date ou à date invalide placés en fin dans l’ordre du Classeur).
- **Filtres** : critères partagés (statut, étiquette, point de vue, progression, tag, filtres temporels dynamiques comme *Aujourd’hui*, *Cette semaine*, *Passées*, *À venir*, période personnalisée) et filtres enregistrés du projet.

Le changement d’ordre est **strictement visuel** : il ne modifie ni le Classeur, ni les fichiers, ni l’ordre de compilation des exports. Tant qu’aucun filtre ni tri chronologique n’est actif, l’interface reste entièrement dégagée ; dès qu’un filtre ou un tri chronologique est appliqué, un bandeau compact rappelle les critères actifs, le nombre de feuillets affichés et propose une réinitialisation rapide. Lorsqu’aucun feuillet ne correspond, un état vide explicite permet d’ajuster ou réinitialiser les critères.

Les préférences (ordre et filtres) sont mémorisées par projet et de manière indépendante pour chaque espace de travail déclaré, et conservées dans les sauvegardes `.zip` ainsi que les exports/imports `.feuil`. Tout changement de filtre ou d’ordre sauvegarde d’abord les modifications en attente (et s’interrompt sans perte en cas de conflit) ; une modification de propriété enregistrée actualise la sélection une fois les écritures du Continu terminées. La réinitialisation du bandeau efface les filtres et conserve le tri choisi.

## Éditer

Depuis un [dossier de réunions](GESTION-DES-REUNIONS.md), filtrez une période dans le Plan et ouvrez la sélection filtrée en Continu. Passez à l’ordre chronologique. Les feuillets du Classeur gardent leur ordre. Corrigez un compte rendu et rouvrez son fichier pour vérifier où la modification a été enregistrée.

Pour modifier les options de Disposition, utiliser le traitement du collage d’image ou appliquer les options typographiques basées sur les touches, ouvrez le feuillet dans l’éditeur Markdown natif. [Compatibilité et limites](COMPATIBILITE-ET-LIMITES.md)

Le texte est réellement éditable de bout en bout. Les frontières entre feuillets ne peuvent pas être supprimées ou déplacées comme du texte ordinaire. Une modification à l’intérieur d’un segment est enregistrée dans le fichier source correspondant.

Les titres Markdown de H1 à H6 sont rendus dans Continu. Le menu contextuel propre à Continu propose Couper, Copier, Coller, les notes de bas de page, **Annotation…**, **Noter une idée** et **Réorganiser le texte**.

### Réorganiser le texte

**Réorganiser le texte** active un mode local à l’éditeur. Survolez un paragraphe pour le déplacer par glisser-déposer, ou déplacez une sélection contenue dans un seul paragraphe comme fragment. Le point d’insertion est indiqué visuellement ; **Échap** quitte le mode et chaque déplacement forme une seule étape Annuler.

Le Markdown exact est conservé. Dans Continu, un paragraphe ou un fragment reste dans son feuillet source : aucun déplacement ne traverse une frontière de feuillet. Annuler/Rétablir restent ceux du document Continu.

## Continu et Aperçu

Continu peut travailler à côté de l’**Aperçu** sur la même portée. Les corps modifiés sont reflétés dans l’Aperçu et la navigation/correction de portée reste synchronisée sans créer un nouvel Aperçu à chaque changement.

## Quand l’utiliser

Continu est utile pour :

- relire un chapitre entier en gardant la possibilité de corriger ;
- écrire à travers plusieurs scènes sans changer de fichier ;
- vérifier les transitions ;
- travailler sur un recueil ou une sélection ;
- conserver la structure du Classeur tout en retrouvant la sensation d’un long document.

## Références, citations et correction

**Référence croisée…** fonctionne au curseur ou sur une sélection. Les valeurs résolues suivent la portée Continu ; le curseur dans une référence révèle le texte humain. Le soulignement pointillé et l’infobulle identifient les références valides sans en faire des liens cliquables. Après modification externe d’un source non modifié localement, les marques périmées sont retirées ; recomposez la portée pour charger le nouveau contenu. Voir [Références croisées](CROSS-REFERENCES.md).

Les citations bibliographiques Pandoc restent distinctes : `[@` et **Recherche → Références → Citer** utilisent le contexte du feuillet courant. L’insertion respecte le mode parenthétique ou note de bas de page choisi ; une citation déjà dans une note reste dans celle-ci. Le frontmatter et les frontières des feuillets sont protégés. Voir [Citations BibTeX et CSL](CITATIONS-BIBTEX-ET-PANDOC.md).

La correction linguistique en direct peut suivre les feuillets réellement visibles avec un fournisseur facultatif. Pour rechercher/remplacer globalement, ouvrez un feuillet Markdown et fermez les vues Continu contenant les cibles avant application ou restauration. Voir [Écrire et corriger](ECRIRE-ET-CORRIGER.md).
