![Rough Draft: No perfect lines, only faster ones.](public/assets/img/og-image.jpg)

# Rough Draft

> **No perfect lines, only faster ones.**

[![Play Rough Draft](play-the-game.svg)](https://rough-draft.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/rough-draft/)

A rally game drawn in pen on paper, built with three.js. Six rally cars, eight stages and one clock.

The car sits on soft springs, so it squats when you accelerate, dives when you brake, leans in the corners and flies off the crests. The arrow for each corner changes colour with your speed: green is flat out, yellow lift, orange brake, red brake hard.

Your **co-driver** calls bends a few seconds ahead. One is the tightest numbered bend and six is the fastest. Square turns and hairpins get their own calls. Listen for crests, jumps, bridges, the tunnel, the final lap and the finish. The calls come earlier when you need more room to brake.

| Stage | Length | Surface | |
| --- | --- | --- | --- |
| First Sketch | 1.1 miles | Gravel | Crests and hairpins through the pines |
| Monte Carlo | 0.9 miles | Tarmac | City streets between barriers: the harbour, the casino, two hairpins and a tunnel |
| White Space | 1.0 mile | Snow | Over a mountain between snow banks, with little grip |
| **Cross Hatch** | 1.1 miles | Gravel | Special stage: a showground, with grandstands and tents |
| Vanishing Point | 1.3 miles | Tarmac | Fast bends and blind crests across a moor |
| Loose Leaf | 0.9 miles | Mud | A twisting lane through an autumn wood, under fallen leaves |
| Dry Point | 1.0 mile | Sand | Long slides and big crests between desert rocks |
| **Final Draft** | 1.2 miles | Tarmac | Special stage: a stadium in the middle of a town |

Most stages run from one place to another. A special stage is two laps of a figure of eight, which crosses itself on a bridge: over it, then under it.

Every stage can be driven by **day or night**: the switch is on the stages screen. At night you see about 70 metres of road in the headlights, and whatever the street lamps, windows and floodlights show. Road signs shine back from further away. Day and night have separate best times.

**Car** on the title screen is where you choose one, paint it green, yellow, orange or red, and give it a number from 00 to 99:

- **Mini Cooper S**, with four extra lamps, and spare wheels on the roof
- **Subaru Impreza WRC**, with scoops on the bonnet and roof, and a wing on the boot
- **Audi Quattro**, with two extra lamps in the grille and four on the bumper
- **Toyota Celica**, with an oval headlight in each wing
- **Peugeot 205 T16**
- **Lancia Delta HF**

The car turns slowly while you choose. Drag left or right to turn it yourself, or stop it with the pause button.

They only look different: they all drive the same, so a best time is a best time in any of them. Your car, your choice of day or night and your best times are kept in the browser.

| | Touch | Keyboard |
| --- | --- | --- |
| Steer | Buttons, left | ← / → or A / D |
| Go / brake and reverse | Buttons, right | ↑ / ↓ or W / S |
| Handbrake | Button above the brake | Space |
| Back on the road (5 s penalty) | Button above the steering | R |
| Horn | Button, top right | H |
| Co-driver on or off | Headset on the title and pause screens | V |
| Sound on or off | Button on the title and pause screens | M |
| Pause | Button, top right | P or Escape |

It is an early version.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the road, the corner notes, the car and the sounds, and has a bot drive every stage. `npm run build` type-checks and builds `dist/`. The icons, logo and social card are generated: see [docs/artwork.md](docs/artwork.md).

- `src/sim/`: the car, road, corner notes and clock. A new stage is an entry in `Stages.ts`: its surface, its land and a list of straights and bends. With `laps` it is a circuit, so its pieces have to end where they began, and cross once: `Road.ts` finds the crossing and builds the ramps. `CoDriver.ts` builds the spoken notes from the same corners as the signs and estimates whether a crest will launch the car at the approach speed. Nothing in here draws, so it all runs in the tests. The car's settings are in `CAR` in `Vehicle.ts`.
- `src/game/`: the drawing. `Ink.ts` turns the scene into pen lines, by day or in the light of the headlights, `CarModel.ts` builds a car and `Cars.ts` has the shape and fittings of each one, `Scenery.ts` builds the road, signs and trees, and `Places.ts` adds what belongs to one kind of place, such as the city. `Sound.ts` mixes four recordings of an engine to match the revs.

## Credits

The cars are drawn from scratch, without badges or sponsors. The Mini uses ZJ's [Quill - Mini cooper 1275S RALLY](https://sketchfab.com/3d-models/quill-mini-cooper-1275s-rally-ae9b8a25907d4620bdc718ed2c182dc8) ([CC Attribution](https://creativecommons.org/licenses/by/4.0/)) as a guide.

The co-driver's voice was generated with OpenAI Sound. The 25 calls are packed into `pacenotes.mp3` for offline play. `CALLS` in `Sound.ts` gives the start and end of each phrase in seconds.

The other sounds are cut from these recordings. The engine's were also brought to a steady pitch, so that they loop.

| Sound | From | Licence |
| --- | --- | --- |
| Engine, idling | [A 1976 Mini Cooper](https://freesound.org/people/Dokuta_Gerovv/sounds/686742/) by Dokuta_Gerovv | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Engine, pulling | [Renault 19 underhood acceleration](https://freesound.org/people/lovretta/sounds/141240/) by lovretta | CC0 |
| Gravel and snow | [Car driving on gravel](https://freesound.org/people/kyles/sounds/637162/) by kyles | CC0 |
| Tyres and knocks | [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney, with the skid by [Landeplage](https://github.com/Landeplage) | CC0 |
| Starting up, and the horn | [Mixkit](https://mixkit.co/free-sound-effects/car/) | [Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree): not to be passed on by themselves |
