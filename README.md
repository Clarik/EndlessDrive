# Endless Drive

An endless drive through a forest, in your browser. There is a winding road with a
dirt path beside it and dirt tracks linking the two, and the forest goes on in every
direction. Steer with the mouse or the keyboard, and change gear yourself or let the automatic do it.

## Run it

Double-click `index.html`. It is a plain web page: no install, no build step and no
server, and it works offline (three.js is included in `vendor/`). It needs a browser with 3D
graphics (WebGL), which every current one has.

## Controls

Click the game first: the mouse pointer is locked to it and hidden, so it never runs
into the edge of the screen. **Esc** frees the mouse. If the browser refuses the lock,
the normal pointer still works.

There are two control modes. **M** switches between them.

| | Mode 1: mouse steering | Mode 2: keyboard steering |
| --- | --- | --- |
| Steer | Hold the left mouse button and drag left or right. Let go and the wheel slowly returns to centre. | Hold **A** or **D** (or **Left** / **Right**). Let go and the wheel eases back to centre. At speed the keys turn the wheel less and more slowly (18% of lock at 150 km/h). |
| Change gear | **E** one gear up, **Q** one gear down (R, N, 1 to 5) | Hold **Shift**, move the mouse through the H gate, release **Shift**. The stick stays in its gear, so a tap of Shift changes nothing. |

In both modes:

| Action | How |
| --- | --- |
| Gas / brake | **W** or **Up** / **S** or **Down** |
| Handbrake | **Space** locks the rear wheels: at speed, steer with it held and the rear slides round; when stopped it holds the car |
| Gearbox | **T** switches between manual (the default) and automatic |
| Vehicle | **V** cycles Car (the default), Big SUV, Bus, Truck and Motorbike |
| Course | **K** cycles Straight, Semi straight (the default), Lost in the forest, Ocean road, Mountain road, Normal road and Runway |
| Self-driving | **P** turns it on and off; any steering, pedal or gear input also takes control back |
| Camera | **C** switches between the chase view and the driver's seat |
| Controls hint | **H** or the button on screen shows or hides it |
| Shadows | **G** turns them off and on. Until you use it, they go off by themselves if the game runs below 30 frames a second. |
| Sound | **0** turns it off and on; **-** and **+** (the **=** key) make it quieter and louder. The speaker button and slider at the top right do the same. |

The game keeps your vehicle, course, gearbox, control mode, camera and whether the hint
is showing, in the browser, and starts with them next time.

Gear stick layout (one gate unit is about 30 pixels of mouse movement):

```
1   3   5
|   |   |
+---N---+
|   |   |
2   4   R
```

### Manual or automatic

With the automatic you only choose **D**, **N** or **R**: **E** / **Q** in mode 1, or
the stick in mode 2, where any forward gear means D. It then picks 1st to 5th itself,
but it is lazy on purpose so that shifting yourself pays off. It shifts up early (70% of
the redline), pauses 0.6 s on every shift, waits before kicking down when you floor it,
and holds the engine back in 5th. On a straight road that comes to:

| | 0 to 100 km/h | Top speed |
| --- | --- | --- |
| Manual, shifting near the redline | about 7.5 s | about 207 km/h |
| Automatic | about 10 s | about 185 km/h |

The numbers are named constants at the top of `src/gearbox.js`.

## Vehicles

**V** puts you in the next vehicle, stopped and in neutral on the road where you were.
They all use the same controls, gearboxes, handbrake and self-driving, but each has its
own weight, engine, gears, grip, size and steering, so each drives differently:

| Vehicle | 0 to 60 km/h | Top speed | Turning circle | What it is like |
| --- | --- | --- | --- | --- |
| Motorbike | about 2.3 s | about 230 km/h | about 3.3 m | Light and very quick, sharp steering, leans into bends |
| Car | about 3 s | about 207 km/h | about 9 m | The all-rounder |
| Big SUV | about 3.6 s | about 190 km/h | about 12 m | Heavy and tall: strong, but slower steering and less grip |
| Bus | about 13 s | about 92 km/h | about 24 m | Long: swing wide in bends, and change down for hills |
| Truck | about 15 s | about 85 km/h | about 21 m | The heaviest and slowest, with very low 1st and 2nd gears for climbing |

(Manual gearbox, changing up near the redline, on a flat road. The motorbike has a
reverse gear too, so it can back out of trees.) The numbers for each vehicle are in
`src/vehicles.js`; the chase camera, driver's view and mirrors move to suit each one.

## How it plays

- The clutch is automatic, but with the manual gearbox the car only pulls away from a stop in **1st** or **R**.
  Asking for power in a higher gear at too low a speed stalls the engine.
