# Moving photographs

A local Three.js collage editor with the user-provided Meshy character as the default, plus Renderpeople's Eric, Carla, and Claudia. Includes eight retargeted full-body clips with smooth transitions, independently weighted additive breathing/gaze/posture, irregular blinks, shoe contact correction, a fitted stool, skeleton display, and rest-pose inspection.

The scene is captured as an animated analog photograph at **6 fps**, adjustable to 5 or 8 fps. Each exposure combines 8–16 stratified motion samples (one when the shutter is closed or paused), depth-dependent lens softness, faded color, halation, grain, dust, scratches, and slight print movement. An angular silhouette cut retains a generous strip of the courtyard around the person, with a warm paper edge and shadow on a paper collage background.

The courtyard combines a generated photographic wall plate with Three.js pavement, props, lighting, and contact shadows. The photographic plate is intended for the limited front-facing camera range.

## Run

```sh
npm install
npm run dev -- --port 5186
```

Open http://127.0.0.1:5186. The editor has three workspaces:

- **Stage**: preview the composition. The right inspector separates **Look**, **Motion**, and **Scene** controls; pause, frame export, and Save defaults stay accessible below it.
- **World**: arrange images and the character start point, with autosave to project files.
- **Motions**: search, preview, trim, and blend captures. **Use in stage** applies the selected excerpt without resetting the Stage camera or visual settings.

Workspace tabs retain the loaded documents, inspector values, selections, and undo history during the session. Hidden 3D previews suspend rendering. Unsaved state appears on the workspace tab; closing the editor warns before discarding unsaved changes. Alt+1/2/3 changes workspace, and Cmd/Ctrl+S in Stage saves defaults. The URL records the active workspace and selected capture for direct links.

`npm run build` builds all workspaces; `npm run preview` serves the build locally. Standalone entry points remain available at `/stage.html`, `/editor.html`, and `/lab.html`.

## Models

| Model | Source vertices | Triangles | Bones | GLB |
|---|---:|---:|---:|---:|
| Meshy (default) | 42,229 exported | 65,685 | 24 | 7.24 MiB |
| Eric | 10,353 | 20,539 | 88 | 2.18 MiB |
| Carla | 10,067 | 19,984 | 88 | 2.52 MiB |
| Claudia | 10,820 | 21,489 | 88 | 2.45 MiB |

The three Renderpeople characters have zero unweighted source vertices. Their rigs include spine, neck, head, jaw, eyes, eyelids, fingers, and limb twist bones. Per-model hierarchy reports are in `public/models/*.rig.json`. Assets are normalized to 1.82 m in the viewer to compare them at a consistent size.

The user-provided Meshy export is stored unchanged in `public/models/meshy.glb`, including its three embedded animations and texture. Its body-only rig has no finger, eye, or eyelid joints. Runtime adaptation restores the skin bind pose and maps its body joints to our canonical names; the same eight curated everyday clips are prepared for its proportions. Rebuild just those clips with `node scripts/prepare-organic-motions.mjs meshy`.

The original Renderpeople FBX pack has no animation clips. The default full-body motions use **Anderson Rohr** and **100STYLE** recordings from the local Motion Room, retargeted ahead of time to each individual rig. The original Quaternius set remains locally available for comparison. The eight clips cover idle, walk, jog, standing conversation, sitting down, seated idle, seated conversation, and standing up.

## Controls

- **Capture rate**: 5, 6, or 8 photographic exposures per second. Animation keeps its normal speed at every capture rate.
- **Film grain / Lens softness / Shutter blur / Background margin**: tune the analog treatment and retained environment.
- **Contour detail**: simplify the traced silhouette into rough scissor cuts or preserve finer features and gaps between limbs. Defaults to 83%; combine 100% with a 0 px margin for the closest cut.
- **Edge variation**: vary exposed white paper from a thin, mostly even edge to alternating clean stretches and wide, rough, fibrous patches. Defaults to 49% and applies to exported frames.
- **Silhouette cutout**: switch between a figure cutout and a rectangular photographic print. Both have irregular torn edges, variable exposed paper, and fine protruding fibers.
- **Save frame**: download the current cutout as a PNG with transparency outside the paper edge. The surrounding page and decorative paper scraps are excluded.
- **Idle / Walk / Jog / Sit / Talk**: request a full-body motion. Click the paper ground to walk to a destination. The camera follows smoothly; dragging still reframes and scroll adjusts distance. Walk and Jog travel at the recorded stride speed; Idle stops smoothly, and Sit first settles into the chair.
- **Let life happen**: alternate between gestures, pauses, walking, and sitting, with varied dwell times. Choosing a motion manually disables this mode.
- **Tempo**: 0.5–1.5× global animation speed.
- **Breathing / Looking around / Posture variation**: independent additive weights. Blinks happen at irregular intervals automatically.
- **Pause motion**: freeze all animation, transition timers, and automatic behavior; the camera remains interactive.
- **Rest pose / Show skeleton**: inspect the original rig, then return to motion.

