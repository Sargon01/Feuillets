# Recherche et dossiers associés

> **Français** · [English](RESEARCH-AND-LINKED-FOLDERS.md) · [Index](README.md)

L’espace **Recherche** rassemble la documentation utile au manuscrit sans imposer une structure encyclopédique. Il peut utiliser les dossiers Feuillets habituels, les anciens emplacements reconnus pour compatibilité, et des dossiers existants situés ailleurs dans le coffre.

## Racine Recherche

Lorsqu’une racine Recherche doit être créée, les nouveaux projets utilisent le nom correspondant à la langue active de l’interface : `_Feuillets/Recherche` en français ou `_Feuillets/Research` en anglais. Les formes existantes et les dossiers historiques restent reconnus tels quels ; basculer la langue de l’interface ne renomme jamais de dossier sur disque.

## Associer un dossier existant

Depuis le Classeur, un dossier ou un feuillet peut être associé à **n’importe quel dossier existant du coffre**. Le dossier associé :

- reste à son emplacement d’origine ;
- n’est ni copié ni renommé ;
- peut être situé hors du projet actif ;
- apparaît dans le panneau Recherche sous les dossiers liés.

Un même dossier lié à plusieurs nœuds du Classeur n’a pas besoin d’être dupliqué dans l’interface.

## Dossiers liés externes : lecture et navigation

Un dossier lié situé hors de l’espace Recherche du projet est traité comme une source documentaire externe. Feuillets peut afficher son arborescence et ses fichiers, mais n’en prend pas l’administration.

Pour un fichier Markdown lié, les actions de navigation permettent notamment :

- **Ouvrir dans un nouvel onglet** ;
- **Ouvrir côte à côte**.

Les actions d’écriture structurelle restent absentes depuis ce point d’entrée : pas de renommage, duplication, suppression ou glisser-déposer par Feuillets.

## Dossiers Recherche internes

Les dossiers réellement gérés dans l’espace Recherche du projet conservent leurs outils habituels : création, organisation, renommage, duplication, corbeille et déplacement lorsque l’opération est autorisée.

Cette distinction évite qu’une simple association transforme un dossier documentaire existant en dossier administré par Feuillets.

## Pièces jointes et import de fichiers

Pour citer une pièce locale admissible, commencez dans **Références**. Si un PDF, DOCX ou EPUB éligible n’a pas encore de fiche Source, le sélecteur peut proposer de la créer. Vérifiez titre, auteur, fichier et page avant d’insérer la citation. [Du corpus au chapitre de thèse](PARCOURS-THESE.md) · [Citations BibTeX et fiches Source](CITATIONS-BIBTEX-ET-PANDOC.md)

L’espace Recherche ne se limite pas aux notes Markdown. Il prend en charge un large éventail de pièces jointes documentaires et visuelles :

