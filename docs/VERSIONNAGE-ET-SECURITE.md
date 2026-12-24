# Réécriture, sauvegardes et versions

> **Français** · [English](REWRITING-BACKUPS-AND-VERSIONS.md) · [Index](README.md)

Feuillets sépare plusieurs mécanismes parce qu’ils répondent à des besoins différents.

## Historique des réécritures et caractères invisibles

Dans **Réglages → Interface → Apparence**, activez **Historique automatique** (désactivé par défaut), puis écrivez normalement dans Markdown ou Continu. Les changements de chaque feuillet sont regroupés en interventions selon le délai d’inactivité réglable (10 minutes par défaut) ; les états avant et après sont conservés localement. La variation du nombre de mots ne résume pas une reformulation.

Dans **Journal**, ouvrez les groupes repliables classés dans l’ordre du Classeur et affichez les interventions précédentes par pages. Dans **Feuillet**, ouvrez directement l’historique du document courant ; en Continu, il suit le feuillet sous le curseur. Cliquez sur une intervention pour comparer son avant/après, ou sur **Comparer à l’actuel** pour comparer sa fin au texte courant. Les comparaisons sont en lecture seule : vous pouvez sélectionner et copier un passage. Le tampon Markdown non enregistré est utilisé lorsqu’il est disponible ; depuis Continu, la comparaison utilise le dernier état enregistré. Les actualisations préservent la navigation, le focus et le défilement. Désactiver l’option conserve l’historique existant, exclu des exports `.feuil`.

L’historique permet de consulter les étapes successives, sans garantir une sauvegarde ni une restauration automatique. Les **snapshots manuels** créent des points de référence et permettent de restaurer des passages ; les **versions du manuscrit** servent à explorer une autre direction ; les **sauvegardes ZIP** protègent contre la perte de fichiers. Voir le [guide de l’historique](REWRITE-HISTORY.md) pour les limites de récupération.

Dans Markdown et Continu, utilisez le menu contextuel de l’éditeur pour **Afficher les caractères invisibles** ou **Masquer les caractères invisibles**. Le même réglage est disponible dans **Interface → Apparence** et dans la palette de commandes. Il s’applique immédiatement aux éditeurs et reste mémorisé après redémarrage. L’aperçu reste sans marques et le texte Markdown est préservé.

## Sauvegardes

Les sauvegardes ZIP protègent les fichiers du projet. Un dossier utilisé tel quel est sauvegardé dans son propre périmètre ; un projet structuré autour de `Manuscrit` peut couvrir le dossier projet qui contient ce manuscrit. Le dossier de sauvegarde est exclu de sa propre archive. La sauvegarde automatique n’écrit rien si le contenu n’a pas changé. La rotation garde les dernières archives (nombre réglable) et, avec **Garder un historique**, la dernière de chacun des 7 derniers jours sauvegardés puis une par semaine sur les 4 semaines précédentes.

Les sauvegardes ZIP récentes emportent aussi les critères actifs et les filtres enregistrés, y compris les critères temporels relatifs. Après avoir récupéré les fichiers du projet, ouvrez ce projet, rendez le ZIP accessible dans le coffre et lancez **Restaurer les filtres du projet depuis une sauvegarde ZIP**. Choisissez l’archive puis confirmez le remplacement. Les ZIP créés avant cette fonction restent utilisables pour récupérer les fichiers.

**Restaurer une sauvegarde dans un nouveau dossier** (palette de commandes ou Réglages) recrée tout le projet à côté de l’original, sans rien modifier d’existant, avec l’ordre du Classeur et les réglages du projet. Les archives antérieures à cette fonction restituent les fichiers mais pas l’ordre manuel des dossiers. Les lots de soumission ne sont pas recopiés.

Les sauvegardes ZIP incluent aussi l’ordre des colonnes et le tri du Plan pour le projet et ses espaces de travail. Pour le récupérer, ouvrez le projet et lancez **Restaurer l’ordre des colonnes et le tri depuis une sauvegarde ZIP**. Choisissez un ZIP dans le coffre, puis confirmez.

