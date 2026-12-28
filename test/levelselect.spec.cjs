// Playwright checks for the "Pick a level" screen. Run: node test/levelselect.spec.cjs
const path = require('path');
const { chromium } = require('playwright');
const FILE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failed++; console.log('  FAIL -', name, detail !== undefined ? '(' + JSON.stringify(detail) + ')' : ''); }
}
const launch = () => chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
async function openPage(browser, w = 360, h = 740, runs = null) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.abort());
  if (runs) await page.addInitScript((r) => localStorage.setItem('ee_player_v1', JSON.stringify({ name: 'Kit', runs: r, best: {}, character: 'echo', nullRule: 10 })), runs);
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof Game !== 'undefined' && Player.data);
  if (await page.isVisible('#screen-load')) await page.click('#load-continue');
  return { page, ctx, errors };
}
(async () => {
  const browser = await launch();
  try {
    console.log('Level select: tiles, ticks, starting a level, layout');
    const { page, ctx, errors } = await openPage(browser, 360, 740, { 1: 1, 3: 2 });
    await page.click('#btn-levels');
    ok('opens its own screen', await page.isVisible('#screen-levels') && !(await page.isVisible('#btn-play')));
    const tiles = await page.$$eval('#levels-grid button', (b) => b.map((x) => ({ id: x.dataset.level, t: x.textContent, h: x.getBoundingClientRect().height })));
    ok('one tile for each of the 10 levels', tiles.length === 10 && tiles.map((t) => t.id).join() === '1,2,3,4,5,6,7,8,9,10', tiles.map((t) => t.id));
    ok('finished levels show a tick, new ones do not', /✓/.test(tiles[0].t) && /✓/.test(tiles[2].t) && !/✓/.test(tiles[1].t), tiles.map((t) => t.t));
    ok('tiles are at least 44px tall', tiles.every((t) => t.h >= 44), tiles.map((t) => t.h));
    // Saved runs {1, 3}: Level 2 is open (1 is done), 3 was finished, 4 is open (3 is done), 5-10 are locked.
    const locked = await page.$$eval('#levels-grid button', (b) => b.filter((x) => x.getAttribute('aria-disabled') === 'true').map((x) => x.dataset.level));
    ok('Levels 5-10 are locked, 1-4 open', locked.join() === '5,6,7,8,9,10', locked);
    const m = await page.evaluate(() => ({ vw: innerWidth, sw: document.documentElement.scrollWidth }));
    ok('no sideways scroll at 360px', m.sw <= m.vw, m);
    await page.click('#levels-grid button[data-level="8"]');
    ok('tapping a locked level says why and stays put', await page.isVisible('#screen-levels') && /finish Level 7/.test(await page.textContent('#levels-msg')));
    ok('two practice picks', (await page.$$('#practice-grid button')).length === 2);
    await page.click('#levels-back');
    ok('Back returns to the title', await page.isVisible('#btn-play') && !(await page.isVisible('#screen-levels')));
    ok('Continue offers Level 2 (the first open level not done)', /Level 2/.test(await page.textContent('#btn-continue')) && await page.isVisible('#btn-continue'));
    await page.click('#btn-levels'); await page.click('#levels-grid button[data-level="4"]');
    await page.waitForSelector('#screen-levels', { state: 'hidden' });
    ok('tapping open Level 4 leaves the select screen and starts Level 4 (title hidden)', !(await page.isVisible('#screen-levels')) && !(await page.isVisible('#btn-levels')));
    ok('no page errors', errors.length === 0, errors);
    await ctx.close();
    const small = await openPage(browser, 320, 568);
    await small.page.click('#btn-levels');
    const m2 = await small.page.evaluate(() => ({ vw: innerWidth, sw: document.documentElement.scrollWidth }));
    ok('no sideways scroll at 320px', m2.sw <= m2.vw, m2);
    await small.ctx.close();
  } finally { await browser.close(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
