# Animations and the state machine

Select an object and click **Edit animation**. The window below the stage has two tabs: **Timeline** and **State machine**. Switching tabs preserves the window size and main right inspector. Choosing an animation stays in the current tab; double-click a graph node to open its timeline. The window remembers its last view when closed, and switching tabs preserves the timeline playhead.

An animation is a node in the state machine. Create it once, author its timeline, and connect it to other animations with conditions. There is no separate state creation or clip assignment step.

## Select, rename, and organize

The animation dropdown contains every animation. Click its pencil to rename an item; Enter or ✓ saves, Escape cancels. The item's ⋯ menu has Duplicate and Delete. **+ Animation** adds a timeline and graph node and opens inline naming. New objects begin with one animation, independently of their media sources. Renaming updates the same name everywhere. Deleting removes the animation, its node, and connected transitions; at least one animation remains.

The object and media dropdowns work the same way. Right-click a layer or an object on the stage for ordering and deletion. The ⋯ button also exposes object actions. Media item menus include replacing an image/video/sequence and deleting media.

## Author motion

For an empty animation, click **Set end pose**, then move the object on the stage. Moving, resizing, or changing transform values automatically enables the appropriate track. You can also enable Position, Rotation, Scale, or Opacity explicitly. Move the playhead to author another pose. Auto key records a key at that time; subsequent edits update that key. A drag is one undo step, and a click alone creates no key. The **Auto key** indicator shows the recording time. Pose fields display the actual playhead pose; changing one between keys creates a key there. Editing motion leaves the object's base layout unchanged.

The control bar contains the animation dropdown, looping mode, playback, duration, and easing. On narrower screens, easing is available through ⋯. Space toggles playback. Scrub the ruler or drag interior key diamonds to change timing. Right-click the timeline to add a key at that time, delete an interior key, or reset the preview. Start and end keys remain at the endpoints.

Position paths appear on the stage. **Edit path** exposes draggable anchors and Bézier handles. Drag the curve to move the entire path, or click empty stage to insert a point. Handles move with their anchors. Converting a curve to Bézier preserves its shape. Inserting a key preserves the curve geometry; segment easing can change its velocity.

## Connect animations

Switch to **State machine**. Select an animation and use **+ Connect** to choose its destination. You can also drag between ports, or click an output and then its destination; Escape cancels. The Properties panel lists outgoing transitions, offers **Edit timeline**, and controls playback and which animation plays first. Speed and media source are under **Animation options**. Playback is the same setting in the graph and timeline.

Select a connection and choose **Start when**: animation ends, a trigger fires, a variable matches, a click, proximity, delay, or another event. Choosing a trigger creates an input if needed and removes implicit exit timing, so firing it responds immediately. Rename a trigger directly using its pencil; **+ New trigger** creates another. Choosing a variable condition creates a boolean if no variable exists. Blend stays available; source/destination, exit timing, offsets and interruption are under **More options**. Right-click an animation to rename, duplicate, delete, edit its timeline, or choose **Play first**. Right-click a transition to rename, enable/disable, reorder its priority, or delete it. Right-click empty graph for adding an animation, arranging nodes, fitting the view, and stepping playback. The graph's ⋯ menu provides these actions too.

- **Entry** points to the animation played first.
- **Any animation** allows a connection to fire from anywhere in the machine. Choose it as the source under More options; its graph node appears when used.
- **Exit** stops playback and holds the visible pose until reset. Choose **Stop playback** from Connect; Exit appears when used.

Drag background to pan. Ctrl/Cmd + scroll zooms around the pointer. Fit (F) and the +/− controls remain in the footer. Drag the dock's top edge to resize it. Camera movement and dock size do not alter the saved document. Arrange and node movement support undo.

## Variables and triggers

The state machine has its own **Properties / Variables** panel beside the graph, inside the animation window. The main right inspector continues to show object properties. The **Variables** tab contains the machine’s inputs. Select **Saved defaults** to author values and **Test inputs** to try temporary values. Clicking **Test** automatically opens the inputs; returning to Saved defaults pauses testing. The two modes share the panel; live values never overwrite defaults.

Use **+ Variable** to choose Trigger, On / off, Number, or Integer before naming it. Names must be unique within an object. Click the name's pencil to rename it. The row's ⋯ menu or right-click menu handles deletion.

Conditions on a connection all have to match. Several outgoing connections provide alternatives; the first matching enabled connection in priority order wins. Numbers support `==`, `!=`, `>`, `>=`, `<`, and `<=`; booleans support equality and inequality. A Trigger uses `fired` and resets only when the selected connection consumes it. It can remain pending while waiting for exit timing or another condition.

Removing a variable removes its conditions and disables affected connections, preventing an accidental unconditional route.

## Playback rules

**Wait for exit time** gates a connection using the source animation's elapsed duration. 100% waits for one cycle; 250% waits for two and a half cycles. Once the threshold is reached, variable conditions still have to match.

**Blend** crossfades animated poses for a fixed duration in seconds. The source and destination advance during a normal blend. **Start offset** sets the initial destination progress. **More options** includes interruption, self transitions, and emitting a named event. An interrupted blend starts from its currently visible pose. Media source changes are immediate; image/video pixels are not crossfaded.

Connections can also be gated by proximity, interaction, delay, animation entry, named events, or completion of non-looping video/sequence media. The default evaluates variable conditions without requiring an external event. Proximity uses the animated object's current position and a 5% exit margin. Click an object or press E within the configured radius to interact.

Emitted named events reach other objects on the next frame. Transient events are checked for that update; use a Trigger to buffer an action. At most one connection is selected per update so instantaneous cycles cannot block rendering.

The **Test** button previews the full machine using the same evaluator as Stage and automatically opens its test inputs. Active nodes and blends highlight in the graph. Toggle values or fire triggers, then pause or reset as needed. Reset restores initial playback and parameter defaults. Authoring changes restart the preview.

Top-level Play runs the world. **Scene → Animation controller** has live controls for each object in both 2D and 3D. Stop → Play starts a fresh session.

## Runtime API

The Stage window exposes `window.collageAnimation`:

```js
const animation = window.collageAnimation;
animation.list();
animation.parameters('object-id');
animation.set('object-id', 'Active', true);
animation.set('object-id', 'Speed', 2.5);
animation.fire('object-id', 'Go');
animation.resetTrigger('object-id', 'Go');
animation.get('object-id', 'Speed');
animation.send('object-id', 'signal', 'door-opened');
animation.status('object-id');
animation.reset('object-id');
```

Unknown objects/variables and invalid value types throw errors. Returned definitions and status are snapshots. Live state belongs to each runtime instance. Playback pauses with Stage and while current media is not ready.

## Compatibility

Older documents remain playable. On editing, existing logical states become animation nodes; shared clips are copied where necessary to keep each node independently editable. Existing transition IDs, routes, and legacy hold-pose behavior are retained. Standalone timelines automatically gain nodes. This migration participates in undo and saving.

The stored version-2 controller still uses stable runtime state IDs internally for compatibility. This is not a second user-facing authoring concept. Each object uses one active animation and one blend; nested machines, blend trees, skeletal animation, and Unity/Rive file import are outside this implementation.

The parameter and transition rules were informed by [Unity animation parameters](https://docs.unity.cn/Manual/AnimationParameters.html) and [Rive transitions](https://rive.app/docs/editor/state-machine/transitions).

Run `npm test` and `npm run build`. Browser workflows under `tests/browser/` test isolated in-memory worlds and never overwrite the user's project.