Sitting uses captured entry and exit excerpts fitted to a shared seat height. A request to walk while seated first plays stand-up. Requests arriving during entry or exit are queued until the weight transfer finishes; the most recent request wins. The stool is fitted to the selected character and fades into the study for sitting.

Seated hand placement is corrected for differences in arm length and thigh proportions while preserving wrist orientation and authored gestures.

Foot contact uses actual shoe vertices and a two-bone IK solve to correct floor penetration and hold planted feet in world space. Lift, speed, reach and turning thresholds release each foot for its swing; leg lengths and pelvis height stay intact. The solver assumes level ground.

## Asset preparation

Source: https://renderpeople.com/free-3d-people/ → Rigged People → FBX.

Direct vendor archive: https://renderpeople.com/sample/free/renderpeople_free_rigged_people_FBX.zip

The downloaded originals are under `assets/source/renderpeople/`. To recreate the GLBs from the extracted source:

```sh
"/Applications/Blender/Blender 3.4.1.app/Contents/MacOS/Blender" \
  --background --factory-startup --python scripts/prepare_models.py
```

The converter uses the Unity FBX variants, repairs archive path separators, rebuilds base-color/normal materials, downsizes textures to 2048², and exports skinned GLB files. Gloss maps and facial masks remain in the originals; the preview uses constant roughness. Export retains the strongest four skin weights per vertex and renormalizes them for browser compatibility. This reduces influences on some vertices and should be reviewed for extreme poses.

## Rebuild the animations

The additional Anderson Rohr packs 01–06 are available as a separate local library at `assets/source/anderson-rohr/index.html` (112 original motions, 336 FBX skeleton variants). Search it by action or pack; `motions.sqlite`, `catalog.json`, and `clips.csv` provide machine-readable indexes. Selected excerpts also feed the default organic character actions. Rebuild the catalog from the acquired ZIPs with `python3 scripts/index-mocap-library.py`, or search from the terminal with `python3 scripts/index-mocap-library.py sitting`.

Download the free Standard ZIP from https://quaternius.itch.io/universal-animation-library and extract it under `assets/source/quaternius/library/`. The script expects:

`assets/source/quaternius/library/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb`

```sh
npm run prepare:motions
```

This samples the original clips at 30 fps, transfers world-space rotations relative to each skeleton's bind pose, preserves target limb proportions, and scales pelvis translations using the leg-length ratio. Each target receives its own `public/motions/{name}.json`. These files are local generated assets, excluded from Git.

## Animation structure

- `src/editor-shell.js`: workspace routing, lazy mounting, visibility, shared save status, and capture handoff.
- `src/workspace-bridge.js`: same-origin workspace navigation, visibility, save-state, and command protocol.

- `scripts/retarget-motions.mjs`: reproducible offline retargeting; preserves all 88 target bones.
- `src/character-rig.js`: shared axis/scale normalization for the converter and viewer.
- `src/motion-controller.js`: normalized base-action weights, interruptible fades, gait phase alignment, sitting/standing sequencing, automatic behavior, and blinking.
- `src/idle-layers.js`: independent additive quaternion clips for breathing, gaze, and posture.
- `src/foot-contact.js`: restores pre-IK transforms before mixing, then corrects each shoe's vertical contact. This prevents cumulative drift when paused.
- `src/analog-camera.js`: weighted temporal exposure, depth-aware film shader, silhouette mask, paper composition, and transparent PNG export. Grain and cut edges remain fixed while paused.
- `src/cut-contour.js`: frame-rate-independent capture cadence and angular cut contour from the subject mask.
- `src/torn-paper.js`: separate torn boundaries for the print and paper backing, textured exposed pulp, and fine fibers. The edge texture stays fixed while paused and is included in PNG exports.
- `src/courtyard.js`: photographic environment, textured pavement, and set dressing.

