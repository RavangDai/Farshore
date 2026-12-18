# M3 Atlas B and character upgrade reference
This bundle contains 11 sprites (S-B1 to S-B11) plus two Priority 3 sheet pieces requested by the M3 manifest (portrait-kael and sheet-kael-back-run). Extract at the repository root. Original images are byte-for-byte copies with embedded C2PA chunks preserved. All 12 transparent files are 1254×1254, 8-bit RGBA; the HUD portrait is 1086×1448, opaque RGB. No explicit PNG sRGB/ICC tag was present. Use the existing derived-asset color management and alpha edge cleanup; do not change source PNGs.

Shared generation prompt: release-quality painterly semi-realistic maritime dark fantasy matching previous environment and captain images, isolated subjects, no Greek ornament or text, upper-left lighting and transparent square canvas; each subject uses its description from M3-ART-REQUEST.md sections 4 and 8. Character portrait and rear-view pose used the original Atlas A captain as a reference. Crucible, wraith, tendril, whirlpool, raft and storm used matching prior environments.

Important: some subjects are tighter than the requested 6% margin, but substantive shapes are in frame. Normalize bounds into atlas cells using the existing script. The tendril head has residual colored translucent fringe; other sprites and effects have some edge specks or natural soft glow. Apply selective cleanup to derived assets, preserving intended violet vapor, green lightning, foam and rigging. Verify exactly four rhythm lanes against the four visible Wayharp strings; test flask recoloring. Reanchor target ring opening, choir throat glow, and tendril cut plane. The bow is narrower than the target proportions, and the ring target has more ornament than a plain ring. The portrait crop needs visual validation. Rear sprite shows two white hair streaks from behind instead of only one; maintain one streak on the actual 3D rig.

The portrait and rear sprite are NOT new rigged 3D models. Use them as visual targets for upgrading the actual rigged Babylon character. Keep the existing 3D skeleton, animation set, collision and scoring. The remaining 3D model work and other M3 image sets are not included.

## Dimension and alpha QA
- portrait-kael: (1086, 1448), opaque.
- sheet-kael-back-run: (1254, 1254), alpha extrema 0–255, alpha>128 margin 5.4%.
- crucible: (1254, 1254), alpha extrema 0–255, alpha>128 margin 4.5%.
- flask: (1254, 1254), alpha extrema 0–255, alpha>128 margin 5.8%.
- wayharp: (1254, 1254), alpha extrema 0–255, alpha>128 margin 6.4%.
- choir-wraith: (1254, 1254), alpha extrema 0–255, alpha>128 margin 3.9%.
- vhorrak-head: (1254, 1254), alpha extrema 0–255, alpha>128 margin 7.0%.
- gullet: (1254, 1254), alpha extrema 0–254, alpha>128 margin 7.2%.
- salvage: (1254, 1254), alpha extrema 0–255, alpha>128 margin 7.7%.
- raft: (1254, 1254), alpha extrema 0–255, alpha>128 margin 8.7%.
- veilstorm-bolt: (1254, 1254), alpha extrema 0–253, alpha>128 margin 4.1%.
- kael-bow: (1254, 1254), alpha extrema 0–255, alpha>128 margin 6.9%.
- ring-target: (1254, 1254), alpha extrema 0–255, alpha>128 margin 5.1%.
