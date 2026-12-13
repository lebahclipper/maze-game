# Firefly Hollow — a lantern-keeper maze

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/lebahclipper/maze-game/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/lebahclipper/maze-game/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

An original maze game built for the [make.fun "best maze game" bounty](https://make.fun/bounty/best-maze-game-20261212-1200).
You are the keeper of a firefly garden at night. Every level grows a fresh procedural hedge
maze: find the brass key, gather the stray fireflies, dodge the shadow moths patrolling the
paths, and reach the glowing EXIT gate before your lantern burns down.

## The game

- **Procedural mazes** — recursive-backtracker generation with braiding (loops, not just dead
  ends), seeded so a run is reproducible (`?seed=`). Five hand-tuned levels from 15×11 to
  29×19, then endless bigger mazes.
- **A way out worth finding** — the EXIT gate glows with a light beacon through the fog, but it
  is padlocked: the brass key hides in a far corner of the maze, betrayed only by a sparkle.
- **A map that fills as you go** — fog of war on the board, and a sidebar minimap that charts
  only the cells you have actually explored, with your % charted.
- **Timed and counted runs** — lantern countdown with fuel bar, step counter, score, hearts,
  firefly tally, hints, and a level-clear breakdown (time used, steps, bonus).
- **Shadow moths** patrol and hunt when you come close; a catch costs a heart and 5 seconds.
- **Collectibles & depth** — fireflies for score, 3 firefly hints per level that light the
  shortest path, sprint with stamina, pause/restart, title/win/lose screens.
- **Polish** — canvas art with lantern light, particles, smooth cell-to-cell movement, ambient
  fireflies and a moon; synthesized WebAudio effects (steps, pickups, key, win/lose) with mute.
  No assets, no network: everything is drawn and sounded in code.

## How to play

| Input | Action |
|---|---|
| WASD / arrow keys | Move |
| Click a cell | Walk there (shortest path) |
| Shift (hold) | Sprint (stamina) |
| H | Hint — fireflies light the way (3 per level) |
| P / Esc | Pause |
| R | Restart level |
| M | Mute |
| Enter | Start / next level / retry |

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Node 22+, standard library only, no build step. The game itself is static files under `game/`
and plays offline in desktop Chrome. `main.ts` stages `game/` + `screenshots/` and writes the
make.fun `dossier.json`:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are reproducible with `?shot=play|start|map|end&seed=20261213` (see `shots.json`).

## Layout

- `game/index.html` — page shell
- `game/src/game.js` — game state, rendering, input, HUD/minimap, screenshot staging
- `game/src/maze.js` — seeded RNG, maze generation, BFS distances/paths
- `game/src/audio.js` — synthesized sound effects
- `main.ts` / `serve.ts` — make.fun entrypoint / local static server
- `vendor/makefun-game.ts` — vendored make.fun dossier library (unmodified)
- `screenshots/` — real renders of the game (first by name is the cover)

MIT licensed.
