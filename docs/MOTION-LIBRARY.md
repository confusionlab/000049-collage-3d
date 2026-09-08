# Local motion room

Open http://127.0.0.1:5186/lab.html with the Vite development server running. The collection has **153 captures**, with **110** in the default everyday selection: 69 Anderson Rohr interactions/reactions and 41 selected 100STYLE performances. The remaining 43 sports/workout captures are available under All motions. This is a curated working set, not an exhaustive scrape.

## Working with a capture

Search for phone, sitting, looking, door, walking, or turning. Filter by source/activity, save favorites in this browser, and switch between Eric and the capture skeleton. Pause, scrub, change speed, and set an In/Out interval. Turn off In place to inspect original travel; Follow keeps the camera near the performer. The source's direction changes remain intact in both modes.

Choose B to experiment with a weighted blend or a timed transition. Playback aligns normalized interval progress, not detected footstep phases. Pause freezes the blend too. Similar stances give better results. Export and Try in collage use **A and its trim**, not the A/B composite. The export is Three.js AnimationClip JSON retargeted to normalized Eric. The collage link retargets the same capture to whichever of the three characters is selected and uses the existing film/cutout effects. Selecting a base motion fades away from the capture.

The prepared clips are ingredients, not production-ready motion matching. Raw endpoint repetition may jump. Foot sliding, hand intersections, and body-proportion differences need review; seated/prop interactions require a matching chair/table/phone environment. No props are bundled with captures. Crossing a street can be composed from walking, starts/stops, turns and looking gestures; there is no labeled street scene or navigation controller yet. Use original root motion for future trajectory planning. Do not treat automated checks as artistic approval.

## Collection and provenance

- **Anderson Rohr free packs 01–06:** 112 performances; original FBX in Rokoko_Default, UE5, and iClone variants (336 files), 60 fps. Local source and receipt/license notes: `assets/source/anderson-rohr/`. Project-use license permits personal/commercial use but prohibits standalone redistribution, resale, or repackaging. Source: https://andersonrohr.gumroad.com/ .
- **100STYLE, Ian Mason:** 41 original BVH files, 60 fps. Neutral, CrowdAvoidance, HandsInPockets, OnPhoneLeft/Right, LookUp, ArmsFolded and ArmsBehindBack; walking forward/backward/sideways, idle, and starts/stops/turns. Selected from the author's file links. CC BY 4.0: credit **The 100STYLE Dataset - Ian Mason** and indicate modifications. Source/license: https://www.ianxmason.com/100style/ . Author frame cuts remove calibration/lead-in sections. Original downloads and SHA-256 manifest: `assets/source/100style/`.

Both original formats remain untouched. Preview normalization is Y up, meters, approximately 1.65 m head-joint height; 22 common body joints, sampled at about 30 fps with quaternion interpolation. Fingers remain available in the source FBX rather than the common preview. Rohr's first 0.1 seconds are skipped to exclude the T-pose and initial root-transform settling. Prepared data records exact source trim and effective sample rate.

## Files and regeneration

- `assets/library/catalog.json`: authoritative searchable metadata, source/license, trim, quality flags, travel distance, raw and prepared file URLs.
- `assets/library/motions.sqlite`: `motions` table indexed by source/category.
- `assets/library/clips.csv`: spreadsheet-friendly index.
- `assets/library/clips/<id>.json` + `.bin`: bind skeleton and interleaved Float32 samples. Each frame contains 22 × 7 values: world XYZ followed by quaternion XYZW. `frameCount`, `fps`, and `duration` specify timing.
- `src/motion-library.js`: loader, sampling, pose blending, target retargeter and AnimationClip export.

```sh
npm run library:fetch        # selected public 100STYLE files; resumable
npm run library:prepare      # prepare captures, then rebuild SQLite/CSV
node --max-old-space-size=4096 scripts/prepare-motion-library.mjs --force
python3 scripts/index-motion-library.py
npm test
```

The prepare script uses previously acquired Rohr files and caches prepared clips by ID. Use the explicit `--force` command after changing source files or normalization. The original Rohr Gumroad delivery links are purchase-specific and are not checked into code. The library and source directories are excluded from Git. The development server serves them locally; the production build intentionally does not package the multi-gigabyte source library. Keep `npm run dev -- --port 5186` running for the local workbench.

```js
import * as THREE from 'three';
import {loadLibraryMotion, retargetMotionClip} from './src/motion-library.js';
const catalog = await fetch('/assets/library/catalog.json').then(r => r.json());
const entry = catalog.clips.find(c => c.id === 'style-neutral_fw');
const motion = await loadLibraryMotion(entry);
// model must be a normalized Renderpeople rig in its bind pose.
const clip = retargetMotionClip(model, motion, {start: 5, end: 12, inPlace: true});
const mixer = new THREE.AnimationMixer(model);
mixer.clipAction(clip).play();
// Call mixer.update(deltaSeconds) in your render loop.
```

Query example: `SELECT id, name, duration FROM motions WHERE featured = 1 AND tags LIKE '%phone%';`