- **Documents** : PDF, Word (`.doc`, `.docx`), OpenDocument (`.odt`), texte enrichi (`.rtf`) ;
- **Feuilles de calcul** : Excel (`.xls`, `.xlsx`), OpenDocument (`.ods`), données tabulaires (`.csv`, `.tsv`) ;
- **Présentations et livres numériques** : PowerPoint (`.ppt`, `.pptx`), OpenDocument (`.odp`), EPUB ;
- **Visuels et schémas** : images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`) et dessins Excalidraw.

Le menu d’ajout rapide (`+`) et les actions de ligne permettent d’importer directement des fichiers externes dans un dossier de Recherche ou d’y créer des sous-dossiers. Vous pouvez également réorganiser manuellement les éléments et dossiers de Recherche pour structurer vos sources selon vos besoins.

## Projet, Espace et projets Libres

Sans espace isolé, la Recherche conserve son comportement de **Projet** : elle montre la documentation commune du projet.

Lorsqu’un dossier est isolé, la portée **Espace** peut être consultée séparément de la portée Projet. Elle utilise la Recherche effective du dossier actif :

- association directe au dossier ;
- sinon association héritée d’un ancêtre ;
- si aucun dossier Recherche local ou hérité valide n’existe, la Recherche du projet sert de repli à la vue Espace.

Une Recherche de dossier frère n’est jamais fournie à l’espace courant. L’héritage suit les ancêtres et ne traverse pas les branches. Projet et Espace restent des couches distinctes : deux catégories portant le même nom ne sont pas fusionnées physiquement.

Dans les **projets Libres**, la Recherche harmonise l’affichage à la racine du projet : lorsqu’un dossier apparaît déjà dans **Recherche du projet**, il n’est pas dupliqué inutilement dans **Recherches liées**. Les associations elles-mêmes restent intactes et conservent toute leur visibilité dès que vous isolez un espace de travail. Deux dossiers distincts portant le même nom ne sont jamais confondus.

Les grandes rubriques **Recherche du projet**, **Recherche de l’espace** (lorsqu’elle possède un en-tête) et **Recherches liées** sont intégralement repliables et dépliables par clic sur leur en-tête. Leur état de repli est mémorisé indépendamment selon le projet, l’espace et la portée consultée. Une indentation progressive accompagnée de guides verticaux distingue les grandes rubriques, les dossiers de premier niveau, les sous-dossiers, les documents et les fiches Markdown, aussi bien pour les dossiers internes qu’externes.

Voir [Un projet, plusieurs espaces de travail](ESPACES-DE-TRAVAIL.md).

## Lecture active et ressources documentaires externes

Fidèle au positionnement **« Le texte avant le système »**, Feuillets n’est pas une GED : son approche consiste à **centraliser les usages sans centraliser les données**. Vos dossiers d’archives, corpus PDF, supports de cours ou bibliothèques liées restent à leur emplacement d’origine — sans copie ni prise de contrôle par le plugin — tout en devenant directement exploitables pour la lecture et la rédaction de fiches de lecture dans le contexte de vos projets, espaces et feuillets.

### Lecture active (documents internes et externes)

Inspirée de la méthode des fiches de lecture, la **Lecture active** facilite les conditions matérielles du travail intellectuel sans jamais automatiser la lecture (aucune extraction automatique, aucun résumé automatique, aucun moteur d’annotation propriétaire).

Pour tout PDF — qu’il se trouve dans **Recherche du projet**, **Recherche de l’espace**, un **dossier lié dans le coffre** ou un **dossier externe hors du coffre** —, l’action **Ouvrir avec sa fiche de lecture** (icône `book-open`) :

- ouvre simultanément le **PDF à gauche** et sa **fiche Source éditable à droite**, en plaçant le focus dans l’éditeur ;
- réutilise les volets existants lorsque le PDF ou la fiche est déjà ouvert, sans jamais remplacer un document en cours d’édition sans rapport ;
- propose la création d’une fiche à partir du modèle `Sources.md` du projet si aucune fiche n’existe, l’ouvre directement si une fiche existe, ou affiche un sélecteur désambiguïsé si plusieurs fiches sont associées ;
- utilise **exclusivement le lecteur PDF natif d’Obsidian** pour les PDF internes au coffre, et la visionneuse PDF native de Chromium (`<embed type="application/pdf">` sur URL Blob temporaire révoquée à la fermeture) pour les PDF externes sur ordinateur.

**Navigation bidirectionnelle :** depuis toute fiche Source contenant un lien vers un PDF externe ou interne (en mode Source, Aperçu en direct, Mode lecture ou Continu), le clic droit sur le lien propose l’ouverture côte à côte du PDF à gauche tout en conservant la fiche Source ouverte à droite (avec en complément Aperçu, Ouvrir l’original et Copier le lien pour les PDF externes). Le clic gauche habituel et le menu contextuel natif d’Obsidian sont intégralement préservés.

### Parité des fiches Sources pour les documents internes et liés

Tous les formats documentaires citables (PDF, Word, ODT, RTF, EPUB, HTML, texte) situés dans Recherche du projet, Recherche de l’espace et les dossiers liés du coffre disposent des mêmes actions que les documents hors coffre : retrouver et ouvrir les fiches associées, relier à la fiche ouverte ou à une fiche existante du contexte, créer une fiche ou une autre fiche Source. Toute nouvelle fiche issue d’un document lié est créée dans le dossier `Sources` canonique du projet ou de l’espace actif (jamais dans la bibliothèque liée, même si celle-ci porte le nom `Sources`), avec la propriété YAML `attachments` et un lien interne cliquable ; les fiches préexistantes restent intactes sans migration automatique, et les dossiers techniques (instantanés, sauvegardes, corbeille) sont exclus.

### Consultation intégrée et mémoire de lecture des PDF externes (ordinateur)

- **Aperçu flottant** : les PDF externes disposent au survol et au focus du même bouton œil que les PDF internes, ouvrant un aperçu flottant sans copier le fichier dans le coffre.
- **Ouverture côte à côte** : l’action **Ouvrir côte à côte** du menu contextuel ouvre le PDF dans un véritable volet Obsidian adjacent avec son vrai nom d’onglet ; le clic simple sur le nom continue d’ouvrir l’original dans l’application système.
- **Mémoire de lecture** : une action discrète marque-page dans l’en-tête du volet PDF ou de l’aperçu flottant permet de mémoriser manuellement un numéro de page (stocké localement dans IndexedDB par identité réelle du document, jamais par URL Blob temporaire) afin de rouvrir automatiquement le PDF à `#page=N`, y compris après redémarrage d’Obsidian.
- **Arborescence propre** : les fichiers techniques du système (`.DS_Store`, `Thumbs.db`, `desktop.ini`, `._*`) sont masqués automatiquement sans jamais être supprimés sur disque.

