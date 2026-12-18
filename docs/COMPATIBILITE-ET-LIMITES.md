# Compatibilité et limites

[English](COMPATIBILITY-AND-LIMITS.md) · [Documentation](README.md) · Feuillets 4.5.0

## Plateformes

Feuillets 4.5.0 requiert Obsidian 1.13.0 ou ultérieur. Les fonctions marquées « accessibles » sur mobile sont déduites des manifestes et des chemins du code. Leur disponibilité ne constitue pas un résultat de recette sur appareil. Les rapports de [validation](README.md#archives-et-notes-de-version--archives-and-release-notes) nomment les environnements et scénarios effectivement observés.

| Plateforme | Flux et contraintes |
|---|---|
| macOS | Le flux ordinateur donne accès au Classeur, Continu, Composition, révision DOCX, import Scrivener et PDF par impression. Des recettes antérieures documentent des scénarios ciblés sous Obsidian, et sous Word pour Mac pour certains DOCX. |
| Windows | Même flux prévu sur ordinateur. Contrôlez le rendu DOCX dans votre suite et les réglages du dialogue d’impression Windows. Cet ensemble documentaire ne rapporte pas une recette complète sur Windows. |
| Linux | Même flux prévu sur ordinateur. Pour le DOCX, vérifiez dans le lecteur choisi les équations, champs et styles, en particulier si le document est destiné à Word. Le dialogue et le pilote déterminent les possibilités d’impression. |
| iOS | Classeur, Continu, Recherche, Aperçu et exports non imprimés sont accessibles d’après le code. En **Révision DOCX**, sélectionnez un fichier déjà dans le coffre. L’exploration des ressources externes hors du coffre (commandes masquées ; les fiches Sources Markdown restent accessibles), l’import Scrivener, le correcteur Grammalecte et l’impression PDF du manuscrit ou du Dossier éditorial sont indisponibles. L’impression depuis Présentation dépend de la WebView. Aucune recette physique iOS documentée ici. |
| Android | Même périmètre déduit, avec les sélecteurs de fichiers et gestes propres à Android. Les menus, la manipulation Canvas, l’import depuis un emplacement externe et l’impression de Présentation restent à vérifier sur appareil. L’exploration des ressources externes hors du coffre est indisponible (les fiches Sources Markdown restent accessibles). Aucune recette physique Android documentée ici. |

### Lecture active et ressources documentaires externes

L’exploration et la consultation intégrée des dossiers et PDF externes (hors du coffre) sont disponibles sur **Obsidian ordinateur uniquement** via les API Web standard (`FileSystemFileHandle.getFile()`, URL Blob temporaire révoquée à la fermeture et `<embed type="application/pdf">`, sans Node.js ni API privée Electron). Elles obéissent aux limites suivantes :

- **Mémoire de lecture des PDF externes** : les API Web publiques de Chromium ne donnant pas accès à la page courante du lecteur intégré, la mémorisation de la page est manuelle (action marque-page) et sa reprise est automatique à l’ouverture (`#page=N`). Pour les PDF internes au coffre, Feuillets utilise exclusivement le lecteur PDF natif d’Obsidian.
- **Première saisie du chemin** : pour une racine inconnue, les API Web ne fournissent pas le chemin absolu d’une sélection ou d’un glisser-déposer ; une saisie unique peut être demandée. Une fois la racine mémorisée, ses sous-dossiers et documents sont résolus automatiquement.
- **Renouvellement des autorisations** : l’accès en lecture accordé à un dossier externe peut devoir être réautorisé après un redémarrage d’Obsidian.
- **Liens absolus** : les chemins locaux et les liens `file:///` inscrits dans les fiches Sources sont absolus et propres à l’appareil ; un déplacement du fichier peut nécessiter leur mise à jour.
- **Mobile** : les commandes d’exploration et de consultation hors coffre sont masquées sur mobile, tandis que les fiches Sources Markdown et la Lecture active sur les PDF internes du coffre restent pleinement accessibles.

Voir [Recherche et dossiers associés](RECHERCHE-ET-DOSSIERS-ASSOCIES.md#lecture-active-et-ressources-documentaires-externes).

La réorganisation de texte dans Continu reste interne au même feuillet. Ses frontières protègent les fichiers sources. Utilisez l’éditeur Markdown natif pour les commandes de **Disposition**, le traitement du collage d’image et les options typographiques qui s’appuient sur les touches. Consultez le [guide Continu](MODE-CONTINU.md) avant un remplacement global ou une restauration.

## Sorties de composition

| Format | Couverture, lettrines et images | Notes, équations et structure de page |
|---|---|---|
| PDF | Couverture pleine page et lettrines. Le moteur paginé peut rapprocher l’image et sa légende et réduire une grande image pour la faire tenir. Vérifiez le cadrage et les images complexes dans l’Aperçu et le PDF. | Pagination, notes en bas de page, marges miroir et en-têtes et pieds selon le gabarit. Les très longues notes peuvent dépasser la hauteur utile. Le sommaire composé ne reçoit pas les numéros de l’Aperçu. Impression système sur ordinateur. |
| DOCX | Couverture et lettrines prises en charge. Titres avec police de gabarit, figures et légendes converties lorsque la structure et le format image le permettent. Contrôlez les attributs ou galeries Pandoc complexes et les formats d’image qui exigent un repli. | Notes natives et équations natives Word lorsque convertibles. Les formules non prises en charge conservent le LaTeX lorsqu’il est disponible. La pagination est calculée dans Word. Actualisez ses champs de table des matières. En-têtes et pieds pairs/impairs et marges miroir n’ont pas la parité avec l’Aperçu paginé. |
| EPUB | Texte réajustable. Images compatibles et légendes selon le rendu. Couverture pleine page et lettrines omises. | Notes dans le flux exporté, avec les liens pris en charge. Le fichier de navigation pointe vers le flux principal. La pagination et les en-têtes dépendent du lecteur. |
| ODT | Styles, tableaux et images locales compatibles. Couverture pleine page et lettrines omises. | Notes OpenDocument. Contrôlez disposition et navigation dans votre lecteur. Les marges miroir, la pagination exacte de l’Aperçu et les équations natives de Word ne sont pas garanties en ODT. |
| Markdown | Texte compilé avec les éléments retenus dans la portée et les liens ou syntaxes conservés selon le mode. | La pagination, la couverture et les en-têtes sont du ressort du moteur de rendu qui ouvre le fichier. |
| Paquet Pandoc | Archive avec le Markdown, les réglages et les ressources bibliographiques et de média résolues. | La génération finale relève de votre installation de Pandoc. Vérifiez les ressources et le rapport de citations éventuel. |

En PDF, l’impression physique sans bordure dépend du papier, de l’imprimante et de son pilote. L’imposition **2 × A5 sur A4** et les [supports de Présentation](PRESENTATION.md) sont deux réglages distincts. La Présentation propose deux, quatre ou six diapositives par page. Vérifiez la taille papier et l’échelle dans le dialogue système.

Feuillets protège les syntaxes prises en charge lors de la compilation et de la correction typographique. Les renvois Pandoc intégrés couvrent `fig:` et `sec:`. Les renvois natifs couvrent aussi les tableaux et annexes admissibles. La conversion d’une image, d’un groupe de citations ou d’une équation dépend de sa syntaxe et du format choisi. Un localisateur de citation Pandoc qui inclut un lien Markdown imbriqué peut rester brut en composition. [Composition et export](COMPOSITION-ET-EXPORT.md) · [Renvois](CROSS-REFERENCES.md) · [Citations](CITATIONS-BIBTEX-ET-PANDOC.md)

### Images Markdown et Pandoc

Pour une illustration DOCX, privilégiez une image locale JPEG, PNG, GIF ou BMP. Une image Markdown telle que `![Carte](carte.png){#fig:carte width=50%}` peut conserver son bloc d’attributs à la compilation. Les identifiants de figure servent aux [renvois](CROSS-REFERENCES.md#renvois-pandoc). La conservation de la syntaxe ne garantit pas la reprise de chaque attribut par Word. Ouvrez le DOCX pour contrôler taille, légende et ordre des images, notamment pour plusieurs images sur la même ligne ou une légende contenant un lien. La couverture pleine page a son propre flux de conversion.

### Directives locales de disposition (`layout.json`)

Accessibles par clic droit (**Disposition**) depuis l’éditeur Markdown et l’Aperçu sans modifier le texte source :

- **Largeur, alignement et placement d’image (`image-layout`)** : reproduits en Aperçu/PDF et en DOCX (tableau natif 2 colonnes sans bordure pour *Image à gauche* / *Image à droite*). Les images internes aux blocs sémantiques prennent en charge la largeur et l’alignement dans tous les formats (y compris `{width=N%}` dans le paquet Pandoc). En ODT et EPUB, la largeur et l’alignement sont appliqués et le placement côte à côte se replie proprement en bloc vertical.
- **Appariement côte à côte de deux blocs sémantiques (`pair-with-next`)** : reproduit en 2 colonnes égales alignées par le haut en Aperçu/PDF (repli vertical automatique sans perte de contenu en cas de dépassement de page) et en DOCX (tableau natif 2 colonnes sans bordure, sans `cantSplit` lorsqu’une paire dépasse une page). En ODT, EPUB, Markdown et Pandoc, les deux blocs se replient proprement dans l’ordre du Markdown sans fuite de marqueur.
- **Zones de réponse collectives (`[!questions]`)** : modes *Automatique*, *Aucune*, *Nombre de lignes uniforme* et *Hauteur uniforme* reproduits en Aperçu, PDF, DOCX, ODT et EPUB (sans effacer les réglages individuels).
- **Encadrement des blocs sémantiques (`block-frame` et `semanticRoleFrames`)** : modes *Sans encadrement*, *Encadrement simple* et *Encadrement avec fond* (respectant les couleurs sémantiques et le mode monochrome d’impression) reproduits en Aperçu/PDF, DOCX (cadre natif sans `cantSplit`, fusionné dans la cellule en cas de paire côte à côte), ODT et EPUB. Les blocs volumineux dépassant une page entière restent fractionnables sans troncature silencieuse.
- **Maintien avec le bloc suivant (`keep-with-next`)** : respecté en Aperçu/PDF (avec repli sûr en flux normal si le groupe dépasse une page), DOCX (`<w:keepNext/>`), ODT (`fo:keep-with-next="always"`) et EPUB (`break-after: avoid`).
- **Dépassement de hauteur en PDF** : lorsqu’un bloc indivisible dépasse la hauteur utile d’une page, une notification native signale les pages concernées au moment de l’export PDF.

## Compagnons

| Avec Feuillets seul | Avec le compagnon activé |
|---|---|
| Fiches Source, BibTeX, auteur-date léger, paquet Pandoc. | **Feuillets CSL 0.1.5** rend un style CSL et sa bibliographie localement. Les locales embarquées sont `en-US` et `fr-FR`. Un appel peut rester brut si ses ressources ou sa locale ne sont pas utilisables. |
| Statistiques du texte et analyse littéraire, Relecture et Révision DOCX. | **Feuillets Grammalecte 1.1.3** fournit correction et analyse linguistique en français, sur ordinateur. |
| Documents autonomes, compositeur, préparation des fichiers à transmettre, PDF sur ordinateur et DOCX. | **Courrier 0.2.2** fournit lettres, contacts et suivi intégré des soumissions, avec ou sans lettre. L’utilisateur effectue l’envoi. L’impression PDF Courrier est indisponible sur mobile. |

Le [guide des compagnons et intégrations](COMPAGNONS-ET-INTEGRATIONS.md) précise l’installation et la contribution facultative d’Advanced Canvas et d’Excalidraw, ainsi que l’import bibliographique depuis des outils externes.

## Transfert et conservation

| Format | Ce qu’il transporte et usage |
|---|---|
| [`.feuil`](PROJET-PORTABLE-FEUIL.md) | Transférer et réimporter un projet. Emporte son arborescence et les métadonnées et ressources prises en charge, dont des Carnets, des ouvrages, des dossiers Recherche explicitement associés et les images de couverture accessibles. Réglages globaux, historique automatique, sauvegardes et réglages ou contacts Courrier indépendants restent à transférer séparément selon le cas. |
| [`.feuillets`](RELECTURE-COLLABORATIVE.md) | Échanger les textes d’une relecture asynchrone et son retour. ZIP lisible. Les empreintes SHA-256 vérifient l’intégrité des textes de base. Le format ne chiffre pas le texte et ne fournit pas d’authentification. |
| [ZIP de sauvegarde](VERSIONNAGE-ET-SECURITE.md#sauvegardes) | Conserver une copie du projet pour récupération et préserver les métadonnées que l’outil de sauvegarde enregistre. Vérifiez les sources et réglages nécessaires à votre restauration. |
| [Paquet Pandoc](CITATIONS-BIBTEX-ET-PANDOC.md) | Transmettre un manuscrit compilé et ses ressources à une chaîne de conversion externe. |

## Règles d’interprétation et fonctions internes

- **Contexte** retrouve des fiches et passages par noms, alias, tags et correspondances lexicales. Les états sont comparés à l’année. Les alertes actives de naissance, décès, anachronisme explicite et borne basse `validFrom` sont décrites dans le [guide Contexte](How-to-Contexte-Feuillets.md). Le traitement de `validTo` du moteur de dates n’est pas raccordé à ce panneau.
- Les options internes de recherche par expression régulière et conservation automatique de la casse ne sont pas des réglages de la barre de recherche. L’emplacement d’index de composition est réservé. Les blocs Relations du Carnet relèvent de la compatibilité avec des fichiers plus anciens. Le processeur Markdown [`genealogy`](CHRONOLOGIE-ET-COHERENCE.md#bloc-markdown-de-généalogie) se saisit dans une note. Aucune commande dédiée ni parité d’export n’est établie.
- La documentation indique séparément une capacité déduite du code, un cas présent dans les tests et une recette effectivement réalisée. Les résultats d’un environnement ne s’étendent pas à tous les formats ou toutes les plateformes.

[Confidentialité](../PRIVACY.md) · [Sécurité](../SECURITY.md)
