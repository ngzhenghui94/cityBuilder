# Tiny Metropolis

A 3D city builder that runs in the browser, made with [three.js](https://threejs.org).

**[Play it](https://www.danielninetyfour.com/games/city-builder)**

![A town of low-poly houses, shops and factories beside a river, with the build tools along the bottom](docs/screenshot.png)

You start with a small town and some cash. Zone homes, shops and industry, keep the power on, and run buses and trains so people can get to work.

- **Town wishes:** six one-time goals that pay cash and add balloons to the sky.
- **City Hall:** pledge a cash bond to reach a target by a deadline and hold it for several days in a row. Succeed and you get the bond back plus a grant. Miss it and you lose the bond.
- **Policies:** housing grants, business grants, air filters and free transit, each with a cost. Keeping pledges unlocks more policy slots.
- **Schools and clinics:** they need power and a road, and only help homes within reach.
- **Zombies:** an optional outbreak to hold off with watchtowers.

## Controls

| Key | Action |
| --- | --- |
| `1` `2` `3` `4` | Road, avenue, rail, station |
| `5` `6` | Bus line, train line (`Enter` opens the line, `Backspace` undoes a stop) |
| `7` `8` `9` | Homes, shops, industry |
| `0` `C` | Wind turbine, coal plant |
| `P` `U` `H` `T` | Park, school, clinic, watchtower |
| `B` | Bulldoze |
| `G` `L` `V` | City Hall, transit lines, services map |
| `Space` | Pause or resume |
| `Esc` | Put the tool away |
| `?` | Help |

On a touchscreen, drag with no tool selected to pan, and pinch to zoom.

Saves stay in your browser.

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

`npm run build` also runs `scripts/publish.sh`, which commits and pushes the build to the author's website repo. It does nothing if that repo isn't next to this one.

## Code layout

- `src/sim/`: the simulation, with no rendering code
- `src/render/`: the three.js scene
- `src/ui/`: the HUD, dialogs and input
- `dev/economy/`: scripts for checking game balance

## Licence

[MIT](LICENSE)
