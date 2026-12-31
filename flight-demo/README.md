# Hobman Industries Flight + Telekinesis Demo

A playable browser demo served at https://hobmanindustries.com/flight-demo/. Two carrier blimps bear the weight. Four winch drones sit far out to the front, back, left and right, just above the pilot, so their lines pull almost horizontally and movement starts straight away. When a building is in the way, a drone climbs over it or swings round it. If neither keeps the line clear, the line lets go, and the pull in that direction is weaker until it re-attaches. Lifted cargo hangs from the trolley between the blimps and is steered by the drones. Twenty-four strings hold the pilot, each splitting into fine strands at the body, and they detach and re-latch as the pose changes. Sixteen hold a lifted object. The counts and places on the body follow a first-pass engineering review that assumed weights and accelerations; the lists are in `BODY_STRINGS`.

This is a concept visualisation, not validated engineering or a human-flight safety model.

## Run

```bash
# from the root of this repository
python3 -m http.server 8799 --bind 127.0.0.1
```

Open: http://127.0.0.1:8799/flight-demo/

## Controls

- Click canvas: capture mouse
- Mouse: look
- W / A / S / D: fly. Peter Pan turns and flies head first whichever way you press, while the camera stays with the mouse. Superman keeps facing your gaze: A / D strafe and S reverses quickly
- Up / Down arrows, or Space / Z: ascend / descend
- Shift: boost (every way in Peter Pan mode; forward and vertical in Superman mode)
- X: brake to hover
- E or Right Mouse: grab / release the highlighted object
- Mouse wheel, or Q / C: bring the object closer / further
- Left Mouse: push an object, or throw the one you hold
- F: test the fall arrest (helium bladders and parachute)
- P: change flight style; V: hide / reveal the mechanism
- I: invert mouse look; R: restart
- Touch: left stick flies, drag the right side to look, buttons do the rest

## Objective

Lift the blue cargo cores onto the glowing pads. The demo is also a sandbox: after the cargo is secured, fly around and throw debris.

## Files

- `index.html` — page/HUD
- `styles.css` — Hobman Industries visual styling
- `main.js`: three.js scene, flight, physics and telekinesis. Speeds are in `motion`; the drone layout is in the `DRONE_*` constants
- `preview.jpg`: image shown when the link is shared

No npm install required. three.js loads from the jsDelivr CDN.
