# Garde-fous du contrat d’interface

`npm run lint:ui` inventorie les écarts de `styles.css` et des fichiers TypeScript sous `src`. L’audit porte sur les sélecteurs répétés, les déclarations contradictoires dans un même contexte CSS, le périmètre des sélecteurs, la spécificité, les valeurs inline identifiables statiquement et les conventions de création des composants. `npm run lint:ui -- --json` produit le détail avec les lignes et les temps. `npm run lint:ui -- --prune` retire les écarts résolus lorsque l’inventaire courant ne contient aucune nouvelle violation.

`npm run test:ui-guards` injecte des écarts dans des fixtures temporaires et vérifie qu’un correctif ne peut pas compenser une nouvelle violation. `npm test` couvre la parité des six dictionnaires et la matrice Édition dans Chromium, avec le code et la feuille de style de Feuillets et une API Obsidian simulée.

Après `npm run build`, `npm run test:ui-obsidian` lance un vrai Obsidian avec profil et coffre temporaires. `FEUILLETS_OBSIDIAN_BINARY` permet de désigner l’exécutable si son emplacement diffère de celui de macOS par défaut. Le script affiche le chemin des résultats et captures sous `/tmp`. Il teste les panneaux du Classeur et de Feuillets à 250, 300 et 400 px en français et anglais et en clair et sombre. `npm run test:ui-obsidian -- --prune` retire les écarts résolus de sa baseline.

Chaque baseline identifie les écarts individuellement et garde leur nombre d’occurrences. Les baselines Playwright enregistrent aussi l’ampleur des débordements mesurés. Pour Chromium, les écarts résolus apparaissent dans le diff du test et leurs entrées peuvent être retirées de `chromium-baseline.json`. La CI compare les trois baselines à la révision de base de la pull request et refuse leur augmentation.
