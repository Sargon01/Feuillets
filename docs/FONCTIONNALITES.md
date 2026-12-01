# Feuillets — fonctionnalités par usage

> **Français** · [English](FEATURES.md) · [Index](README.md)

## Projets professionnels et réunions

- projet Libre pour les ordres du jour, les documents de Recherche, les comptes rendus et les décisions consignées en Markdown.
- filtres de dates relatifs et personnalisés, Plan trié, Chronologie et Continu chronologique pour retrouver et relire les réunions.
- export individuel en PDF sur ordinateur ou en DOCX.

[Gestion des réunions](GESTION-DES-REUNIONS.md)

## Manuscrit et structure

### Projets et compatibilité avec les coffres existants

- presets d’initialisation Fiction, Non-fiction et Libre, sans bloquer les capacités disponibles à l’exécution ;
- dossier existant utilisé tel quel ou initialisé ;
- espace auxiliaire `_Feuillets` avec compatibilité legacy non destructive ;
- initialisation adaptée à la langue active (dossiers créés en français ou en anglais) et bascule d’interface sans renommage ni réécriture des données ;
- réglages propres au projet : objectifs, statuts, labels, tags favoris ;
- statuts, labels et filtres traduits dans l’interface tout en conservant des identifiants techniques stables ;
- remappage YAML de synopsis, résumé, statut, POV, label, objectif, fil narratif, personnages et date ;
- plusieurs projets dans le même coffre ;
- export/import d’un **projet portable `.feuil`**, avec restauration de l’ordre et des réglages de projet pris en charge, sans changer le format Markdown du manuscrit.

Voir [Projet portable `.feuil`](PROJET-PORTABLE-FEUIL.md).

### Classeur

- brouillons rapides créés sous `_Feuillets/Drafts` (ou `_Feuillets/Brouillons`), nommés automatiquement d’après leur première ligne non vide et exclus de la compilation globale jusqu’à leur intégration au manuscrit ;
- déplacement guidé des brouillons vers n’importe quel dossier ou chapitre du projet avec protection contre les collisions de nom ;
- création/renommage/déplacement ;
- glisser-déposer vers la racine ;
- sélection multiple ;
- recherche titre/contenu ;
- filtres persistants par vue et combinaisons enregistrées par projet. Les menus regroupent les critères par catégorie et reconnaissent les anciennes valeurs des labels de couleur.
- aperçu configurable des feuillets ;
- structure Markdown optionnelle par feuillet : titres H1 à H6, navigation directe, repli des branches et suivi discret du titre courant ;
- déplacement vertical d’une section complète par ses titres, promotion/rétrogradation de toute une sous-arborescence par menu ou glisser horizontal, avec prise en charge ATX et Setext ;
- isolation d’un dossier et navigation vers le parent/projet ;
- ouverture dans Aperçu ou Continu ;
- association d’un dossier Recherche existant ;
- vue simple ou **double vue** : navigation du projet à gauche — **Manuscrit**, **Recherche**, **Espaces** et **Coffre** ; le volet de droite reste le Classeur de travail et reflète l’espace actif.

### Continu

- un seul éditeur continu pour plusieurs feuillets ;
- fichiers sources Markdown conservés séparément ;
- frontières protégées ;
- sauvegarde redistribuée par fichier ;
- portée fichier/dossier/sélection/projet ;
- synchronisation avec Aperçu ;
- aucun fichier composite sur disque.
- titres Markdown H1 à H6 rendus ;
- menu contextuel : Couper, Copier, Coller, notes de bas de page, **Annotation…**, **Noter une idée** et **Réorganiser le texte** ;
- réorganisation de paragraphes ou de fragments contenus dans un seul paragraphe, sans traverser de frontière de feuillet ;
- Annuler/Rétablir natifs du document Continu.

### Réorganiser le texte

- action disponible dans l’éditeur Markdown natif et dans Continu ;
- mode local à l’éditeur : survoler un paragraphe puis le glisser-déposer ;
- une sélection contenue dans un seul paragraphe peut être déplacée comme fragment ;
- point d’insertion visible, **Échap** pour quitter, une opération = une étape Annuler ;
- Markdown exact conservé.

