# Hayate Coast

A 3D open-world racing game that runs in a browser tab, with Xbox controller, keyboard and touch
controls, thirteen cars, and online play for up to eight people. It is an original game set on a fictional Japanese coast.

## Play

```bash
npm install
```

```bash
npm start
```

Then open http://localhost:8080. Online play needs the single-file build or the claude.ai page.

## Make the single-file version

```bash
npm run build
```

This writes `dist/hayate-coast.html`, which runs from disk with a double-click and needs no server.

## Test

```bash
npm test
```

Drives every car and runs computer-only races on every event, without a browser.

## Where things are

| Path | What it is |
|---|---|
| `src/` | The game: world, physics, rendering, sound, menus |
| `src/online.js`, `src/net.js`, `src/net-peer.js` | Online play: shared driving, the claude.ai room link, the direct link |
| `src/touch.js` | On-screen controls for phones and tablets |
| `src/vehicle.js` | Car list and handling figures |
| `tools/cars/defs/` | The shape of each modelled car |
| `tools/cars/` | The car-body modelling kit |
| `assets/` | Packed models, textures and fonts |

Rebuild the car models after editing a shape (all of them, or name one):

```bash
npm run cars -- toro
```

Quick studio pictures of a car while you work on it (needs Playwright):

```bash
node tools/cars/preview.mjs toro qrsf 12 car.png
```

`npm run assets` rebuilds the original downloads into `assets/`. It needs the raw source files, which
are not in this repository; the packed results are.

## Credits

- Original four cars: "Car Concept" by Eric Chadwick and Darmstadt Graphics Group, from the Khronos glTF
  Sample Assets, based on a model by Unity Fan. CC BY 4.0. Modified: repainted, simplified, logos
  removed, new kits, plates and driver added.
- Trees, bark, leaves, rocks and ground textures: EZ-Tree by Daniel Greenheck, MIT.
- three.js, MIT. PeerJS, MIT.
- Barlow Condensed by The Barlow Project Authors, SIL Open Font License 1.1.
- Licence texts for the font and the tree assets are in `licenses/`.
- The other nine cars were modelled from scratch for this game under made-up names. Some are tributes to
  famous shapes. The game has no connection with any car maker.
