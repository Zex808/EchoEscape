// Playwright checks for the Pause screen's Restart and Quit buttons.
//
// Run: node test/pause.spec.cjs
// Needs no network.
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const FILE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failed++; console.log('  FAIL -', name, detail !== undefined ? '(' + JSON.stringify(detail) + ')' : ''); }
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(FILE_URL);
    await page.waitForFunction(() => typeof Game !== 'undefined' && Player.data);
    await page.click('#btn-play');
    for (const id of ['binary', 'normal', 'explorer', 'classic']) await page.click(`#onboard-grid button[data-id="${id}"]`);
    await page.waitForFunction(() => Game.mode === 'racing');
    await page.evaluate(() => Progress.grant('pause-test', 40));

    await page.click('#btn-pause');
    const fits = await page.evaluate(() => ['btn-resume', 'btn-restart', 'btn-quit'].every((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    }));
    ok('Keep racing, Restart and Quit all fit a phone screen', fits);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/pause.png' });

    // Restart, then Back: the paused race is still there.
    await page.evaluate(() => { Game.state.score = 123; });
    await page.click('#btn-restart');
    await page.keyboard.press('Escape');
    ok('Escape on the picker does not un-pause the race behind it', await page.evaluate(() => Game.mode !== 'racing'));
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/picker.png' });
    await page.click('#player-avatars button[data-id="kali"]');
    await page.click('#player-back');
    const back = await page.evaluate(() => ({ mode: Game.mode, score: Game.state.score, who: World.character, pause: !document.getElementById('screen-pause').hidden }));
    ok('Back returns to the same paused race and racer', back.mode === 'paused' && back.score === 123 && back.who === 'echo' && back.pause, back);

    // Restart with a new racer.
    await page.click('#btn-restart');
    await page.click('#player-avatars button[data-id="bit"]');
    await page.click('#player-go');
    const fresh = await page.evaluate(() => ({ mode: Game.mode, level: Game.level.id, score: Game.state.score, who: World.character, saved: Player.data.character, points: Progress.data.points }));
    ok('Restart runs the same level from the top with the new racer', fresh.mode === 'racing' && fresh.level === 1 && fresh.score === 0 && fresh.who === 'bit' && fresh.saved === 'bit', fresh);
    ok('Reward points are kept across a restart', fresh.points === 40, fresh.points);

    // Quit, with a bought Extra Time in play.
    await page.evaluate(() => { Progress.data.activePowerups.powerup_clock = 1; Game.start(1); });
    await page.click('#btn-pause');
    await page.click('#btn-quit');
    const out = await page.evaluate(() => ({
      mode: Game.mode, title: !document.getElementById('screen-title').hidden, hud: document.getElementById('hud').hidden,
      points: Progress.data.points, clock: !!Progress.data.activePowerups.powerup_clock,
    }));
    ok('Quit goes to the title screen', out.mode === 'title' && out.title && out.hud, out);
    ok('Quit keeps reward points and hands back an unused Extra Time', out.points === 40 && out.clock, out);

    await page.reload();
    await page.waitForFunction(() => typeof Game !== 'undefined' && Player.data);
    const saved = await page.evaluate(() => ({ points: Progress.data.points, who: Player.data.character }));
    ok('Points and racer are still there after closing the game', saved.points === 40 && saved.who === 'bit', saved);

    // A level that has its own racer picker restarts the same way.
    await page.click('#load-continue');
    await page.evaluate(() => Game.start(3));
    await page.click('#btn-pause');
    await page.click('#btn-restart');
    await page.click('#player-go');
    ok('Level 3 restarts too', await page.evaluate(() => Game.mode === 'racing' && Game.level.id === 3));
    ok('no page errors', errors.length === 0, errors);
  } catch (e) { failed++; console.log('  FAIL - threw:', e.message); }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
