# Plan des captures — Feuillets

La présentation publique de Feuillets repose d’abord sur trois démonstrations du workflow réel :

> **Organiser → Écrire → Finaliser**

soit :

> **Classeur → Continu → Aperçu / Édition → export**

Les trois démonstrations principales utilisent le projet de démonstration intégré **Candide** afin de montrer un même manuscrit dans un environnement cohérent.

## Les trois démonstrations principales

### 1. Organiser — Classeur

**Fichier :** `feuillets-classeur.gif`

Cette démonstration montre le Classeur en usage réel.

Elle permet notamment de voir :

- la structure du manuscrit Candide ;
- la navigation dans le Classeur ;
- le double panneau ;
- l’isolation d’un dossier ;
- le retour à la structure du projet ;
- les vues étendues ;
- l’ouverture avec Aperçu.

**Message principal :**

> Mon livre reste structuré en fichiers et dossiers dans Obsidian, mais Feuillets me permet de le parcourir et de l’organiser comme un manuscrit.

Le GIF est volontairement conservé plutôt qu’une capture statique : plusieurs fonctions importantes du Classeur ne peuvent être comprises sur une seule image.

---

### 2. Écrire — Continu

**Fichier :** `feuillets-continu.gif`

Cette démonstration montre Candide dans le mode **Continu**.

Elle doit rendre visible le principe central :

- le Classeur conserve les différents feuillets du manuscrit ;
- ces feuillets restent des fichiers Markdown séparés ;
- Continu les présente comme un seul espace d’écriture.

**Message principal :**

> Mes chapitres restent des fichiers Markdown séparés, mais je peux écrire mon livre comme un seul manuscrit.

Cette démonstration constitue la preuve visuelle principale du mode Continu.

---

### 3. Finaliser — Édition + Aperçu

**Fichier :** `feuillets-edition-apercu.gif`

Cette démonstration montre le passage du manuscrit à sa finalisation.

Elle montre notamment :

- l’ouverture avec Aperçu ;
- le document paginé ;
- l’espace Édition ;
- les réglages de Composition / Mise en page ;
- l’accès aux différents formats d’export.

**Message principal :**

> Je peux voir, préparer et exporter le livre sans quitter Feuillets.

---

## Cohérence du triptyque

Les trois démonstrations :

- utilisent Candide ;
- montrent le vrai Feuillets dans Obsidian ;
- utilisent la même apparence générale ;
- ne contiennent pas de montage promotionnel ajouté ;
- démontrent un comportement réel plutôt qu’une liste de fonctions.

Elles racontent ensemble :

1. **Organiser** — Classeur ;
2. **Écrire** — Continu ;
3. **Finaliser** — Aperçu / Édition / export.

Aucune quatrième démonstration principale n’est requise.

## Captures secondaires

Les images ou GIF existants consacrés notamment à :

- la concentration ;
- la mosaïque des vues structurelles ;
- la comparaison ;
- l’import Scrivener ;
- l’écosystème ;
- l’Aperçu ;
- la création du premier projet ;

peuvent rester présents dans le README ou la documentation lorsqu’ils correspondent encore à l’interface actuelle.

Ils montrent la profondeur de Feuillets mais ne constituent pas la démonstration principale du produit.

Ils ne doivent pas être refaits uniquement pour harmoniser le marketing.

## Captures documentaires

Les autres surfaces peuvent recevoir des captures dans leur documentation spécialisée uniquement lorsqu’une illustration apporte réellement quelque chose au texte.

Cela peut notamment concerner :

- Cartes ;
- Plan ;
- Recherche ;
- annotations ;
- Relecture ;
- comparaison ;
- propriétés YAML ;
- Composition détaillée ;
- Première page ;
- Mise en page ;
- Présentation.

Il n’existe plus de liste de dix-neuf captures marketing prioritaires.

## Captures obsolètes

Une capture doit être remplacée ou supprimée lorsqu’elle montre une interface ou un vocabulaire qui n’existe plus.

