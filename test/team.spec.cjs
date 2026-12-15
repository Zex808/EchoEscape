// Playwright checks for the bonus "Team Build" (2 players, 1 screen, co-op).
// Run: node test/team.spec.cjs   (SHOTS_DIR=/some/dir saves screenshots)
const path = require('path');
const { chromium } = require('playwright');

const FILE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SHOTS = process.env.SHOTS_DIR || '';
let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failed++; console.log('  FAIL -', name, detail !== undefined ? '(' + JSON.stringify(detail) + ')' : ''); }
}
const launch = () => chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
async function openPage(browser, width = 360, height = 740, openBonus = true) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const requests = [];
  page.on('request', (r) => { // The game itself starts loading Python (Pyodide) in the background; the harness aborts that. Anything else would be new.
    if (!/^(file|data|blob):/.test(r.url()) && !r.url().startsWith('https://cdn.jsdelivr.net/npm/pyodide')) requests.push(r.url()); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.abort());
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof TeamBuild !== 'undefined' && typeof Game !== 'undefined' && Player.data);
  // The bonus buttons live in a collapsed <details> on the title screen; most tests just need them reachable.
  if (openBonus) await page.evaluate(() => { document.getElementById('bonus-menu').open = true; });
  return { page, ctx, requests, errors };
}

// Pure rules: nobody can finish a round alone, and the maths is right.
async function testRules() {
  console.log('Rules: every round needs BOTH players; lights split cleanly between them');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate(() => ({
      places: TeamRules.places, targets: TeamRules.targets,
      owners: TeamRules.places.map((p) => TeamRules.ownerOf(p)),
      both: TeamRules.targets.map((t) => TeamRules.bothNeeded(t)),
      needs: TeamRules.targets.map((t) => TeamRules.needs(t)),
      status: [TeamRules.status(10, 4), TeamRules.status(10, 13), TeamRules.status(10, 10)],
      sum: TeamRules.sum([true, false, false, true, false, true, false]),
    }));
    ok('seven lights 64..1', r.places.join() === '64,32,16,8,4,2,1', r.places);
    ok('Player 1 owns 64,16,4,1 and Player 2 owns 32,8,2', r.owners.join() === '1,2,1,2,1,2,1', r.owners);
    ok('five rounds', r.targets.join() === '6,11,37,74,127', r.targets);
    ok('every round needs lights from BOTH players (nobody can win alone)', r.both.every(Boolean), r.both);
    ok('needs() adds back up to the target', r.needs.every((n, i) => [...n[1], ...n[2]].reduce((a, b) => a + b, 0) === r.targets[i]), r.needs);
    ok('status: low / high / win', r.status[0].state === 'low' && r.status[0].diff === 6 && r.status[1].state === 'high' && r.status[1].diff === 3 && r.status[2].state === 'win', r.status);
    ok('sum adds the lit lights (64 + 8 + 2 = 74)', r.sum === 74, r.sum);
    await ctx.close();
  } finally { await browser.close(); }
}

// The five bonus buttons sit in one collapsed section so the title screen stays short on a phone.
async function testBonusMenu() {
  console.log('Bonus menu: collapsed by default, opens with the keyboard, stays open after a game');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser, 360, 740, false);
    ok('starts closed: the five bonus buttons are hidden', !(await page.isVisible('#btn-team')) && !(await page.isVisible('#btn-secret')) && !(await page.isVisible('#btn-mirror')) && !(await page.isVisible('#btn-sandbox')) && !(await page.isVisible('#btn-pass')));
    ok('the summary says how many bonus games there are', /Bonus games \(5\)/.test(await page.textContent('#bonus-menu summary')));
    await page.focus('#bonus-menu summary');
    await page.keyboard.press('Enter');
    ok('Enter on the summary opens it and shows all five buttons', await page.isVisible('#btn-team') && await page.isVisible('#btn-secret') && await page.isVisible('#btn-mirror') && await page.isVisible('#btn-sandbox') && await page.isVisible('#btn-pass'));
    await page.click('#btn-sandbox'); await page.click('#sandbox-back');
    ok('coming back from a game leaves the section open', await page.isVisible('#btn-sandbox') && await page.isVisible('#btn-pass'));
    const m = await page.evaluate(() => ({ vw: innerWidth, scrollW: document.documentElement.scrollWidth,
      right: Math.max(...['btn-team', 'btn-secret', 'btn-mirror', 'btn-sandbox', 'btn-pass'].map((id) => document.getElementById(id).getBoundingClientRect().right)) }));
    ok('open menu has no sideways scroll at 360px', m.scrollW <= m.vw && m.right <= m.vw, m);
    await ctx.close();
  } finally { await browser.close(); }
}

