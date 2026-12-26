![Rough Draft: No perfect lines, only faster ones.](public/assets/img/og-image.jpg)

# Rough Draft

> **No perfect lines, only faster ones.**

[![Play Rough Draft](play-the-game.svg)](https://rough-draft.games.trovster.com)

A point-to-point rally game drawn in pen on paper, built with three.js. One small car, four stages and one clock.

The car sits on soft springs, so it squats when you accelerate, dives when you brake, leans in the corners and flies off the crests. The arrow for each corner changes colour with your speed: green is flat out, yellow lift, orange brake, red brake hard.

| Stage | Length | Surface | |
| --- | --- | --- | --- |
| First Sketch | 1.8 km | Gravel | Crests and hairpins through the pines |
| Monte Carlo | 1.5 km | Tarmac | City streets between barriers: the harbour, the casino, two hairpins and a tunnel |
| White Space | 1.7 km | Snow | Over a mountain between snow banks, with little grip |
| Vanishing Point | 2.1 km | Tarmac | Fast bends and blind crests across a moor |

**Car** on the title screen paints it green, yellow, orange or red, and gives it a number from 00 to 99. That and your best time on each stage are kept in the browser.

| | Touch | Keyboard |
| --- | --- | --- |
| Steer | Buttons, left | ← / → or A / D |
| Go / brake and reverse | Buttons, right | ↑ / ↓ or W / S |
| Handbrake | Button above the brake | Space |
| Back on the road (5 s penalty) | Button above the steering | R |
| Pause | Button, top right | P or Escape |

It is an early version: one model of car, with no sound yet.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the road, the corner notes and the car, and has a bot drive every stage. `npm run build` type-checks and builds `dist/`. The icons, logo and social card are generated: see [docs/artwork.md](docs/artwork.md).

- `src/sim/`: the car, road, corner notes and clock. A new stage is an entry in `Stages.ts`: its surface, its land and a list of straights and bends. Nothing in here draws, so it all runs in the tests. The car's settings are in `CAR` in `Vehicle.ts`.
- `src/game/`: the drawing. `Ink.ts` turns the scene into pen lines, `CarModel.ts` builds the car, `Scenery.ts` builds the road, signs and trees, and `Places.ts` adds what belongs to one kind of place, such as the city.

## Credits

The car is drawn from scratch, using ZJ's [Quill - Mini cooper 1275S RALLY](https://sketchfab.com/3d-models/quill-mini-cooper-1275s-rally-ae9b8a25907d4620bdc718ed2c182dc8) ([CC Attribution](https://creativecommons.org/licenses/by/4.0/)) as a guide.
