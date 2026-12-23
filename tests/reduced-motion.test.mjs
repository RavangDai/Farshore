// Reduced motion: the device's setting is respected unless the player overrides
// it on that device, and the voyage crossing then plays as stills.
import test from "node:test";
import assert from "node:assert/strict";
import { holdsStill } from "../src/lib/cinema/quality.ts";
import { tableauAt, voyageCaptions, voyageDuration, voyageNarration, voyageTableaux } from "../src/lib/story/voyage.ts";

test("the device's reduced-motion setting holds the scenes still until the player turns it off here", () => {
  // [preference, device, override] -> still
  assert.equal(holdsStill(false, false, false), false);
  assert.equal(holdsStill(false, true, false), true);
  assert.equal(holdsStill(false, true, true), false);
  assert.equal(holdsStill(true, false, false), true);
  // Turning the switch on holds still even where the device would allow motion.
  assert.equal(holdsStill(true, true, true), true);
});

for (const to of ["cyclops", "aeolus", "bow"]) {
  test(`the still crossing to ${to} shows every caption and the narrator's line, one tableau at a time`, () => {
    const captions = voyageCaptions({ id: "lotus", number: 1, title: "Hushbloom" }, { number: 2, title: "Next", kind: "Trial" }, 1, to);
    const plan = voyageTableaux(to, captions);
    assert.equal(plan.at.length, captions.length + 1);
    assert.deepEqual([...plan.at].sort((a, b) => a - b), plan.at);
    for (const caption of captions) assert.ok(plan.at.some(t => t >= caption.from && t < caption.to), `no tableau shows "${caption.title}"`);
    const [from, until] = voyageNarration(to);
    assert.ok(plan.at.some(t => t >= from && t < until), "no tableau shows the narrator's line");
    for (const t of plan.at) assert.ok(t > 0 && t < voyageDuration(to));
    // Each tableau fades in from black, holds, and fades out; the stills never run longer than a film.
    const slot = plan.hold + plan.dip;
    assert.equal(tableauAt(0, plan).black, 1);
    assert.equal(tableauAt(slot + plan.dip, plan).black, 0);
    assert.equal(tableauAt(slot + plan.dip, plan).time, plan.at[1]);
    assert.ok(tableauAt(plan.length - 0.001, plan).black > 0.99);
    assert.equal(tableauAt(plan.length + 5, plan).index, plan.at.length - 1);
    assert.ok(plan.length <= voyageDuration(to) + 1);
  });
}