- Drive into a tree and the car stops dead. In 2nd to 5th the engine stalls too:
  shift to 1st (or R) to restart it, then steer or back out and head for the road.
  The automatic restarts in 1st by itself. Only brushing past a tree costs a little speed.
- Grass is slow and slippery, dirt is in between, and the road has the most grip.
  Steer harder than the grip allows and the front tyres slide and scrub off speed.
- Courses: **Straight** has long straights and a wider road; **Semi straight** winds;
  **Lost in the forest** is a narrow lane with tight S-bends, trees close to the edge,
  and dark, misty light; **Ocean road** follows a coast; **Mountain road** climbs a
  mountainside; **Normal road** runs through fields and villages; **Runway** is a wide,
  flat airport runway. The last three have
  traffic. Switching course puts you stopped on the new road.
- Ocean road: the sea is on your left. A metal fence runs just past the edge of the road
  on that side, and nothing gets through it, at any speed or angle: hit it straight on
  and you stop, hit it at a slant and you scrape along it. Past the fence the land drops
  to a beach or a cliff and into the water, where schools of fish swim under the waves
  and now and then one jumps out ahead of you. On the right the land is open, with low
  hills, a few trees and rocks (rocks stop you like trees), and you can roam it freely.
- Mountain road: a rock face rises on your right and the land drops away on your left,
  behind a guardrail that nothing gets through. The road is as steep as the hills allow
  (10%), with tight bends, pine trees and snowy peaks far away.
- Normal road: flat to gently rolling countryside with coloured fields, houses, trees
  and street lights on the right side of the road (poles stop you like trees). Wider,
  faster bends.
- Runway: an endless airport runway, 44 m wide, dead straight and flat, with runway paint
  and lights along the edges. Concrete aprons with hangars, a control tower and parked
  planes stand on both sides (they stop you like trees), with a taxiway to them every 400 m.
- The Runway is full of vehicles, up to 18 near you at a time, going both ways and each on
  its own half. There are no lanes: every driver picks its own line, drifts to another when
  it feels like it, and overtakes. They look ahead and in their mirrors: they go round
  whatever is slow or standing in their way (you too), slowing down a little to pass it,
  dodge if you come towards them, and stop if there is no way round. One that ends up
  standing right behind something backs up a little and goes round it. Self-driving finds
  its way through them like that too.
- Loose boulders lie on the Runway, about one every hundred metres. Hit one and it stops
  you like a tree does and holds you for a moment, but the boulder rolls away: a small
  one far, a big one only a few metres. The other drivers steer round them.
- Traffic (Mountain road and Normal road): one lane each way with a dashed centre
  line. Cars, big SUVs, buses, trucks and motorbikes drive in both lanes, keep to their
  own lane, slow down for bends, and never overtake. They drive like real drivers: they
  pull away briskly, keep a gap that grows with their speed, brake early and gently for
  something slow or standing in their lane (you too) and hard only if it turns up
  suddenly, and slow down a little to pass something standing close beside their lane.
  At most 12 are near you at a time; they appear far ahead or behind and disappear far
  away. Hit one and it is pushed: the heavier it is, the less it moves (a truck barely
  moves, a motorbike is knocked aside). For you it is like hitting a tree that gives way:
  your car is held up for up to about a second, longer the harder you hit, and the gas
  does nothing until it lets go. A light touch only costs a little speed. After a short pause the
  pushed vehicle turns back into its lane and drives on. A vehicle that cannot get back
  (for example stuck against the guardrail) is removed after a while. Traffic can bump
  into other traffic the same way.
- Self-driving: the car keeps to the right-hand lane, slows down in time for bends and
  hill tops, and changes gear itself (manual or automatic). The wheel and gear stick on
  the dashboard move to show what it does. If it hits a tree or gets stuck it backs out
  and tries the other lane; if that keeps failing it is put back on the road.
  With traffic it stays in its own lane, slows down behind a slower vehicle and keeps
  a safe gap, stops behind a stopped one, and never overtakes.
- Gear stick detent: once the stick is in a gear, small mouse moves with Shift held are
  ignored. It only comes out when pulled more than half way to the neutral line.
- Hills: the land rises and falls, and the road climbs and drops with it, but never
  more than 10 m per 100 m (Straight 4%, Semi straight 9%, Lost in the forest 10% with
  short dips). The road is level from side to side; the hills grow back beside it, and
  the forest course is the steepest and bumpiest. The car always stays on the ground and
  tilts with it: uphill slows you, downhill speeds you up, in neutral you roll back, and
  the handbrake or brake holds you on a hill.
- Go more than 150 m from the road and a 10 second countdown starts. Get back in time,
  or you are put back in the middle of the road, stopped and in neutral.
