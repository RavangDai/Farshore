# Implementation prompt for Claude Code

Rebuild the Island of Aeolus encounter into an enjoyable, achievable 2.5D sailing arcade challenge called **Aeolus: Wind Gauntlet**. Inspect the current Farshore implementation first. Use the supplied game-ready artwork from `public/assets/aeolus/`, and the reference image in `references/` as the visual target.

Do not use the reference screenshot as a static background, invent geometric placeholder islands, or migrate the whole project to Three.js.

## Gameplay

- Use a compact horizontally scrolling course with a fixed, slightly elevated camera.
- Steer up/down or W/S. Hold Space to raise the sail and gain speed; release to coast and regain control.
- Pass five buoy gates and reach the harbor. Avoid the coastlines and the small rocky islands.
- Keep genuine AI decisions, difficulty selection, score, lives, pause and voyage progression intact.
- Normal blue currents indicate wind direction, gold gusts help acceleration, and purple crosswinds push the ship across the course. Telegraph wind changes clearly. Keep every course solvable.

## Rendering

- Scroll `ocean.webp` beneath the objects, using an overlapping or mirrored tile transition if needed.
- Build the channel from the two coastlines and island sprites. Reuse them at different scales and positions while avoiding obvious repetition.
- Draw the ship above water with a short wake, gentle bobbing, small steering tilt, and acceleration-dependent foam.
- Use buoy pairs for gates. Use `harbor.png` at the finish and `aeolus.png` as a visible wind god above the course.
- Use the supplied wind sprites or draw streamlined procedural ribbons with consistent colors and directions. Their displayed direction must match the actual simulated force.
- Keep the HUD compact: hull, gates cleared, wind, timer, pause. No obstructive Bard overlay.

## Physics and validation

Use delta-time-based movement with speed, acceleration, damping, and wind drift. Render positions from the simulation state. Match collision masks to the rock footprint and ship hull rather than their entire transparent image rectangles. A gate counts only when the ship passes between the buoys.

Test normal steering, crosswind drift, boost behavior, collisions, gate progression, harbor completion, mobile controls, pause, and restart. Inspect real gameplay in the browser, compare with the reference, and refine before marking the task finished.
