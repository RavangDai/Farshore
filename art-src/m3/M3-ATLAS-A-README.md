# M3 Atlas A integration

This pack contains the 9 requested Atlas A standalone game sprites S-A1 through S-A9 from section 4 of M3-ART-REQUEST.md. Extract at repository root. All images are original built-in AI-generated PNGs, 1254 x 1254 (above the 1024 x 1024 minimum, square), 8-bit RGBA with embedded C2PA chunks preserved unchanged.

Shared prompt: painterly semi-realistic maritime dark fantasy, upper-left light, centered isolated sprites, no text or Greek motifs, transparent alpha. Each asset follows the original manifest subject and pose. Kael run and leap reference the standing captain, the ship references the main menu, Dreambloom and brazier reference Hushbloom art, Gorrath and boulder reference the cave, and Wayglass references the compass on Kael. Some poses/objects were regenerated for better margins.

QA: visible main silhouettes meet the 6% margin using alpha > 128; tiny low-alpha specks outside the main silhouette or along edges may need filtering in the generated atlas build. The giant fills about 65% of the canvas and should be normalized during atlas assembly; the other sprites vary from roughly 71% to 81% on the longest dimension. The reference does not include an explicit sRGB/ICC tag. Keep the source PNG unchanged for provenance; do size normalization and color/alpha cleanup only in derived assets. Verify actual in-game anchoring of Gorrath's raised hand, ship direction, and compass framing. Do not overwrite atlas B until its art is available.

Only Atlas A is included. Atlas B's 11 sprites and other M3 groups remain pending.
