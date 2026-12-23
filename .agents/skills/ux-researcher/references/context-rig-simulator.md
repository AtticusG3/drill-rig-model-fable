# Product context: the rig simulator

Load this for any UX work in this repo. The facts come from `README.md`, `src/ui.js` and `src/styles.css`. Check them against the code before you rely on them.

## What shapes the experience

| Fact | What it means for research |
|---|---|
| Browser app with a 3D view and one control panel | Judge the view and the panel together |
| Panel becomes a bottom sheet at 720 px wide or less, and a side sheet on a landscape phone. It starts closed on both | Test desktop, tablet, phone portrait and phone landscape |
| Mouse, touch and number keys `1` to `9` move the camera | Check each input on its own, plus a keyboard-only pass over the panel |
| Five modes: Drilling, Idle, Hoisting, Pipe Handling, Live telemetry | Some controls only work in Idle. Check the reason is clear |
| A mode change waits for the next safe point | Check the user can tell the request was accepted |
| Live telemetry can be connecting, live, stale, lost or retrying | Walk every state with the simulated feed |
| Drilling terms throughout | Check them with someone who knows rigs and someone who does not |

Who the product is for is not settled in the repo. Ask the owner, or check `docs/grill/` and `docs/specs/`. Don't assume an audience.

## Running it

- `npm run dev` for the app.
- `npm run telemetry` for a simulated feed, and `npm run telemetry -- --faults` for bad data. Never connect a real rig feed for a study.

## Seed tasks

- **Find the action:** get a close view of the drill floor and say what the rig is doing now.
- **Change the operation:** switch from drilling to hoisting. Success: the user can say why it has not changed yet.
- **Use manual control:** move the hoist by hand. Watch whether they find Idle mode.
- **Trust the data:** with the fault feed running, say which readings can be trusted and why.
- **Phone:** open the controls, change the time of day, and get back to the full view.
