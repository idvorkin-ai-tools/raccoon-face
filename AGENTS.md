# AGENTS.md

A static page and a 100-line Python server. No build step, no package manager: the browser
loads `web/js/*.js` as they are.

| File | Job |
| --- | --- |
| `tracker.js` | camera, MediaPipe; gives 52 numbers, head quaternion, position |
| `motion.js` | resting face, smoothing, mirroring, numbers to controls; idling |
| `raccoon.js` | both puppets: skull, shape keys, face paint, wardrobe, what each control moves |
| `eyes.js`, `fur.js`, `sculpt.js` | lids and eyeballs; shell fur and the mouth; clay tools |
| `picture.js` | the paper puppet's picture: opening, looking for a person, redrawing, cutting out |
| `paper.js` | the paper puppet: layers, eyes, jaw |
| `picker.js`, `samples.js` | choosing a picture and marking it; the three drawn samples |
| `mask.js` | the GNM head, cut down by `tools/build_mask.py` |
| `stage.js` | lights, attic, desk, framing |
| `recorder.js` | takes and the file format (documented in README.md) |
| `main.js` | buttons, quality, the loop |
| `sheet.html`, `sheet.js` | poses without a camera, for tests |
| `how.html`, `how.js`, `how.css` | "How it works": points, scores and both puppets side by side |
| `routes.js` | what becomes of each of the 52 scores, asked of `motion.js`; the 146 points behind them |

## Rules

- **Nothing leaves the device.** Never loosen the policy (a meta tag in each page, and the same in `server.py`), add a route that
  takes data, or load anything from another host. Tests check this.
- **A person's picture never becomes a moving photo.** Every way to a paper puppet goes through
  `cut` in `picture.js`, which redraws the picture and paints out the eyes and mouth. Add no
  option, parameter or fast path round `cartoon` or `heal`. A face finder that fails means "person".
- **MediaPipe stays at 0.10.35** unless the new version has no logging endpoint: see
  `web/vendor/LICENSES.md`.
- **No film or photo of a person in the repo**, and no still or puppet made from one. Test clips live outside it.
- The recording format is a contract with Blender scripts. A change bumps `version`.
- Pairs in controls are `[left of the screen, right of the screen]`. Names with Left and Right
  are the person's own. The swap happens once, in `Motion.toControls`.
- Two characters, kept apart: rainbow glasses and the green
  shirt are Igor's alone; the beard and exactly one claw are Larry's.
- **`how.html` must stay true.** Numbers on it sit in `data-count` and `tests/how.cjs` counts them again.
  A change to `motion.js`, `raccoon.js` or `mask.js` that fails it means the page's words need the change too.
  Its sample face, `samples/head.json`, is the GNM head read by our tracker: `tools/build_head.cjs` rebuilds it.
- The mouth is two curves in a shader (`MOUTH` in `fur.js`), not geometry. The jaw shape key and
  the curves must agree, or fur shows inside the mouth.

## Checking a change

    ./serve.sh start
    node tests/page.cjs out                        # layout, refused camera, policy; WebKit and Chromium
    URL=pages node tests/page.cjs out              # the same, served as GitHub Pages does: a subpath, no headers
    CLIP=face.mjpeg node tests/page.cjs out        # also camera, record, play, save
    node tests/how.cjs out                         # the "How it works" page; takes URL and CLIP too
    node tests/picture.cjs out                     # paper puppet; PORTRAIT=<photo of a person> proves the rule
    node tests/paper.cjs out <picture> auto        # every expression of one paper puppet, from any picture
    node tests/sheet.cjs out                       # every expression: look at out/sheet-*.jpg

Look at the pictures. A wink that does not read as a wink is a bug no assertion will find.
For a filmed face, make frames `f-001.jpg …` at 24 a second, then `tests/track.cjs` and `tests/beside.cjs`.
If WebKit says libraries are missing, set `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`: it carries its own.
Set `PLAYWRIGHT` to a folder with Playwright in it if `require('playwright')` finds none.
The filmed-face run takes about two minutes here; a shorter `timeout` shows up as "browser has been closed".
Without a GPU, drawing times say nothing about a phone.

## Publishing

`tools/publish.sh "Message"` pushes HEAD's files to the public repo (`main`, and `web/` alone as
`gh-pages`, which Pages serves) after looking for private words and stray pictures. Never push
local branches there by hand. Browsers may keep the old files for ten minutes.