Dans l’éditeur Markdown natif, le menu contextuel propose selon le contexte **Note de bas de page >**, **Annotation…**, **Noter une idée**, **Réorganiser le texte**, puis les actions **Feuillets : Scinder**, **Feuillets : Dupliquer** et **Feuillets : Déplacer…**.

### Carnet

- Carnet du projet, **Carnets de dossier** et **Carnets de feuillet** créés à la demande. Une copie de feuillet repart sans Carnet. La corbeille du feuillet laisse son Canvas intact. Le Plan du Binder est indisponible dans un Carnet de feuillet.
- vrai Canvas Obsidian, sans format visuel propriétaire ;
- identité du Carnet de dossier conservée lors des renommages/déplacements ;
- un dossier Recherche associé peut partager le même Carnet logique que son dossier Binder ;
- glisser-déposer depuis le Classeur ou Recherche → vraie carte de fichier, sans modifier le Markdown source ;
- capture d’idées et conversion idée → feuillet ou Recherche ;
- **Plan du Binder** interactif : Actualiser depuis le Binder, préparer la structure, puis Appliquer au Binder explicitement ;
- création/réorganisation de feuillets et dossiers depuis le Plan avec validation préalable ;
- **mindmaps** avec enfants/frères, reparentage, repli, orientation horizontale/verticale et réorganisation ;
- conversion explicite d’une ancienne branche d’Arbre d’idées en mindmap ;
- fonctionnement de base indépendant d’Advanced Canvas.

- notes libres façon Scapple et connexions par dépôt simple ou multiple ; les relations enrichies ne sont pas supprimées par le raccourci simple ;
- habillages sans cadre, contour, coins arrondis, fond coloré ou carte Canvas classique ;
- taille, alignement et couleurs de texte ; formatage d’une sélection en gras, italique, barré ou soulignement inline sur un paragraphe ;
- connexions droites, courbes ou Map, traits continus/tirets/pointillés, épaisseurs, flèches, couleurs et ancrages adaptés ;
- alignement, distribution, justification verticale et empilement ponctuel ; piles dynamiques persistantes et dissociation ;
- onglet **Carnets**, inspecteur contextuel, barre flottante et styles par défaut réservés aux futurs éléments libres ;
- commande du Plan Binder explicitement globale : manuscrit entier dans le Carnet global.


Voir [Le Carnet — des idées au manuscrit](HOW-TO-CARNET.md).

### Cartes, Plan, Chemin de fer, Chronologie

- Cartes et Plan simplifiés autour de leur rôle ;
- Plan hiérarchique avec colonnes configurables et retour à la ligne optionnel des textes longs ;
- tri naturel comme repli lorsqu’aucun ordre explicite n’est enregistré ;
- Chemin de fer pour les fils narratifs ; la première et la dernière occurrence d’un même fil peuvent naturellement servir d’ouverture et de résolution, tandis que les occurrences intermédiaires en montrent le développement. Feuillets n’attribue pas automatiquement ces rôles et ne demande pas de créer des objets narratifs séparés ;
- lorsqu’un fil apparaît pour la première fois, un marqueur de résolution en attente peut être maintenu vers la fin du projet, puis retiré lorsqu’une nouvelle occurrence réelle du même fil apparaît ; aucun rôle narratif nommé n’est attribué automatiquement ;
- Chronologie narrative/chronologique.

Dans le mode Plan, glissez l’en-tête d’une colonne, y compris **Feuillet** ou **Date**, jusqu’au repère d’insertion. Cliquez sur l’intitulé pour trier les feuillets et tirez le bord droit de l’en-tête pour ajuster la largeur. Le menu contextuel, accessible par clic droit ou appui prolongé, propose **Déplacer vers la gauche**, **Déplacer vers la droite** et **Réinitialiser l’ordre des colonnes**.

L’ordre est mémorisé par projet, même si vous masquez puis réaffichez une colonne. Un espace de travail hérite de son parent ou du projet jusqu’à sa première personnalisation. La réinitialisation rétablit l’ordre par défaut dans la portée active.

