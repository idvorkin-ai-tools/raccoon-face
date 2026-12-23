# Raccoon Face

Your face, seen by the phone's camera, moves a furry 3D raccoon: Igor, Larry (with the
claw), Google's plain GNM head, or a paper puppet cut from a picture of yours. Everything runs in the page.

**Try it: https://idvorkin-ai-tools.github.io/raccoon-face/** Share, Add to Home Screen gives
it the full screen.

To run your own copy:

    ./serve.sh start            # http://127.0.0.1:8799

The camera works on localhost; a phone needs https, so put a proxy in front.

## Privacy

No picture, face or number leaves the device. The page's Content-Security-Policy, in
a meta tag and in the server's headers, allows no other host. GitHub Pages serves the public
copy and, like any host, sees that the page was loaded; `server.py` answers GET and HEAD
only and logs no visits. Every library and model is served
from here, pinned in `web/vendor/SHA256SUMS`; licenses are in `web/vendor/LICENSES.md`.
A recording exists only in memory until Save is pressed, and never contains a picture.
A picture chosen for the paper puppet is held in memory only: Remove, or closing the page,
is the end of it.

## The paper puppet

Choose a drawing, a toy or a pet, then tap both eyes and the mouth. If the face tracker is
sure of a face it places them itself. The picture is cut out (along its own outline if it
stands on a plain background, else with a scissored oval) and pasted up in layers on a lolly
stick, with paper eyes, lids, brows and a jaw on two brads.

**It never makes a moving photo of a person.** A picture with a human face is redrawn as flat
cut paper in six colours, and there is no switch for that. The bar for "a human face" is low
(0.1 where the tracker's usual is 0.5), so some pets and cartoons get the same treatment, and
if the tracker does not run at all, everything does. The tracker misses faces in full profile
and half-hidden ones. So every other picture is redrawn as well, with seven to twelve colours,
and on every picture the real eyes and mouth are painted out and paper ones put on.

## Special moves

- Larry: raise both brows and the claw goes up, waves and snaps.
- Igor: brows up with the mouth open puts both paws on the cheeks.
- Either: mouth wide open and the tongue lolls. (The tracker cannot see a tongue.)
- **Reset face** learns the resting face again. Hold still and relaxed for a second.

`?tracker=cpu` runs the tracker off the GPU, `?level=0..3` fixes the quality (3 is lightest),
`?who=larry`, `mask` or `paper` starts with that one.

## The recording format

One JSON object, up to 60 seconds, about 0.7 MB a minute at 30 frames a second.

| Key | Meaning |
| --- | --- |
| `format`, `version` | `"raccoon-face"`, `1` |
| `character` | who was on screen: `igor`, `larry`, `mask` or `paper` (its picture is not in the file) |
| `recorded`, `seconds` | ISO time in UTC, length |
| `names` | the 52 face numbers, in column order (ARKit's names, with `_neutral` first and no `tongueOut`) |
| `neutral` | 52 numbers: the resting face the page subtracted while recording |
| `columns` | `["t", "face", "head", "position", "gaze"]`, the layout of each frame |
| `frames` | a list of `[t, face, head, position, gaze]` |

- `t`: milliseconds from the first frame. Frames are **not evenly spaced**, and there is a
  gap while no face was seen. Key them at `t / 1000 * fps`.
- `face`: 52 raw numbers, 0 to 1, before smoothing. The page uses
  `max(0, (face - neutral) / (1 - neutral))`.
- `head`: quaternion `x, y, z, w`. **Blender wants `w, x, y, z`.**
- `position`: centimetres from the camera.
- `gaze`: `left eye x, left eye y, right eye x, right eye y`, -1 to 1. Positive x is towards
  the person's own left, positive y is up. It is worked out from the eight `eyeLook` numbers.

Left and right are the **person's own**. Nothing is mirrored in the file; the page mirrors
only when it draws. Axes are x to the right of the camera picture (the person's left), y up,
z towards the camera. For Blender (z up, facing -y) use `(x, -z, y)` for the position and
`(w, x, -z, y)` for the quaternion.

`web/js/motion.js` (`toControls`) holds the mapping from the 52 numbers to a cartoon face,
with the gains and the wink correction. Port that to get the same acting in a film.

## What the tracker does not give

[How it works](https://idvorkin-ai-tools.github.io/raccoon-face/how.html) shows the way from camera to
raccoon live, with every score that is dropped.

On every frame tried so far `cheekPuff`, `cheekSquint`, `noseSneer` and `jawForward` read 0,
and `eyeWide` hardly moves. The raccoons can puff and sneer, so a hand-made or better track
can use it, but a phone will not trigger it.

## Speed

Measured 2026-12-22 on the VM (Chromium 390x844 at 2x, no GPU, so drawing is done in
software and is far slower than any phone):

| | Igor | Larry | Mask |
| --- | --- | --- | --- |
| Script per frame | under 0.1 ms | under 0.1 ms | 1.0 ms |
| Triangles, best quality | 731,000 | 721,000 | 37,000 |
| Triangles, lightest | 363,000 | 367,000 | 37,000 |
| Draw calls | 61 | 87 | 6 |
| Software drawing, best | 0.8 to 1.4 s | 0.7 to 0.8 s | 0.09 s |
| Software drawing, lightest | 0.2 to 0.26 s | 0.22 to 0.28 s | |

The spread is other work on the VM. **No phone has been measured.** If frames take over 22 ms
for two seconds the page steps the quality down by itself, and steps back if that did not help.

## Tests

`tests/page.cjs` drives the page; `how.cjs` the explaining page; `picture.cjs` the paper puppet's picture; `sheet.cjs` draws every expression; `track.cjs` and
`beside.cjs` put a filmed face next to the puppets; `speed.cjs` is the table above. See AGENTS.md.
