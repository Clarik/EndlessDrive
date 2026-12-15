# Endless Drive

An endless drive through a forest, in your browser. There is a winding road with a
dirt path beside it and dirt tracks linking the two, and the forest goes on in every
direction. Steering and gear changes are done with the mouse.

## Run it

Double-click `index.html`. It is a plain web page: no install, no build step and no
server, and it works offline (three.js is included in `vendor/`).

## Controls

| Action | How |
| --- | --- |
| Steer | Hold the left mouse button and drag left or right. Let go and the wheel slowly returns to centre. |
| Change gear | Hold **Shift**, move the mouse to push the stick through the H gate, then release **Shift** to engage that gear. |
| Gas / brake | **W** or **Up** / **S** or **Down** |
| Handbrake | **Space** |
| Camera | **C** switches between the chase view and the driver's seat |
| Controls hint | **H** or the button on screen shows or hides it |

Gear stick layout:

```
1   3   5
|   |   |
+---N---+
|   |   |
2   4   R
```

## How it plays

- The clutch is automatic, but the car only pulls away from a stop in **1st** or **R**.
  Asking for power in a higher gear at too low a speed stalls the engine.
- Drive into a tree and the car stops dead. In 2nd to 5th the engine stalls too:
  shift to 1st (or R) to restart it, then steer or back out and head for the road.
- Grass is slow and slippery, dirt is in between, and the road has the most grip.
- Go more than 150 m from the road and a 10 second countdown starts. Get back in time,
  or you are put back in the middle of the road, stopped and in neutral.
- The rear-view and side mirrors are small live views behind the car.

## Code

Plain JavaScript files loaded with `<script>` tags, each adding to one shared
`EndlessDrive` object:

| File | What it does |
| --- | --- |
| `src/track.js` | Where the road, path and dirt tracks are, and what surface is under a point |
| `src/forest.js` | Which trees grow in each 50 m square of the world |
| `src/steering.js` | The steering wheel: drag to turn, slow return to centre |
| `src/shifter.js` | The H-pattern gear stick |
| `src/car.js` | Engine, gears, automatic clutch, brakes, steering and tree crashes |
| `src/rescue.js` | The far-from-road countdown and putting the car back |
| `src/world.js` | Builds and removes road and forest meshes around the car |
| `src/carModel.js` | The car's 3D model |
| `src/mirrors.js` | Rear-view and side mirrors |
| `src/hud.js`, `src/input.js`, `src/main.js` | Dashboard, keyboard and mouse, and the frame loop |

`vendor/three/three.js` is three.js r187 turned into a single plain script by
`tools/to-classic.js`, so the page works from disk without a server.

## Tests

The game logic (road, forest, steering, gear stick, car physics, rescue) has tests
that run in Node.js 20 or newer:

```
npm test
```