Le Classeur reste la structure de travail ; le Tableau en propose plusieurs lectures des mêmes fichiers. Les fils peuvent suivre un objet, une promesse, un conflit ou un motif à travers plusieurs feuillets, sans imposer une interprétation unique des couloirs.

### Dates documentaires

La propriété YAML `date` accepte les formes françaises, anglaises et ISO dans un même projet. Exemples : `44 av. J.-C.`, `circa March 15, 44 BCE`, `septembre 2026`, `15 September 2026 at 09:30` et `2026-09-15T09:30`. Le Plan et la Chronologie affichent les dates dans la langue de l’interface. L’anglais suit la préférence régionale du système ou du navigateur quand elle est disponible. Ouvrez une date pour modifier son texte ou utiliser les sélecteurs, avec une heure facultative et le raccourci **Aujourd’hui**. Le texte YAML est conservé jusqu’à une modification explicite.

En tri chronologique, une année seule précède les mois qu’elle contient, et un mois seul précède ses jours. Une date sans heure précède minuit pour le même jour. Les égalités gardent l’ordre du Classeur. Les dates absentes, puis les dates non reconnues, restent après les dates valides, quel que soit le sens du tri du Plan. Le Plan mémorise la colonne, le sens ou le retour à l’ordre du Classeur par projet et espace de travail. Masquer la colonne suspend son tri jusqu’à ce qu’elle soit réaffichée.

Dans le menu des filtres du Classeur, du Tableau ou de la Trame, combinez **Date** avec les critères disponibles dans cette vue. Les filtres enregistrés tels que **Cette semaine** se recalculent à partir du calendrier local. Les semaines suivent la convention régionale. Aujourd’hui, Hier et Demain exigent un jour précis. Les semaines, le mois courant et une période personnalisée incluent les dates partielles dont l’étendue recoupe la période. Par exemple, `44 av. J.-C.` recoupe les journées de mars 44 av. J.-C. Une période personnalisée accepte une ou deux bornes inclusives, historiques, naturelles ou ISO. Les filtres comparent des jours civils. Les heures et les minutes servent au tri. **Passées** et **À venir** retiennent les périodes entièrement avant ou après aujourd’hui. Une date approximative conserve sa précision écrite. **Sans date** et **Date non reconnue** sont deux critères distincts.

## Espaces et portées

- isolation d’un dossier comme portée de travail sans déplacement ni copie des fichiers ;
- possibilité de transformer tout espace en ouvrage éditorial indépendant, y compris à l’intérieur d’un autre ouvrage ;
- composition héritée du projet ou définie localement pour chaque ouvrage : pages liminaires, sommaire, bibliographie, annexes et structure du manuscrit ;
- portée feuillet, dossier, sélection ou projet selon l’action ;
- réglages locaux pris en charge avec héritage depuis le parent, le projet ou les réglages globaux ;
- Recherche, Tableau, objectifs, workflow et typographie pouvant suivre le contexte de travail ;
- Projet et Espace conservés comme couches distinctes.

Voir [Un projet, plusieurs espaces de travail](ESPACES-DE-TRAVAIL.md).

## Recherche et Contexte

### Feuillet, notes et annotations

- synopsis/résumé adaptés au type de projet ;
- notes de travail dans le panneau Feuillet ;
- propriétés ;
- notes de bas de page ;
- Contexte local ;
- annotations de travail externes au Markdown, surlignées, éditables et supprimables via **Annotation…**.

### Recherche

- catégories Fiction/Non-fiction adaptées ;
- Sources et Bibliographie rationalisées ;
- dossiers historiques et bilingues (`Recherche` ou `Research`) reconnus ;
- pièces jointes documentaires et visuelles prises en charge dans la Recherche (PDF, Word, OpenDocument, feuilles de calcul, présentations, EPUB, images, schémas Excalidraw) ;
- import direct de fichiers externes et réorganisation manuelle des dossiers et éléments de Recherche ;
- association de n’importe quel dossier existant du coffre à un nœud Binder ;
- dossiers liés externes visibles dans le panneau Recherche ;
- fichiers liés ouvrables dans un nouvel onglet ou côte à côte ;
- aucune copie/renommage/déplacement automatique de ces dossiers depuis Recherche ;
- notes Recherche libres en Markdown, sans obligation de fiche Personnage, Lieu ou Événement ;
- propriétés structurées facultatives lorsqu’elles sont utiles.