Pour récupérer les Carnets de feuillet, décompressez les fichiers du projet et ouvrez le manuscrit restauré. Placez le ZIP dans le coffre et choisissez **Restaurer les associations des Carnets de feuillet** dans son menu contextuel. Si le ZIP est masqué, activez l’affichage de tous les types de fichiers dans Obsidian. La restauration relie les Canvas présents aux feuillets dont le contenu correspond à l’archive et préserve les associations existantes. [Carnet de feuillet](HOW-TO-CARNET.md#carnet-dun-feuillet)

## Instantanés

Un instantané marque un état précis d’un feuillet ou du projet avant une réécriture risquée. Il sert de point de comparaison et de restauration.

Le flux recommandé pour une réécriture importante est simple : **prendre un instantané → réécrire normalement → Comparer une version → restaurer seulement les passages nécessaires**. L’instantané n’empêche pas l’écriture et ne remplace pas le fichier courant : il fournit un état de référence auquel revenir localement si la nouvelle direction ne convient pas.

<a name="comparateur-25"></a>

## Comparateur

Comparez un instantané ou une intervention précédente au texte actuel. Ouvrez les deux états avant de reprendre un passage. Les transferts de projet et les paquets de relecture ont des usages distincts. [Projet portable](PROJET-PORTABLE-FEUIL.md) · [Historique](REWRITE-HISTORY.md#historique-automatique-des-réécritures)

Le comparateur est désormais une vraie surface à deux vues Markdown.

### Mode Changements

Il affiche :

- ajouts ;
- suppressions ;
- remplacements ;
- **déplacements** reconnus, y compris certains couper/coller représentés initialement comme suppression + insertion.

Les suppressions et ajouts sans texte visible sur l’autre côté sont matérialisés par un repère `[…]`. Les déplacements utilisent une numérotation stable et des indications de direction.

Vous pouvez :

- aller au changement précédent/suivant ;
- double-cliquer un passage différentiel pour recentrer les deux vues ;
- restaurer un passage depuis un instantané ;
- fermer la petite carte d’action ;
- activer ou désactiver le **défilement synchronisé**.

![Le comparateur met en évidence un passage déplacé entre deux états du feuillet.](media/4.1.1/fr/comparison.png)

### Mode Versions

Le mode **Versions** retire les décorations de différences afin de lire les deux états comme deux textes ordinaires. Le changement de mode ne modifie aucun fichier.

## Nouvelle version du manuscrit

**Dupliquer comme nouvelle version** crée une copie du manuscrit sous l’espace de versions et conserve l’ordre structurel. La Recherche reste partagée afin de ne pas dupliquer inutilement la bible du projet.

**Dupliquer le projet actif avec ses ressources** crée un projet indépendant à côté de l’original, avec ses ressources et ses Carnets de feuillet. Ouvrez la copie depuis le gestionnaire de projets.

## Annotations de travail

Les annotations ne sont pas des versions. Elles servent à signaler localement un passage à reprendre et restent hors du Markdown.

Voir [Annotations de travail](ANNOTATIONS-DE-TRAVAIL.md).

## Relecture collaborative

Les retours d’un relecteur natif utilisent le même langage visuel de comparaison, mais restent liés à une session collaborative et à ses notes.

Voir [Relecture collaborative](RELECTURE-COLLABORATIVE.md).

## Révision DOCX

Les retours Word constituent encore un autre flux : Feuillets analyse les modifications suivies/commentaires du DOCX et les rattache aux fichiers Markdown lorsqu’il peut le faire avec suffisamment de confiance.

Voir [Réviser un manuscrit Word](HOW-TO-REVISION-DOCX.md).

## Quel outil choisir ?

| Besoin | Outil |
|---|---|
| Protection régulière | Sauvegarde ZIP |
| Marquer un état précis | Instantané |
| Comprendre les changements | Comparaison |
| Explorer une direction alternative | Nouvelle version |
| Laisser une remarque personnelle | Annotation de travail |
| Échanger nativement avec un relecteur Feuillets | Relecture collaborative |
| Réintégrer des retours Word | Révision DOCX |
