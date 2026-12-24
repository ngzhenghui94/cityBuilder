# Tiny Metropolis

A 3D city builder that runs in the browser, made with [three.js](https://threejs.org).

**[Play it](https://www.danielninetyfour.com/games/city-builder)**

![A metropolis of low-poly apartment blocks, office towers and factories along a river, with the city's figures along the top, a minimap on the right and the build menu along the bottom](docs/screenshot.png)

Take over a small town or start on empty land. Zone it, power it, keep it safe and solvent, and grow it into a metropolis.

## What you do

- **Zone** homes, shops and industry at light, medium or dense density. Buildings grow when they have a road, power, demand and good enough land. Anything taller than a cottage needs water too.
- **Supply** power from wind, solar, coal or nuclear plants, and water from pumps and water towers. Both run under roads and buildings.
- **Protect** the city with police and fire stations, and serve homes with clinics, schools and a university. Each covers the area around it.
- **Move** people with roads, avenues, buses and trains. Jams cost money and happiness.
- **Balance** the budget at City Hall: a tax rate for each zone type, funding for each department, and loans. More funding makes a department's buildings reach further.
- **Listen** to seven advisors, read ten map views, click any tile to see what holds it back, and follow the city's history in graphs.
- **Unlock** landmarks as the city grows. Past a certain size, homes need a stadium, shops an airport and industry a seaport to keep growing.
- **Survive** fires, tornadoes, earthquakes, a giant crab and zombies. Start one from the Disasters menu, or turn random disasters off there.
- **Pledge** a cash bond at City Hall to reach a target by a deadline. Kept pledges pay a grant and unlock more policies at once. Six town wishes add balloons to the sky.

## Controls

| Key | Action |
| --- | --- |
| `1` `2` `3` `4` | Road, avenue, rail, station |
| `J` | Winding road |
| `5` `6` | Bus line, train line (`Enter` opens the line, `Backspace` undoes a stop) |
| `7` `8` `9` | Dense homes, shops, industry |
| `0` `C` `N` | Wind turbine, coal plant, water pump |
| `O` `I` `H` `U` | Police, fire station, clinic, school |
| `P` `T` | Park, watchtower |
| `B` | Bulldoze |
| `G` `L` | City Hall, transit lines |
| `M` `V` | Show or hide the map, next map view |
| `Space` | Pause or resume |
| `Esc` | Put the tool away |
| `?` | Help |

Everything else is in the build menu. With no tool selected, click a tile to inspect it. On a touchscreen, drag to pan, pinch to zoom and tap to inspect.

Saves stay in your browser. Cities saved by older versions still load.

## Run it locally

You need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Runs the simulation, input and model tests |
| `npm run build` | Builds the game into `dist/` |
| `npm run smoke` | Plays the built game in headless Chrome. Set `CHROME_PATH` if Chrome isn't in the default macOS location |
| `node dev/economy/mayor.mjs` | Plays whole games with simulated mayors to check the balance |

`npm run build` also runs `scripts/publish.sh`, which commits and pushes the build to the author's website repo. It does nothing if that repo isn't next to this one.

## Code layout

- `src/sim/`: the simulation, with no rendering code
- `src/render/`: the three.js scene
- `src/ui/`: the HUD, dialogs and input
- `dev/economy/`: scripts for checking game balance

## Licence

[MIT](LICENSE)