### Contexte

- passage autour du curseur rapproché de la Recherche pertinente ;
- indices locaux, lexicaux et déterministes : titres, alias, tags, contenu documentaire et informations chronologiques reconnues ;
- fiches Personnage, Lieu, Objet, Institution, Source ou autre documentation pertinente ;
- chronologie d’une fiche pouvant aider à contextualiser son état à une date pertinente, sans compréhension sémantique générale.

## Écriture

- éditeur Markdown natif conservé comme source de travail ;
- largeur, typographie, interligne, alinéas, Concentration et aides d’écriture ;
- Continu permet de travailler plusieurs feuillets comme un seul texte tout en conservant les fichiers sources séparés ;
- vrais fichiers Markdown conservés malgré les réglages visuels.

### Recherche, correction et journal

- recherche/remplacement sur feuillet, dossier, sélection, ouvrage ou projet, avec options de casse/accents, protections, prévisualisation et restauration globale contrôlée ;
- exceptions locales d’alignement, d’alinéa et d’espacement des paragraphes, stockées hors Markdown ;
- correction française directe dans l’éditeur et Continu avec Feuillets-Grammalecte facultatif ; analyse en direct limitée aux feuillets visibles dans Continu ;
- journal d’écriture, statistiques quotidiennes séparées par projet et suffixe facultatif des fichiers du journal, sans renommage des entrées existantes.

Voir [Écrire et corriger](ECRIRE-ET-CORRIGER.md).

## Références croisées internes

- insertion au curseur ou liaison d’un texte sélectionné, sans remplacer la sélection source ;
- cibles section H1–H6, image Markdown légendée, tableau Markdown et annexe reconnue ;
- numéro, type et numéro ou titre/légende ; compteurs distincts par type et contexte ;
- rendu dynamique en Live Preview et Continu, soulignement discret, infobulle, texte source révélé à l’édition ;
- conservation du texte humain si la cible est absente, ambiguë ou exclue ;
- résolution dans l’Aperçu et Markdown/DOCX/ODT/EPUB/PDF/paquet Pandoc, sans champs Word recalculables ni mutation des sources ;
- indépendance des citations bibliographiques CSL.

Voir [Références croisées](CROSS-REFERENCES.md).

## Révision et collaboration

### Relecture

Le panneau Relecture regroupe :

- **Analyse de texte** : répétitions et fournisseurs linguistiques optionnels ;
- **Relecture collaborative** : paquets `.feuillets`, notes, plusieurs feuillets, plusieurs tours ;
- **Révision DOCX** : modifications suivies/commentaires Word ;
- **Comparer une version** : instantané vs texte actuel.

### Comparateur

- ajouts, suppressions, remplacements ;
- détection de déplacements/couper-coller ;
- repères `[…]` pour les absences ;
- restauration de passage ;
- double-clic pour recentrer ;
- précédent/suivant ;
- modes Changements / Versions ;
- défilement synchronisé optionnel.

### Relecture collaborative

- portée feuillet/dossier/projet ;
- paquet portable `.feuillets` ;
- copie locale côté relecteur ;
- notes ancrées aux passages ;
- retour vers l’auteur ;
- analyse 3-way avec le manuscrit actuel ;
- appliquer/ignorer/traiter manuellement ;
- fils et tours suivants ;
- archivage local.

## Édition et publication

### Édition et composition

- onglet du panneau Feuillets ;
- modes Composition et Mise en page ;
- Première page unique dans Composition ;
- pages liminaires ;
- sommaire/table des matières/tables ;
- bibliographie et annexes ;
- structure du manuscrit ;
- composition résolue à la racine éditoriale active, afin de publier séparément articles, modules de cours, tomes ou série complète sans dupliquer les sources ;
- gabarits V2 partagés avec Aperçu/export ;
- création/duplication/renommage de gabarits ;
- import de styles Ulysses et de propriétés représentables de modèles Word.

### Rôles sémantiques et publications dérivées