### Associer un dossier ou un document externe

Sur Obsidian ordinateur, vous pouvez associer un dossier ou un document situé hors du coffre :

- depuis **Recherche → Dossiers**, via le menu des dossiers, pour l’associer au projet, à l’espace de travail ou au feuillet actif ;
- depuis le **menu Recherche du Classeur**, pour associer une ressource à un dossier ou un feuillet précis ;
- par **glisser-déposer** depuis le gestionnaire de fichiers du système (Finder, Explorateur…) directement dans **Recherche → Dossiers**.

### Racines documentaires réutilisables et glisser-déposer

Un dossier externe peut être enregistré comme **racine documentaire réutilisable**. Une fois mémorisée sur cet appareil :

- vous pouvez la parcourir depuis le menu des dossiers et associer l’un de ses sous-dossiers ou documents sans ressaisir le chemin ;
- lors d’un glisser-déposer depuis le système, Feuillets résout automatiquement le chemin relatif dès que l’élément déposé appartient à une racine déjà connue ;
- l’arborescence est explorée à la demande et en lecture seule : Feuillets ne lit pas le contenu des fichiers lors du parcours, ne les télécharge pas et ne les modifie pas.

Ouvrir un document confie son URL locale à Obsidian et au système d’exploitation (un fichier stocké uniquement dans un nuage synchronisé peut alors être téléchargé par le système).

### Fiches Sources associées aux documents externes

Pour prendre des notes, résumer ou citer un document externe, le menu du document permet de travailler avec des **fiches Sources** Markdown ordinaires dans le dossier Recherche contextuel du projet :

- ouvrir les fiches Sources déjà associées au document ;
- créer une nouvelle fiche Source à partir du modèle Sources du projet ;
- ajouter le document à la fiche Source ouverte ou la plus récemment utilisée dans le projet.

Chaque fiche Source reste un fichier Markdown standard contenant la propriété YAML `external_documents` et un lien `file:///` vers l’original.

