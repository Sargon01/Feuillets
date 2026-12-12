# Automatic rewrite history / Historique automatique des réécritures

<a name="historique-automatique-des-réécritures"></a>
<a name="automatic-rewrite-history"></a>

Pour un essai, activez l’option, réécrivez un passage puis clôturez l’intervention. Dans le Journal, ouvrez son avant/après, puis choisissez **Comparer à l’actuel**. Le [parcours littéraire](PARCOURS-AUTEUR.md#réviser) situe ce geste avant l’échange de relecture.

To try it, enable the option, rewrite a passage, then close the intervention. In Journal, open its before and after states, then choose **Compare to current**. The [literary workflow](AUTHOR-WORKFLOW.md#revise) places this step before collaborative review.

## Utilisation

Activez **Historique automatique** dans Réglages → Interface → Apparence.
L'option est désactivée par défaut. Réglez l'inactivité entre 1 et 1 440 minutes
(10 par défaut). Écrivez dans l'éditeur Markdown ou en Continu : chaque feuillet
possède sa propre intervention, indépendamment des autres et du jour civil.
Une reprise après le délai crée une autre intervention, même le même jour.
La fermeture de l'éditeur, un changement de projet ou le déchargement du plugin
clôture les interventions connues. Désactiver l'option conserve l'historique acquis.

L’onglet **Journal** propose la vue globale repliable
**Historique des réécritures**, avec une entrée par feuillet, dans l’ordre du
Binder (dossiers et ordre personnalisé compris). Chaque entrée affiche le titre,
le nombre d’interventions et la date de la dernière. Les groupes sont repliés par
défaut ; un clic les déplie indépendamment et leur état est mémorisé, même après
renommage ou déplacement du feuillet. L’icône de fichier permet de rouvrir le texte.

Dans un groupe ouvert, les interventions vont de la plus récente à la plus
ancienne, avec dates de début et de dernière modification, mots avant/après et
variation signée. Cliquez sur une intervention (ou activez-la avec Entrée)
pour voir son avant/après en lecture seule dans le comparateur, en mode
Changements ou Versions. Chaque groupe affiche 30 interventions à
la fois et permet de remonter plus loin. Les groupes fermés ne construisent pas
leurs lignes détaillées ; aucun état Markdown historique n’est lu pour afficher
la liste. Les historiques de feuillets supprimés restent accessibles après les
feuillets du Binder. Dans **Feuillet**, sélectionnez **Historique des réécritures** pour consulter les
interventions du document travaillé. En Continu, le panneau suit le segment sous
le curseur. La barre de retour ramène aux autres rubriques du feuillet.

Dans Feuillet et Journal, le bouton « Comparer à l’actuel » confronte le texte
à la fin d’une intervention au texte actuel du feuillet. Dans un panneau étroit,
le bouton affiche « Actuel » avec la même action.
Le comparateur indique la date de l’état historique et lit le tampon si le
document est ouvert dans l’éditeur Markdown courant. Depuis Continu, il indique
« Dernier état enregistré » lorsqu’il utilise le texte du coffre. Ouvrir une
comparaison ne demande aucune sauvegarde. Les deux modes permettent de
sélectionner et de copier un passage normalement. Les comparaisons de
l’historique sont en lecture seule. Relecture conserve « Comparer une version »
pour comparer un snapshot manuel au texte actuel, avec le même moteur.

Une reformulation à nombre de mots constant est conservée. Une simple ouverture,
une modification limitée au frontmatter, ou une intervention annulée jusqu'au
corps initial ne produit pas d'entrée. Le compte réutilise le compteur Feuillets.
L'origine indiquée dans l’infobulle de la date désigne une surface technique (Markdown, Continu, origine
externe ou indéterminée), jamais une attribution humaine ou une détection d'IA.

Les snapshots manuels restent disponibles pour comparer/restaurer un état avec
le texte actuel. Dupliquer comme nouvelle version reste une décision éditoriale.
Les ZIP restent les sauvegardes contre les pertes. L'export `.feuil` transporte un
projet et exclut ce nouvel historique personnel par défaut ; les anciens
snapshots ne changent pas de traitement. Les échanges `.feuillets`, le calendrier,
les statistiques quotidiennes et leur progression non négative, le Carnet,
Recherche et les Notes de travail conservent leurs rôles. Aucun texte de Notes de
travail n'est écrit automatiquement.

## Rewrite history and formatting marks

In **Settings → Interface → Appearance**, enable **Automatic history** (off by default), then write normally in Markdown or Continuous mode. Each sheet’s changes are grouped into interventions by a configurable inactivity period (10 minutes by default); before and after states are stored locally. A word-count change does not capture every rewording.

In **Journal**, expand sheet groups in Binder order and page through earlier interventions. In **Sheet**, open the current document’s history directly; in Continuous mode it follows the sheet under the cursor. Select an intervention to compare its before and after states, or **Compare to current** to compare its ending with the current text. Comparisons are read-only and passages can be selected and copied. The unsaved Markdown editor buffer is used when available; Continuous mode compares against the last saved state. Refreshes preserve navigation, focus and scrolling. Turning the option off keeps existing history, which is excluded from `.feuil` exports.

History lets you inspect successive steps; it is neither a guaranteed backup nor automatic restoration. **Manual snapshots** provide reference points and passage restoration; **manuscript versions** explore another editorial direction; **ZIP backups** protect against file loss. See the [history guide](REWRITE-HISTORY.md) for recovery limits.

In **Interface → Appearance**, **Show formatting marks**, or the **Show/hide formatting marks** command, displays spaces, tabs and paragraph-end marks in Markdown and Continuous editors. This optional display changes neither Markdown text nor Preview.

Navigation, focus et défilement restent stables lors des actualisations de l’historique.

## Storage and integration

The canonical folder helper resolves both structured and adopted projects:

```text
_Feuillets/RewriteHistory/
  index.json                # version 1, project UUID and sheet UUID/path/ctime/tombstone
  events/<UUID>.json         # version 1, one intervention, observed times and word counts
  states/<SHA-256>.md        # exact immutable source states, including original frontmatter
```

The namespace is fixed across interface languages. It is reserved for this
feature. Manual snapshot paths, names and discovery are unchanged; old snapshots
are never renamed, deleted or reassigned. The separate namespace cannot collide with a manual snapshot folder named after a sheet. The automatic identity index solves
homonymous sheet and timestamp collisions without modifying manuscript content.
Observed file/folder renames update identity paths; deletion tombstones the identity,
so a new file at the same path cannot inherit an observed deleted sheet's history.
Project identity stays in the project's own storage, outside plugin `data.json`.
States with identical full source content share a SHA-256 reference. There is no
automatic purge. Research, Versions, auxiliary material and folder notes are
excluded through project membership and existing folder resolvers.

`cm-rewrite-history.ts` reads `ViewUpdate.startState` and `state` for actual native
editor document changes, including undo/redo. It does not depend on a later
`vault.modify` to invent a baseline. `ScriveningsSession.handleChanges` passes the
old and new bodies of only accepted touched segments, before replacing its
in-memory document or scheduling source writes. It uses existing segment mapping,
boundary guards and saving/conflict handling.

The first pre-edit string is held synchronously and queued for immediate
persistence. Intermediate edits replace one in-memory end state. A throttled
checkpoint (approximately two seconds while writing) stores the latest text in
the pending event JSON; it does not create a Markdown snapshot per keystroke.
Closure stores the final immutable Markdown and marks the event complete. The
recorded end time is the last observed edit, not the time the inactivity timer
ran. A coarse 15-second timer detects inactivity, and every edit checks the
configured threshold itself. Concurrent divergent editor baselines close separate
chains instead of claiming an unobserved continuous transformation.

Startup recovers a pending event from its actually persisted checkpoint, marks it
as recovered, and closes it before a new intervention. It does not claim that
uncheckpointed changes survived. Merely loading or reading a manuscript primes
in-memory baselines and creates no history state. Known project files are primed
for external change detection; changes without a previously read baseline raise
a notice and create no fabricated before-state. Observed times for external
changes are detection times. Changes made while Obsidian/the plugin is not running
are not tracked, and offline renames cannot be inferred reliably without a stored
identity in the file; they may start a separate identity. Creation time helps
separate replaced paths after restart but is not a filesystem identity proof.

## Failure boundaries and privacy

All project writes are queued. `Vault.process` compares JSON against the last
observed contents and refuses a concurrent overwrite. State contents are verified
before reuse and comparison. Unsupported/corrupt JSON, missing states and conflicts
produce visible warnings rather than substituting the current manuscript for a
missing historical state. Failed jobs remain queued in memory and retry on later
checkpoints. A transient full disk does not mark an event complete until its
states and metadata are persisted. Closing views and unloading request a flush;
Obsidian does not guarantee awaiting asynchronous plugin unload on process exit.

There is necessarily a crash window before the first asynchronous disk write,
and up to the last checkpoint for subsequent edits. A forced process termination
or disk failure can leave incomplete history. The persisted pending checkpoint
is the recovery boundary, not a backup guarantee. A partial/corrupt JSON write is
reported and left untouched: keep the manuscript and history folder, resolve the
storage issue/conflict before restarting, and preserve any damaged file for
manual recovery. No automatic destructive repair or purge runs. Manuscript saves
never wait for successful history writes; a history error cannot discard or block
a Continu edit. Keep Obsidian open after a persistence warning if pending states
must be retained for retry.

History stays inside the local vault; there is no account, network request, AI,
telemetry, keystroke log or elapsed-time tracking. As with other vault data, vault
synchronisation or a ZIP backup may copy it. `.feuil` collection explicitly skips
only this reserved subtree, including when encountered through linked Research;
manual snapshots, versions and unrelated project files keep their prior behavior.