- 18 rôles canoniques facultatifs, sans obligation d’annoter le texte ordinaire ;
- variantes : même document avec certains rôles exclus ;
- extractions : sections structurelles entières contenant les rôles déclencheurs ;
- collections : blocs portant les rôles choisis, avec contexte de titres ;
- variantes combinables avec une extraction ou une collection ;
- configuration par projet dans **Composition → Le manuscrit** ;
- aucune duplication du manuscrit source.

### Présentation

- rendu 16:9 du même Markdown ;
- `---` comme séparateur de diapositives ;
- compositions automatiques FLOW / SPLIT / STACK ;
- texte, images, groupes de callouts et citations longues pris en compte par la mise en page ;
- notes `[!speaker-notes]` non projetées ;
- vidéo compatible, notamment MP4 ;
- thèmes `classic`, `course`, `ivory`, `slate`, `dark` ;
- override exceptionnel Auto / flow / columns / image-left / image-right stocké hors Markdown.

### Mise en page

- Page : format, orientation, marges, miroir, colonnes, gouttière, en-tête/pied ;
- Corps : police, taille, interligne, retrait, espacement, césure, profil ;
- Titres : styles et sauts de page ;
- Citation : marges, couleur, italique, séparateur de scène.

### Aperçu

- document réellement paginé pour un feuillet, un dossier, une sélection ou le projet ;
- notes de bas de page placées au pied de la page de leur premier appel, avec espace réservé pendant la pagination ;
- appels répétés sans duplication de la définition et notes pleine largeur sous une composition multicolonne ;
- limitation connue : une note individuelle plus haute qu’une page utile n’est pas encore fragmentée ;
- aperçu Pandoc/Zotero facultatif à partir de la ressource `.bib` résolue pour l’espace actif ;
- affichage **Clés brutes**, **Auteur-date** (simplifié) ou **CSL natif**, avec citations groupées, narratives et localisateurs ;
- CSL natif via le compagnon facultatif [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) dans Live Preview, le mode Lecture, Continu, l’Aperçu paginé et PDF/DOCX/EPUB/ODT, avec rendu tenant compte des notes et de l’état des citations dans les sorties de lecture et composées ;
- Markdown source et compilé conservant la syntaxe Pandoc ; traitement CSL natif indisponible ou non sûr laissant les citations brutes visibles ;
- ressources `.bib` et `.csl` suivant le dossier Recherche associé à l’espace actif ; les deux sont requises pour le CSL natif ;
- `[@` ouvre un sélecteur BibTeX filtrable, avec références multiples et localisateurs ;
- entrées BibTeX citées visibles dans Recherche et utilisables pour la bibliographie simple de Feuillets ;
- bibliographie CSL dans l’Aperçu paginé et PDF/DOCX/EPUB/ODT lorsqu’elle est activée, avec préservation des dispositions structurées prises en charge par le moteur ;
- **Paquet Pandoc (.zip)** réunissant Markdown compilé, `.bib` requis, CSL éventuel et médias locaux pour un traitement Pandoc externe ;
- Feuillets CSL s’exécute localement dans Obsidian et reste facultatif pour Feuillets, mais doit être installé et activé séparément pour le mode CSL natif ; Auteur-date ne le nécessite pas. Une clé inconnue laisse uniquement son cluster entier brut, les autres citations valides restent rendues ; les erreurs globales conservent tout le document brut. Feuillets n’installe, ne recherche et n’exécute ni Pandoc, ni Zotero, ni Better BibTeX.

Les citations relient les sources Recherche au manuscrit. Lors d’une compilation, Feuillets peut limiter la bibliographie aux sources réellement citées dans la portée compilée.

### Export

- Markdown compilé ;
- DOCX ;
- EPUB ;
- ODT ;
- PDF desktop via impression système ;
- barre d’export compacte **Portée → Contenu → Format → Exporter** ;
- **Paquet Pandoc (.zip)** portable, facultatif, pour un flux externe utilisant un CSL final ;
- menu Contenu : document complet, extraction ou collection ;
- nom de sortie résolu automatiquement avec compatibilité legacy ;
- collisions de casse macOS gérées lors du remplacement des sorties existantes.

## Import / export

### Import Scrivener

