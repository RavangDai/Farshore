# FARSHORE: Aeolus Wind Gauntlet assets

This pack contains independent artwork for a simple, real-time 2.5D sailing arcade game. The individual PNG sprites have already been extracted from the source sheets and preserve their alpha channels.

## Using the pack

1. Copy the `public/assets/aeolus/` folder into the Farshore project.
2. Give Claude Code `CLAUDE_PROMPT.md`, `references/gameplay-reference.png`, and `references/asset-preview.jpg`.
3. Ask Claude to implement the encounter using the existing game renderer and AI integration.

## Contents

- `public/assets/aeolus/`: eleven ready-to-use assets, including the optimized ocean texture, islands, coastline art, ship, buoy, harbor, Aeolus, and three wind effects.
- `source-art/`: original unmodified artwork sheets and ocean texture.
- `references/`: gameplay concept and a composited asset preview.
- `asset-manifest.json`: file dimensions, alpha information, and usage notes.

The gameplay reference is a design target, not a background to paste behind gameplay. Draw the independent assets as layered sprites. The water image is a seamless-style illustration; use mirrored or blended repetition if a seam is visible during scrolling.
