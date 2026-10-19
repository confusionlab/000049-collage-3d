# Bird animation demo

Select **Bird · Animation demo** in the object dropdown. Open **Edit animation → State machine → Test**, or press the main **Play** button to run it in the world. The original Flying crow is unchanged.

With **Auto pilot** enabled, the copy hovers, takes off, flies two curved circuits, lands, and repeats. Its imported wingbeat sequence plays with the motion.

| Input | Try this |
| --- | --- |
| Auto pilot | Turn off for manual control. |
| Take off | Launch from Hover or Land. |
| Swoop | Fire while cruising for a banking dive and recovery. |
| Land | Interrupt takeoff, cruising, or a swoop and return home. |
| Wind | Set to 0.8 to provoke repeated swoops; return to 0 for calm flight. |
| Flight mode | 0: normal circuits; 1: aerobatics; 2: continuous cruising. |
| Hide / Show | Fade away from the current position, then reappear at home. |
| Stop | Stop the machine and hold its current pose. Reset restarts it. |

Test input changes are temporary. Reset restores Auto pilot on, Wind 0, and Flight mode 0.

The eight animations are Hover, Take off, Cruise, Swoop, Land, Fade out, Hidden, and Appear. Each has position, rotation, scale, and opacity tracks. Hover uses ping-pong playback, Cruise loops, and the other actions play once. Cruise and Swoop have closed Bézier paths; choose one in Timeline and click **Edit path** to inspect the anchors and handles. Fade out uses the incoming pose as its origin.

The controller also demonstrates blended and interruptible transitions, trigger consumption, boolean/number/integer conditions, exit timing, global transitions, and stopping via Exit. Clicking the hovering bird or approaching within 1.2 world units also starts takeoff. A named `bird.show` event reveals Hidden, and flight/landing emit `bird.flying` and `bird.landed`.

The controller is reproducible through `scripts/bird-animation-demo.mjs`; its runtime scenarios are tested in `tests/bird-animation-demo.test.mjs`.
