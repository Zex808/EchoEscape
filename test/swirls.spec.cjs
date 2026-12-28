// Swirls mode: the mode picker, the speed warp, the hazards, and that Normal is untouched.
// Run: node test/swirls.spec.cjs   (needs no network)
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const FILE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
let passed = 0, failed = 0;
const ok = (name, cond, detail) => {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failed++; console.log('  FAIL -', name, detail !== undefined ? JSON.stringify(detail) : ''); }
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) => /^https?:/.test(r.request().url()) ? r.abort() : r.continue());
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof Game !== 'undefined' && Player.data);

  await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
  ok('Normal is picked by default', await page.getAttribute('#player-modes [data-mode="normal"]', 'aria-pressed') === 'true');
  await page.click('#player-modes [data-mode="swirls"]');
  ok('Swirls is saved', await page.evaluate(() => JSON.parse(localStorage.getItem('ee_progress_v1')).mode === 'swirls'));
  await page.click('#player-go');
  await page.waitForFunction(() => Game.mode === 'racing');

  const hit = await page.evaluate(() => {
    const before = { points: Progress.data.points };
    Swirls.items = [{ kind: 'cupcake', from: 1, to: 1, lane: 1, z: 0.9 }];
    const r = Swirls.update(0.01, 1);
    return { r, dizzy: Swirls.dizzy > 0, same: Progress.data.points === before.points };
  });
  ok('a cupcake in your lane makes you dizzy', hit.r === 'hit' && hit.dizzy, hit);
  ok('no points lost', hit.same);
  ok('a dodged item does nothing', await page.evaluate(() => { Swirls.reset(); Swirls.items = [{ kind: 'cupcake', from: 0, to: 0, lane: 0, z: 0.9 }]; return Swirls.update(0.01, 2) === null && Swirls.dizzy === 0; }));
  ok('dizzy keeps the racer in its lane', await page.evaluate(async () => {
    Swirls.reset(); Swirls.dizzy = 5; Swirls.lane = 1; Input.lane = 0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return Input.lane === 1;
  }));
  const speeds = await page.evaluate(() => { const seen = new Set(); Swirls.reset(); for (let i = 0; i < 3000; i++) { Swirls.update(0.1, 9); seen.add(Swirls.factor); } return [...seen]; });
  ok('speed changes but stays gentle', speeds.length > 2 && speeds.every((v) => v >= 0.8 && v <= 1.25), speeds);
  ok('Normal mode never spawns anything', await page.evaluate(() => {
    Swirls.set('normal');
    for (let i = 0; i < 500; i++) Swirls.update(0.1, 1);
    return Swirls.items.length === 0 && Swirls.factor === 1 && Progress.data.avatar === 'trim_mint';
  }));
  ok('old Pixel and Null saves map to Sprout and Zero Day', await page.evaluate(() => ['pixel', 'null'].map((character) => {
    localStorage.setItem('ee_player_v1', JSON.stringify({ character })); return Player.load().character;
  }).join() === 'sprout,zeroday'));

  // Draw every racer and both hazards for real frames, so a canvas typo shows up as a page error.
  await page.evaluate(() => Swirls.set('swirls'));
  for (const id of ['echo', 'kali', 'bit', 'sprout', 'alder', 'zeroday']) {
    await page.evaluate((id) => {
      World.setCharacter(id); Swirls.dizzy = 0;
      Swirls.items = [{ kind: 'cupcake', from: 0, to: 0, lane: 0, z: 0.7 }, { kind: 'tornado', from: 2, to: 2, lane: 2, z: 0.6 }];
    }, id);
    await page.waitForTimeout(150);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${id}.png`) });
  }
  ok('no page errors', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
