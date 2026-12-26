# Hard CPU for Historical Tactica — design

## Intent

Make "Hard" the most difficult CPU in Historical Tactica. Today Hard is only a label:
it plays exactly like Normal. Hard gets its own decision-making, written from scratch.
The `historical-tactica-coach` skill is a starting point for its strategy; anything
that makes Hard stronger is welcome.

Historical Tactica is a third-party game. The task is to add this CPU, not to fix or
change the game.

## Goals

- Hard is as strong as we can make it: development continues until new versions stop
  beating the previous version.
- Hard beats every existing CPU (Easy, Normal, Aggressive, Formation, Strategic) in most
  CPU vs CPU matches.
- The other difficulties behave exactly as before.

## Non-goals

- Reusing any existing CPU's decision logic (Strategic, Normal, Aggressive, Formation, Easy).
- Changing the other CPUs, fixing game bugs, or adding a new menu option name.

## Anti-goals

- Editing existing game code beyond one added script line per release page.
- Cheating: hidden information (enemy army choices before reveal, unrevealed blessing
  faces) or skipping rules. Hard plays through the same controls as everyone else.
- Freezing a match. With nothing worth doing, Hard ends its Summer.
- Keeping a change that did not prove itself in matches.

## What Hard uses from the game

Allowed, because these are rules and controls, not strategy:
- Rules: legal moves and their AP cost (`cpuRoutes`, `attackTargets`), exact combat odds
  (`calculateCombatContext`, `exactKillChance`), grades (`displayCombatPreviewProbability`,
  `tacticalAdvantageGrade`), game state (units, AP, Supply, VP, season).
- The existing machinery that carries out a chosen move (selecting the unit, clicking
  March / Attack / the target tile).

Not allowed: any function that decides what to do for another CPU (`cpuStrategic*`,
`cpuAggressive*`, `cpuExperimental*`, `cpuEasyAction`, the Normal priority code in
`cpuChooseAction`, `cpuBestCombat`, `cpuTerritorialAction`, formation planners).

## Constraints

- Game changes: one new file `Historical-Tactica/CPU/GPR_GeneralRules/GPR_Hard.js`, plus one
  `<script src="CPU/GPR_GeneralRules/GPR_Hard.js"></script>` line after the last script tag in
  each of the three `Game.*.html` pages.
- The new file replaces global functions by assignment (`cpuChooseAction`, `cpuAttackAllowed`,
  `cpuTick`). For a Hard faction it decides; for every other faction it calls the saved original.

## How Hard decides

Each time it must act, Hard lists every legal move for every unit, gives each a value in
expected VP, subtracts the danger it creates, and plays the best. It ends Summer when no
move is worth more than 0.

**Value of a move** (starting weights, tuned by matches):

| Move | Value |
|---|---|
| Raid the enemy main base | 10 |
| March towards a raid tile | 10 ÷ turns still needed |
| Attack | chance × kill VP (3 in the open, 5 garrison) |
| Village Supply | 1 + Supply worth |
| Take / hold a town or outpost | 2 per remaining round |
| Block a bridge exit | 2 per round per own site behind it |
| Flank (move so a later attack improves) | the gain in the later attack's value |

**Danger (one move ahead):** after a candidate move, Hard checks every enemy unit that
could attack each of our units next turn, using the same exact odds, and subtracts
chance × the VP the enemy would gain. This stops Hard from leaving units exposed.

**Limits from the coach skill:** never attack below grade B unless the danger check says
the unit is lost anyway; Resupply on a roll ≤ 3 (with Supply ≥ 1) or on 4 with Supply ≥ 2;
before an enemy Last Stand, keep a friendly unit next to every garrison.

**Spring and setup:** Spring Resupply as above. Army selection and deployment for Hard
use the game's defaults at first; a Hard army choice is added only if matches show it helps.

## How we know it works

A test page (`tests/hard-cpu/`) runs fast CPU vs CPU matches at Instant speed and records
winner, turns, VP and CPU warnings. Every change is measured:
- **Ladder:** the new Hard plays the previous Hard; the change stays only if it wins more.
- **Field:** Hard plays every existing CPU; results are logged.
- Development stops when three changes in a row bring no gain.
- Safety: no stalls or CPU warnings; saves load as Hard; the other CPUs' results stay as before.

## Left to the builder

Weight values (tuned by the ladder), number of matches per comparison (suggest 20).