- structure Binder/Draft ;
- textes RTF convertis en Markdown ;
- métadonnées compatibles ;
- Recherche et ressources prises en charge ;
- **ordre Scrivener persistant**, même lorsque le coffre trierait autrement.

## Local, confidentialité et formats ouverts

### Sécurité et confidentialité

- pas de télémétrie ;
- pas de service distant requis ;
- imports explicitement déclenchés ;
- relecture collaborative par fichier local explicite ;
- APIs Obsidian pour les écritures de coffre ;
- aucun Pandoc ou exécutable de conversion n’est installé, recherché ou exécuté par Feuillets.

Les tableaux DOCX et ODT sont natifs ; l’ODT incorpore les images locales PNG/JPEG/GIF/SVG prises en charge. Les limites par format sont détaillées dans [Composition et export](COMPOSITION-ET-EXPORT.md).

## Historique automatique des réécritures

Option locale regroupant les réécritures indépendamment par feuillet, avec inactivité configurable, mots avant/après, variation signée et comparaison des états conservés. Présent dans Journal, en groupes repliables suivant l’ordre du Binder, et dans Feuillet pour le document travaillé ; Relecture conserve « Comparer une version » pour les snapshots manuels. Une simple consultation, une modification de métadonnées ou un corps finalement inchangé ne crée pas d’entrée. Distinct des snapshots manuels, versions, backups ZIP et relectures. Exclu par défaut du partage `.feuil`. [Détails et limites de récupération](REWRITE-HISTORY.md).

## Historique des réécritures et caractères invisibles

Dans **Réglages → Interface → Apparence**, activez **Historique automatique** (désactivé par défaut), puis écrivez normalement dans Markdown ou Continu. Les changements de chaque feuillet sont regroupés en interventions selon le délai d’inactivité réglable (10 minutes par défaut) ; les états avant et après sont conservés localement. La variation du nombre de mots ne résume pas une reformulation.

Dans **Journal**, ouvrez les groupes repliables classés dans l’ordre du Classeur et affichez les interventions précédentes par pages. Dans **Feuillet**, ouvrez directement l’historique du document courant ; en Continu, il suit le feuillet sous le curseur. Cliquez sur une intervention pour comparer son avant/après, ou sur **Comparer à l’actuel** pour comparer sa fin au texte courant. Les comparaisons sont en lecture seule : vous pouvez sélectionner et copier un passage. Le tampon Markdown non enregistré est utilisé lorsqu’il est disponible ; depuis Continu, la comparaison utilise le dernier état enregistré. Les actualisations préservent la navigation, le focus et le défilement. Désactiver l’option conserve l’historique existant, exclu des exports `.feuil`.

L’historique permet de consulter les étapes successives, sans garantir une sauvegarde ni une restauration automatique. Les **snapshots manuels** créent des points de référence et permettent de restaurer des passages ; les **versions du manuscrit** servent à explorer une autre direction ; les **sauvegardes ZIP** protègent contre la perte de fichiers. Voir le [guide de l’historique](REWRITE-HISTORY.md) pour les limites de récupération.

Dans **Interface → Apparence**, **Afficher les caractères invisibles**, ou la commande **Afficher/masquer les caractères invisibles**, affiche les espaces, tabulations et marques de fin de paragraphe dans Markdown et Continu. Cette option facultative ne modifie ni le texte Markdown ni l’aperçu.

Le menu contextuel propose aussi **Afficher les caractères invisibles** ou **Masquer les caractères invisibles**.

## Dossier éditorial et soumissions

- composition indépendante et gabarit propre à chaque note éditoriale.
- configurations réutilisables du compositeur, PDF composite ou séparés et DOCX séparés.
- avec [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) ou ultérieur, préparation avec ou sans lettre, personnalisation par destinataire, suivi et archivage des versions envoyées.

## Fiabilité des exports

- PDF sur ordinateur avec indication de préparation et fermeture du cycle d’impression liée aux événements du dialogue natif.
- contrôle de la structure minimale des PDF éditoriaux intégrés ou détectés dans la destination attendue.
- DOCX avec familles de polices personnalisées H1–H6 et traitement correct des segments liminaires sans chemin lors de la génération des signets.

[Composition et export](COMPOSITION-ET-EXPORT.md)