// Real UI at phone width: play all five rounds, check wording, tip, points, layout.
async function testPlay() {
  console.log('Play: title button -> 5 rounds -> team ending, at 360px');
  const browser = await launch();
  try {
    const { page, ctx, requests, errors } = await openPage(browser);
    ok('title screen has the Team Build button', await page.isVisible('#btn-team'));
    await page.click('#btn-team');
    ok('team screen opens and the title screen closes', await page.isVisible('#screen-team') && !(await page.isVisible('#screen-title')));
    ok('Player 1 has 4 lights and Player 2 has 3', (await page.$$('#team-slots-1 .team-slot')).length === 4 && (await page.$$('#team-slots-2 .team-slot')).length === 3);
    const pointsBefore = await page.evaluate(() => Progress.data.points);
    const click = (place) => page.click(`.team-slot[data-place="${place}"]`);
    const status = () => page.textContent('#team-status');

    // Round 1: make 6 = 4 (P1) + 2 (P2). Try too many first: wrong costs nothing.
    ok('round 1 target is 6', (await page.textContent('#team-target')) === '6');
    ok('starts low: says how many more', /0\. 6 more to go|have 0.*6 more to go/.test(await status()), await status());
    await click(64);
    ok('too many: kind wording, no "wrong"', /too many/.test(await status()) && !/wrong|fail|lose/i.test(await status()), await status());
    ok('the 64 light reads ON (not colour only)', /ON/.test(await page.textContent('.team-slot[data-place="64"]')));
    await click(64);
    await click(4);
    ok('Player 1 alone cannot finish: still asks for more', /2 more to go/.test(await status()), await status());
    ok('no Next button yet', !(await page.isVisible('#team-next')));
    await page.click('#team-tip-btn');
    const tip = await page.textContent('#team-tip');
    ok('tip is opt-in and says who needs what', /Player 1 needs the 4/.test(tip) && /Player 2 needs the 2/.test(tip), tip);
    await click(2);
    ok('both together: 6 is built', /6! You built it together/.test(await status()), await status());
    ok('Next round appears and lights lock', await page.isVisible('#team-next') && (await page.$$eval('.team-slot', (bs) => bs.every((b) => b.disabled))));
    ok('9+ points for taking part: +10 granted', (await page.evaluate(() => Progress.data.points)) === pointsBefore + 10, await page.evaluate(() => Progress.data.points));

    // Rounds 2-5, each by exact needs.
    for (let r = 1; r < 5; r++) {
      await page.click('#team-next');
      const target = Number(await page.textContent('#team-target'));
      const needs = await page.evaluate((t) => TeamRules.needs(t), target);
      for (const pl of [...needs[1], ...needs[2]]) await click(pl);
      ok(`round ${r + 1}: ${target} built together`, new RegExp(`${target}! You built it together`).test(await status()), await status());
    }
    ok('last round button says Finish', (await page.textContent('#team-next')) === 'Finish');
    ok('five rounds = +50 points total', (await page.evaluate(() => Progress.data.points)) === pointsBefore + 50);
    await page.click('#team-next');
    ok('ending is the same for both: team wording, no winner', /as a team/.test(await page.textContent('#team-h')) && !/winner|you won|beat/i.test(await page.textContent('#screen-team')), await page.textContent('#team-h'));
    ok('team bonus line shows +50', /\+50 points for the two of you/.test(await status()), await status());
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/team-end-360.png` });
    await page.click('#team-back');
    ok('Back to menu returns to the title screen', await page.isVisible('#screen-title') && !(await page.isVisible('#screen-team')));
    ok('title points label updated', (await page.textContent('#points-total')) === String(pointsBefore + 50));
    ok('no network requests and no script errors', requests.length === 0 && errors.length === 0, { requests, errors });
    await ctx.close();
  } finally { await browser.close(); }
}

// Playing again earns again (a new play-through), but one play-through never double-pays.
async function testPointsDedupe() {
  console.log('Points: once per round per play-through, never double-paid');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const p0 = Progress.data.points;
      TeamBuild.open();
      const a = TeamRules.needs(TeamRules.targets[0]);
      const press = (pl) => document.querySelector(`.team-slot[data-place="${pl}"]`).click();
      [...a[1], ...a[2]].forEach(press);
      const afterWin = Progress.data.points;
      TeamBuild.win();                                      // a duplicate win call in the same round
      const afterDup = Progress.data.points;
      return { p0, afterWin, afterDup };
    });
    ok('a round pays 10 once', r.afterWin === r.p0 + 10, r);
    ok('a duplicate win in the same round pays nothing more', r.afterDup === r.afterWin, r);
    await ctx.close();
  } finally { await browser.close(); }
}

// Layout: 360px wide on a short phone (640) and a normal one (740): nothing sideways, touch targets big.
async function testPhone() {
  console.log('Phone layout: 360px, no sideways scroll, big touch targets');
  const browser = await launch();
  try {
    for (const [w, h] of [[360, 740], [360, 640], [320, 568]]) {
      const { page, ctx } = await openPage(browser, w, h);
      await page.click('#btn-team');
      const m = await page.evaluate(() => {
        const bs = [...document.querySelectorAll('.team-slot')].map((b) => b.getBoundingClientRect());
        return { vw: innerWidth, scrollW: document.documentElement.scrollWidth, overlayScrollW: document.getElementById('screen-team').scrollWidth,
          minW: Math.min(...bs.map((r) => r.width)), minH: Math.min(...bs.map((r) => r.height)), maxRight: Math.max(...bs.map((r) => r.right)) };
      });
      ok(`${w}x${h}: no sideways scroll`, m.scrollW <= m.vw && m.overlayScrollW <= m.vw, m);
      ok(`${w}x${h}: every light is at least 44px and fully on screen`, m.minW >= 44 && m.minH >= 44 && m.maxRight <= m.vw, m);
      if (SHOTS && w === 360 && h === 740) {
        await page.click('.team-slot[data-place="4"]');
        await page.screenshot({ path: `${SHOTS}/team-play-360.png` });
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
}

// Keyboard only: Tab to a light, press Space, it toggles (it is a real button).
async function testKeyboard() {
  console.log('Keyboard: lights are real buttons that work with Space/Enter');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    await page.click('#btn-team');
    await page.focus('.team-slot[data-place="4"]');
    await page.keyboard.press('Space');
    ok('Space toggles the focused light', (await page.getAttribute('.team-slot[data-place="4"]', 'aria-pressed')) === 'true');
    ok('aria-label names the player and the light', /Player 1, the 4 light, on/.test(await page.getAttribute('.team-slot[data-place="4"]', 'aria-label')));
    await page.keyboard.press('Enter');
    ok('Enter toggles it back off', (await page.getAttribute('.team-slot[data-place="4"]', 'aria-pressed')) === 'false');
    await ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  console.log('Team Build tests: bonus co-op level\n');
  for (const t of [testRules, testBonusMenu, testPlay, testPointsDedupe, testPhone, testKeyboard]) {
    try { await t(); } catch (e) { failed++; console.log('  FAIL -', t.name, 'threw:', e.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