### Réautorisation, détachement et oubli définitif des racines

- **Réautoriser après redémarrage** : les permissions d’accès accordées via l’API Web peuvent expirer ou nécessiter une confirmation après un redémarrage d’Obsidian. Le menu de la ressource permet de renouveler l’autorisation en un clic, de corriger un chemin ou de relocaliser une racine déplacée.
- **Détacher** : retire uniquement l’association entre la ressource externe et le contexte courant (projet, espace ou feuillet). Les fichiers originaux et les fiches Markdown restent intacts.
- **Oublier définitivement une racine** : accessible depuis les menus existants (y compris pour une racine qui n’est plus associée à aucun contexte), cette action supprime la mémorisation locale du chemin et du handle IndexedDB sur cet appareil. Si la racine possède encore des associations actives, Feuillets vous en informe et demande confirmation avant de les retirer. Les fichiers originaux et les fiches Sources Markdown ne sont jamais supprimés.

### Limites connues des ressources externes et de la mémoire de lecture

- **Mémorisation manuelle de la page (PDF externes)** : les API Web publiques de Chromium ne permettent pas de récupérer automatiquement la page courante dans `<embed type="application/pdf">` ; la page à reprendre doit donc être mémorisée via l’action marque-page pour être restaurée automatiquement à `#page=N`. Pour les PDF internes, Feuillets s’appuie sur le comportement natif du lecteur PDF d’Obsidian (en transmettant `#page=N` lorsqu’il figure dans un lien).
- **Première saisie du chemin pour une racine inconnue** : pour des raisons de sécurité, les API Web utilisées par Obsidian ne transmettent pas le chemin absolu d’un dossier ou d’un fichier externe nouvellement choisi ou déposé. Pour une racine inconnue, Feuillets peut donc demander une saisie unique du chemin absolu ; une fois la racine mémorisée, tous ses sous-dossiers et documents sont résolus automatiquement.
- **Renouvellement des autorisations** : l’accès en lecture à un dossier externe peut devoir être réautorisé après redémarrage d’Obsidian.
- **Liens absolus** : les chemins locaux et les liens `file:///` inscrits dans les fiches Sources sont absolus et propres à l’appareil ; si un fichier est déplacé, le lien Markdown peut nécessiter une mise à jour.
- **Ordinateur uniquement pour le hors coffre** : l’exploration et la consultation intégrée des ressources situées hors du coffre s’appuient sur des API disponibles sur Obsidian ordinateur. Sur mobile, les fiches Sources Markdown et la Lecture active sur les PDF internes du coffre restent pleinement disponibles, tandis que les commandes d’exploration externe sont masquées.

## Espaces dans la double vue

Dans la double vue du Classeur, **Recherche** représente la couche commune du projet et **Espaces** regroupe les racines Recherche explicitement associées à des dossiers du Binder.

**Espaces** est un groupe virtuel de navigation. Il ne crée pas de dossier physique, ne déplace ni ne copie les dossiers Recherche et ne fusionne pas leur contenu avec la Recherche du projet. Un dossier associé peut donc rester physiquement sous la racine Recherche tout en apparaissant dans ce groupe.

## Recherche associée et Contexte

L’association sert aussi au **Contexte** du panneau Feuillet. Les dossiers proches du feuillet ou de son chapitre peuvent fournir des références explicites et des correspondances de contenu sans obliger à déplacer la documentation vers `_Feuillets/Recherche`.

Voir [Contexte](How-to-Contexte-Feuillets.md).

## Recherche et Coffre dans la double vue

La double vue du Classeur propose également un accès léger **Coffre**. Les deux mécanismes ne jouent pas le même rôle :

- **Recherche associée** = documentation explicitement reliée au manuscrit et exploitable par les outils de contexte ;
- **Coffre** = navigation libre pour consulter n’importe quel autre document du vault.

Parcourir le Coffre ne crée aucune association Recherche automatiquement.