Sont notamment obsolètes les captures montrant :

- l’ancien Inspecteur avec Notes / Édition / Analyse ;
- l’ancienne Révision DOCX sous Édition ;
- l’ancien espace Édition à trois onglets incluant Export ;
- Première page dupliquée dans Mise en page ;
- l’ancien bouton export rapide du Classeur ;
- l’ancien essai de Vault à gauche filtrant ou isolant le Binder.

L’âge d’une capture n’est pas un motif suffisant pour la refaire : seule son exactitude visuelle compte.

## Ordre public

L’ordre narratif principal est :

1. **Classeur — Organiser**
2. **Continu — Écrire**
3. **Édition + Aperçu — Finaliser**

Les autres fonctions viennent ensuite.

## Règle de validation

Avant toute intégration dans README.md ou README-fr.md :

1. vérifier que les trois GIF définitifs existent dans `docs/` ;
2. vérifier leur nom ;
3. vérifier qu’ils affichent le vrai Feuillets actuel ;
4. vérifier qu’aucune donnée personnelle n’est visible ;
5. vérifier qu’ils restent lisibles dans une page GitHub.

Les trois démonstrations sont déjà intégrées aux README et au site. Leur présence ne vaut pas validation de leur conformité à l’interface actuelle.

## Recette visuelle à préparer pour 3.7.0

Les fichiers existants sont conservés : aucune capture artificielle ni animation de substitution n’est ajoutée par l’audit documentaire. Les prises de vue ci-dessous doivent être réalisées dans Obsidian réel, avec un projet de démonstration et sans données personnelles.

| Priorité | Scène à montrer | Contrôles visibles |
|---|---|---|
| Haute | Carnet comme atelier de notes | Onglet Carnets, contextes, notes sans cadre/contour/fond, cartes de fichiers, inspecteur |
| Haute | Relier des idées | Dépôt simple et multiple, retour des notes à leur position, relations existantes préservées |
| Haute | Organiser les notes | Alignement/distribution ; empilement ponctuel comparé à une pile dynamique après édition ; dissociation |
| Haute | Préparer le livre | Mindmap, conversion d’idées, Plan Binder global et application explicite |
| Haute | Référence croisée en Live Preview et Continu | Insertion au curseur/sur sélection, texte source révélé, infobulle et numéro après changement de portée |
| Moyenne | Recherche/remplacement multifeuillets | Portée, résultats, Avant/Après, confirmation et annulation dédiée |
| Moyenne | Édition et publication | Réglages locaux de paragraphe, actualisation conservant les champs, renvois dans l’Aperçu, tableaux DOCX/ODT et images ODT dans le lecteur réel |

Revoir `feuillets-classeur.gif`, `feuillets-continu.gif` et `feuillets-edition-apercu.gif`, ainsi que leurs copies sous `assets/` dans le site : vocabulaire, onglet Carnets, géographie actuelle de Relecture et Édition. Les PNG de Concentration, Aperçu, comparaison, import et vues narratives restent à comparer à l’interface avant de les certifier actuels.

Les nouvelles sections Carnet et Références du site utilisent du texte et des liens de guides tant qu’aucune prise de vue fiable n’est disponible. Les captures de contrôle du site lui-même servent à vérifier sa mise en page ; elles ne remplacent pas ces captures produit.

## Préparation des médias 4.1.0

La prochaine recette commence par quelques scènes. Vérifier la lisibilité et l’édition des sources en Continu, le passage d’une idée du Carnet au manuscrit, puis la comparaison dans l’historique des réécritures. Comparer les variantes FR/EN et les encodages avant d’étendre le catalogue. Le manifeste du chantier identifie notamment CTN-01, NTE-01 et HIS-01. Enregistrer les scènes dans Obsidian avec des projets fictifs ou publiables et utiliser Word réel pour les vérifications qui lui sont propres. Les GIF actuels restent disponibles jusqu’à validation de leurs remplaçants.
