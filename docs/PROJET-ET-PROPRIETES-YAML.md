# Projet et propriétés YAML

> **Français** · [English](PROJECT-AND-YAML-PROPERTIES.md) · [Index](README.md)

La **gestion des projets** permet de configurer le projet actif et d’adapter ses champs aux propriétés YAML déjà utilisées dans un coffre.

## Réglages propres au projet

Dans **Gérer les projets…**, la configuration du projet regroupe notamment :

- objectifs ;
- statuts ;
- labels ;
- tags favoris ;
- informations du projet ;
- propriétés YAML.

Ces réglages appartiennent à la gestion du projet, pas à un onglet public **Projet** du panneau Feuillets. Fiction, Non-fiction et Libre sont des presets de création : ils proposent des valeurs initiales, mais ne bloquent pas les capacités runtime.

Lorsqu’un projet ne définit pas une valeur, Feuillets conserve un repli vers le réglage global historique. Lire un projet ne copie pas automatiquement ces valeurs dans ses métadonnées.

## Remappage YAML

Les champs logiques remappables sont :

- synopsis ;
- résumé long ;
- statut ;
- POV ;
- label ;
- objectif ;
- fil narratif ;
- personnages ;
- date.

Exemple : si votre coffre utilise `State` au lieu de `status`, vous pouvez mapper **Statut → State**.

## Ce qui n’est pas remappable

Le remappage concerne les métadonnées éditoriales listées ci-dessus. Les champs structurels et techniques comme l’ordre du Binder, l’inclusion dans la compilation, le type de fichier, le titre, `short_title` ou les tags restent gérés selon leur contrat propre.

Cette limite évite qu’un simple mapping puisse modifier la structure du projet ou détourner une propriété ayant un autre rôle.

## Priorité de lecture

Feuillets privilégie un mapping explicite du projet. Sans mapping, il continue de reconnaître la propriété canonique et ses variantes historiques sûres. Il n’utilise pas de correspondance floue susceptible de confondre deux propriétés. Une variante de casse n’est utilisée que lorsqu’elle est unique ; une configuration ambiguë doit être corrigée explicitement plutôt que devinée.

## Écriture non destructive

Lorsqu’un champ est modifié, Feuillets écrit dans la propriété mappée ou canonique appropriée via les API de frontmatter d’Obsidian. Changer le mapping **ne renomme ni ne migre automatiquement** les propriétés déjà présentes dans les fichiers. Supprimer un mapping revient simplement au comportement canonique/historique : aucune migration inverse n’est lancée.

## Portée

Le mapping appartient au projet actif. Il ne doit pas être appliqué aux fichiers d’un autre projet simplement parce qu’ils sont ouverts dans le même coffre.

## Format d’affichage des dates

Pour un dossier de comptes rendus qui utilise déjà `date_reunion`, associez cette clé à la propriété logique **Date** dans **Propriétés YAML**. Vérifiez la colonne Date du Plan avant tout tri. Les réglages de présentation s’héritent comme décrit dans [Espaces de travail](ESPACES-DE-TRAVAIL.md).

Dans le **Tableau**, le **Plan** (options de la vue ou clic droit sur l’en-tête **Date**) et la **Chronologie**, vous pouvez choisir le format d’affichage visuel des dates :

- **Long** (par défaut) : `28 août 2026` (ou selon la locale active) ;
- **Court** : `28/08/26` (en français et anglais britannique) ou `08/28/26` (en anglais américain), avec heures facultatives ;
- **ISO** : `2026-08-28` (avec heure facultative et marqueur `~` pour les dates approximatives).

Les dates partielles (`2026`, `08/2026`), historiques (années hors `1950–2049` ou avec ère `av. J.-C.` / `apr. J.-C.`, jamais raccourcies sur deux chiffres) et approximatives conservent leur précision. Ce réglage est exclusivement visuel : il ne modifie ni le YAML, ni le tri chronologique, ni les filtres temporels, est mémorisé par projet et par espace de travail, et est conservé dans les sauvegardes `.zip` ainsi que dans les paquets `.feuil`.