- The rear-view and side mirrors are small live views behind the car.
- Brake lights come on when you brake, and reversing lights in reverse. The traffic's brake
  lights show when it slows down for something, so watch the vehicle ahead.
- The sky has a sun and drifting clouds, and trees, houses and vehicles cast shadows. The
  forest is under heavy cloud, with no sun to be seen.
- You can drive as far as you like: the picture stays steady even hundreds of kilometres
  along, and new land is built a little at a time to keep the drive smooth.

## Sound

All sound is made by the game itself with the Web Audio API, so there are no sound
files and it still works when opened from disk. Browsers only allow sound after a
click or a key press, so it starts with the first one. It pauses while the tab is
hidden. The volume (70% to start) and mute are kept in the browser for next time.

- **Engine:** its note follows the revs and gets louder and brighter on the gas. Each
  vehicle has its own: a buzzy, high motorbike, a smooth car, a deep SUV, and a low,
  knocking diesel with a turbo whistle in the bus and the truck. A stalled engine dies away.
- **Tyres and wind:** a soft, deep rumble, quieter than the engine, that gets crunchier
  on gravel and grass, a low whoosh of air at speed, a squeal in handbrake slides and when running wide, a scrape along a fence
  or guardrail, and a clunk on each gear change.
- **Hits:** trees thud and crack, rocks and houses crunch, fences and guardrails clang, other vehicles crunch,
  all louder the harder the hit.
- **Around you:** soft, gusty wind and birds on the forest and country courses, waves (from
  the sea's side) and gulls on the Ocean road, strong wind on the Mountain road, and
  the engines of the nearest traffic, rising as they come and falling as they pass.

The numbers for each sound are in `src/sound.js`.

## Code

Plain JavaScript files loaded with `<script>` tags, each adding to one shared
`EndlessDrive` object:

| File | What it does |
| --- | --- |
| `src/clock.js` | How much game time passes in each frame, and whether the computer keeps up |
| `src/terrain.js` | Smooth noise for the hills |
| `src/track.js` | The seven courses, where the road, path and dirt tracks are, the ground height, and what surface is under a point |
| `src/forest.js` | Which trees, rocks, houses and street lights are in each 50 m square of the world |
| `src/airport.js` | The hangars, control tower and parked planes beside the Runway |
| `src/steering.js` | The steering wheel: mouse drag or A/D to turn, slow return to centre |
| `src/shifter.js` | The H-pattern gear stick |
| `src/gearbox.js` | Manual and automatic gearboxes, and E/Q gear steps |
| `src/autopilot.js` | Self-driving: steering, speed for the road ahead, gears, backing out |
| `src/vehicles.js` | The numbers that make each vehicle: weight, engine, gears, size, grip, camera and mirrors |
| `src/choices.js` | Keeps your vehicle, course, gearbox, controls and camera for the next visit |
| `src/car.js` | Engine, gears, automatic clutch, brakes, steering, tree crashes and the sea fence, for any vehicle |
| `src/rescue.js` | The far-from-road countdown and putting the car back |
| `src/driver.js` | How a driver in the traffic decides to speed up, follow, slow down and stop |
| `src/swarm.js` | How a driver on the Runway picks its line: who is in the way, mirrors, going round |
| `src/boulders.js` | The loose boulders on the Runway: where they lie, how they roll, and their model |
| `src/traffic.js` | The traffic: lanes, following, bumps with weight, getting back into the lane |
| `src/sky.js` | The sky with its sun and clouds, the fog, and the light and shadows of each course |
| `src/world.js` | Builds and removes the hilly ground, fields, road, forest, rocks, houses, street lights, guardrails and far mountain peaks around the car |
| `src/ocean.js` | The sea on the Ocean road: waves and fish |
| `src/carModel.js` | The 3D model of each vehicle, in any paint colour for traffic |
| `src/mirrors.js` | Rear-view and side mirrors |
| `src/input.js` | The two control modes, keyboard and mouse, and the pointer lock |
| `src/sound.js` | The numbers behind the sound: each engine's voice, tyre, wind and hit loudness, each course's background, and the volume setting |
| `src/audio.js` | Makes the sounds from those numbers with the Web Audio API |
| `src/hud.js`, `src/main.js` | Dashboard, the sound panel and the frame loop |

`vendor/three/three.js` is three.js r187 turned into a single plain script by
`tools/to-classic.js`, so the page works from disk without a server.

## Tests

The game logic (road, hills, forest, steering, gear stick, gearboxes, control modes, vehicle physics, the sea fence and fish, the mountain and normal roads, traffic and bumps, self-driving with every vehicle and among traffic, rescue, the sky and shadows, saved choices, and the sound, run against a stand-in for the browser's audio) has tests
that run in Node.js 20 or newer:

```
npm test
```