Walk/jog transitions retain their normalized gait phase. Other crossfades capture the current weight distribution, including an interrupted fade, and use smooth easing. Additive layers have different periods and are attenuated during exertion or sit/stand transitions.

## Validation

```sh
npm test
npm run build
```

Tests load all three real GLBs and their retargeted clips. They cover normalized weights, finite transforms, sitting interruptions, return to locomotion, shoe penetration, pause/rest-pose round trips, rapid transition continuity, and additive gaze over full-body animation. Capture tests cover 5/6/8 fps at 60/120 Hz, elapsed animation time, stalled tabs, and cutout coverage. Browser checks cover the rendered models, controls, and mobile layout. Build output may report a bundle-size advisory for Three.js.

## License and sharing

The three Renderpeople models are © Renderpeople; the Meshy model is a separate user-provided export. Free downloads use the same vendor terms as paid assets, not CC0 or MIT. See [ASSET-LICENSE.md](ASSET-LICENSE.md). Original assets, generated GLBs, and generated texture JPEGs are excluded from Git. This preview binds to loopback for local inspection.

Do not publish the model files in a public repository or expose them as freely downloadable assets. Review the vendor's redistribution and application restrictions before public hosting; purchasing an asset does not remove those restrictions.

## Motion room

Open [the local motion workbench](http://127.0.0.1:5186/?workspace=motions) for 153 real captures, including a default selection of 110 everyday motions. Search, preview Eric or the source skeleton, trim, save favorites, blend A/B, export Three.js clips, and try a capture in the collage. See [the library guide](docs/MOTION-LIBRARY.md) for sources, licenses, regeneration and integration.

The scene starts at fixed 6 fps with Adaptive capture off. When enabled, adaptive capture follows actual body movement, including imported motion captures. **Minimum frame rate** and **Maximum frame rate** set the range (defaults 0.5–6 fps). Set the minimum to zero for a held still photograph. **Movement threshold** ignores breathing and small shifts until there is a larger gesture (default 12%). Disable Adaptive capture to restore the fixed preset. Animation and movement detection keep running between photographs, so new movement wakes the camera promptly. A short pose history preserves shutter blur without changing animation speed, and rate changes ease down after movement. The default flat 2D paper sheet contains a finite landscape expansion of the user-provided park collage in `public/images/park-collage-landscape.png`; transparent frame exports still contain the figure cutout.

The torn edge favors broader exposed pulp along straighter stretches and cleaner corners. **Edge resolution** sets silhouette-mask height and tear sampling density: 192, 384 (default), 768, or 1,024 pixels. It changes sampling precision independently of the contour simplification and paper width; higher values take more work per exposure.

**Paper** groups Margin, Contour detail, and White edge. Each has its own base value, spatial variation, and temporal variation. Spatial variation changes the amount around the outline; temporal variation changes that property on each captured photograph. Zero temporal variation keeps its noise pattern fixed; pausing holds the current cut. White edge also has a base width, including zero for no exposed white rim. Existing shared temporal defaults migrate to the three independent controls without changing the saved margin, detail, or spatial values. Contour simplification conservatively protects the figure, including at zero background margin.

Regenerate the main captured-motion set with `npm run prepare:organic` after preparing the local library. Each generated clip includes source and processing details in its report. Recorded gestures are preserved; procedural breathing, gaze and posture layers contribute at 15% of their selected weights. Click-to-walk uses the recorded walking cadence and eased arrival. It supports open paper ground in front of the photograph; it is not an obstacle pathfinder or motion-matching system.

In the optional 3D test, the wider camera follows the character while retaining manual orbit/pan offsets, and the park image is a world-space print on paper. The cutout keeps its selected exposure rate while the world and follow-camera update continuously. Shutter history includes actor travel and heading; planted-foot correction is applied after world movement.

**Scene layout** defaults to **2D collage**: a flat paper canvas with a freely placed photograph and the 3D-rendered cutout composited over it. Drag to pan the sheet, scroll to zoom, and click a destination to walk. Select **3D test** to retain the perspective paper world for experiments. Automatic wandering starts off; it remains available with Let life happen. Motion frames default to fixed 6 fps, while sheet navigation stays smooth.

Organic processing retains natural hip shifts and removes only overall travel from walk/jog loops. Each rig has its own measured root travel speed, and residual stance contact correction holds planted feet while allowing lift and turns. This greatly reduces retargeting slide; crossfades and sudden pivots are still approximate rather than a full motion-matching system.

## World editor and saved defaults

Open the **World** tab to import photographs, move/resize/rotate them on the flat sheet, reorder layers and place the character start point. Completed edits autosave to `public/worlds/default.json`; imported image bytes are stored under `public/worlds/images/`. These are durable project files, served by the local Vite project API. Export/import JSON embeds images for a portable copy. The main scene refreshes saved layouts across open tabs.

Select an image and open **Cutout**. **Draw mask** traces a closed freehand shape; release to apply it, repeat for additional regions, and press Escape to cancel a stroke. **Keep** retains those regions; **Hole** removes them. **Clear mask** restores the image's original alpha silhouette, including transparent PNG islands and holes. White-edge **Direction** is independent: **Outward** extends retained paper into transparency, while **Inward** exposes white paper over the printed side. Margin, Contour detail, and White edge each have their own base, spatial, and temporal controls; resolution controls raster quality. **Playback → Static** is the default: the effects flatten into one cached image, even when temporal values are stored. Choose **Dynamic** to animate those values; the temporal sliders become available. Switching back to Static preserves their values. New imports start with cutout enabled. Existing image layers stay unchanged until enabled.

Masks are normalized image coordinates, remain attached through rotation/resizing, and save with each layer in the world document. They share one renderer between World, Stage, and the 3D test scene. Static cutouts are cached; temporal variation updates only on photographic frames in Stage. No mask tracing happens while simply panning a static scene.

**Save defaults** in the main controls writes capture rates, photographic effects, color grading and motion sliders to `src/default-settings.json`. It does not reload the current page. The local development or preview server is required for writing files. Saved values are read on startup and included in subsequent builds.

Body-only captures also receive a gentle default finger curl and thumb opposition; captured wrists stay unchanged.


## Procedural attention

The Stage's **Motion → Character** controls set looking-around strength, torso follow, and glance frequency. A procedural layer adds irregular glances and holds to the recorded performance, with eyes responding first, head and neck following, and a smaller, slower torso turn. Walking root motion and lower-body tracks remain intact. Pausing holds the glance; rest-pose inspection removes it.

In **World**, use **+ Focus** and click the sheet to place an attention point. Select it to move it or edit its name, 3D gaze height, and importance. In the 2D collage, gaze follows the visible marker on the sheet; height applies only in the perspective 3D test. Focus points autosave in the world's `attention` array and appear as small red printed markers in Stage. The demo point is slightly ahead of the saved character start. Targets must be in the viewport and nearby to attract attention. Rear points prompt an over-the-shoulder glance: the upper torso helps the neck, head, and eyes while the legs keep walking. The shoulder choice stays stable near the rear midline. Anatomical turn limits mean a point directly behind can remain peripheral; the character does not spin its neck or change its walking direction. Dwell and return intervals prevent constant target switching.

For later scene integration, `src/attention-targets.js` accepts fixed world positions or live Three.js objects. The Stage exposes the registry through `window.collageAttention.set(name, {position, importance})`, `set(name, {object, importance})`, `remove(name)`, and `clear()`. Moving targets gain salience from their measured speed; hidden objects and off-screen points are excluded. Static world-authored points use a separate `world:` name prefix. This is explicit target metadata, not visual recognition of arbitrary image contents.

## Capture quality and monitoring

Shutter blur integrates 8, 12, or 16 chronological, slightly jittered poses according to exposure duration, with normalized bell weights. Three reusable half-float render targets accumulate the exposure before grading and grain; animation time and the final depth pose remain unchanged. Grain uses warped clusters at several scales with a new deterministic seed per photograph, held while paused.

Scene → Performance enables a rolling five-second monitor for display frame rate, frame/capture CPU-side p95, long frames, and shutter sample count. It is off by default and excludes paused/hidden intervals. These are JavaScript/render-submission timings including synchronous waits, not GPU timer-query measurements. The six-fps photograph rate is independent of display refresh.

**Look → Texture overlays** combines sparse dust, smudges, and hair/fibres from real scans, with separate intensity controls for all three layers. Each new photograph selects one of eight source-derived variants per layer, without an immediate repeat. Dust uses five isolated specks, smudges one localized patch, and hair one captured fibre; the existing subject mask keeps their placement within the photographic area. Master Intensity scales the layers together. Change rate controls intensity modulation; Variation adjusts its depth and the range of rotation, placement, and mirroring. Enabled nonzero layers retain at least 35% of their master × layer intensity even at maximum Variation. Zero Change rate holds opacity while new captures still select new variants; paused photographs keep the exact same overlay. Screen, Multiply, Overlay, and Soft light are available, and all controls save to source defaults. Scan attribution, source terms, and reproducible preprocessing are recorded in `assets/source/film-imperfections/derived/README.md`.

**White edge → Motion response** adds up to six reference pixels according to smoothed body/root movement. Zero preserves the base edge, quiet breathing is filtered, and widening settles gradually after movement stops.


**Motion → Character → Face target threshold** sets the minimum importance for a whole-body turn (default 0.80). Once navigation and the walking blend finish, a standing character settles briefly, then turns toward a visible point within the existing 16-unit attention range. Equal-priority points retain a stable choice; a new walking command takes priority. Seated, custom-capture, and rest-pose playback are not reoriented. The threshold is included in Save defaults.

World image parallax: select a photograph in **World → Image → Parallax**. Horizontal responds to character X movement; Vertical responds to Z movement (up/down on the flat sheet). Each signed slider ranges from −100% to 100%; zero disables that axis, and negative reverses it. Preview by walking in Stage. The editor retains the authored positions so selection, masks and placement remain stable. Values auto-save to the project world file with undo/redo and portable export.

Parallax uses a smooth, bounded offset relative to each image, independent of the character's spawn or total travelled distance. Zoom widens the response region without increasing the travel limit (half the corresponding image dimension, capped at 8 world units at 100%). This avoids visibility-triggered jumps and drift for distant images, while retaining movement in wide views. It only translates the finished image, including static cutouts; it never rerenders their mask or paper effects. The 3D test uses the same response, translating upright photographs horizontally/vertically.

The World editor sidebar has **Attrib**, **Layers**, and **World** tabs. Layers uses one column with collapsible Images and Attention groups. World contains the character start and save/export/import controls.

Selection: drag empty sheet space for a marquee; Shift-click images or focus points (including their layer rows) to add/remove them; Shift-drag adds a box selection. Drag a selected item to move the group. **Alt/Option-drag** creates linked copies and moves them as one undoable edit. Copies preserve masks, all paper settings, parallax and attention attributes while keeping the same source asset URL.

Keyboard commands (outside text fields): **Command/Ctrl+A** selects all, **Command/Ctrl+C/V** copies/pastes, **Delete/Backspace** removes the selection, **Command/Ctrl+Z** undoes and **Command/Ctrl+Shift+Z** redoes. **Command/Ctrl+[ / ]** moves selected images backward/forward one layer; adding **Shift** sends them to the back/front. Group stacking order is preserved. **F** fits the world; scroll zooms, and Space-drag or right/middle-drag pans. Escape cancels a drag. Completed changes auto-save to project files.

Canvas selection tests the finished image alpha: transparent PNG areas and cutout holes pass clicks through to images behind them, while visible white paper edges remain selectable. Hit masks are cached on demand; regular dragging does not read image pixels.

### Stateful world objects

The floating **+** menu imports **Image**, **Video**, **Image sequence**, or **Focus**. Videos accept browser-decodable MP4/WebM files up to 100 MB. Sequences accept 2–600 PNG/JPEG/WebP files and sort filenames numerically. Source media is stored once under project assets and shared by linked copies.

Select an object, then use **Attrib → Appearance**. Its transform, parallax, and cutout effects are shared across visual states. The Default state is its resting appearance. Add states with **+**, assign Image/Video/Sequence sources, and set a proximity radius. Imported clips/sequences start with a still Default state and an animated Nearby state. The first matching proximity state wins; leaving restores Default and re-entry restarts playback. Non-looping states hold their final frame until exit. FPS and Loop belong to each animated source, and **Preview state** lets you test it in the editor. Default states can also contain animation for continuous playback.

Cutouts apply to every decoded frame. PNG sequences with alpha can change silhouette each frame; a drawn mask stays at the same normalized image coordinates and does not automatically track a moving video subject. Static paper playback keeps the tear seed fixed while the source animation continues. Effects and masks remain shared across states, and all states use the object's default image bounds.

World export now includes a deduplicated assets table, including videos and sequence frames. Import restores those assets into project storage before saving the document; earlier portable image-only worlds still import.

The separation is implemented in `world-media-settings.js` (validated states and trigger/playback clocks), `world-media.js` (decoders and per-object runtime), and `world-media-import.js` (durable ingestion). Both the flat and perspective renderers consume the same resolved image/canvas source. Existing image-only documents remain valid without migration.
