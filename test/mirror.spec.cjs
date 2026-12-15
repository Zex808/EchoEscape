// Playwright checks for the bonus "Mirror Maze" (palindromes) and "Sandbox" (free play).
// Run: node test/mirror.spec.cjs   (SHOTS_DIR=/some/dir saves screenshots)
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
  const requests = [], errors = [];
  page.on('request', (r) => {
    // The game itself loads Python (Pyodide) in the background and the harness aborts that. Anything else would be new.
    if (!/^(file|data|blob):/.test(r.url()) && !r.url().startsWith('https://cdn.jsdelivr.net/npm/pyodide')) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.abort());
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof MirrorMaze !== 'undefined' && typeof Sandbox !== 'undefined' && Player.data);
  // The bonus buttons live in a collapsed <details> on the title screen; most tests just need them reachable.
  if (openBonus) await page.evaluate(() => { document.getElementById('bonus-menu').open = true; });
  return { page, ctx, requests, errors };
}
const PLACES = [64, 32, 16, 8, 4, 2, 1];

async function testRules() {
  console.log('Rules: mirror maths, every puzzle has exactly one right answer, sandbox characters');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate(() => ({
      mirrors: ['1001001', '1011101', '101', '1'].map((p) => MirrorRules.isMirror(p)),
      nots: ['1001011', '1100100', '10'].map((p) => MirrorRules.isMirror(p)),
      spot: MirrorRules.spot.map((q) => ({ n: q.options.filter((o) => MirrorRules.isMirror(o)).length, right: MirrorRules.isMirror(q.options[q.answer]), len: q.options.every((o) => o.length === 7) })),
      build: MirrorRules.build.map((n) => ({ n, mirror: MirrorRules.isMirror(MirrorRules.patternOf(n)), pat: MirrorRules.patternOf(n) })),
      hint: MirrorRules.hint('1001011'), hintOk: MirrorRules.hint('1001001'),
      chars: [65, 97, 32, 0, 127, 33, 48].map((n) => SandboxRules.charOf(n)),
      py65: SandboxRules.pythonOf(65), py5: SandboxRules.pythonOf(5),
      num: SandboxRules.numberOf([true, false, false, false, false, false, true]),
    }));
    ok('mirrors are recognised', r.mirrors.every(Boolean), r.mirrors);
    ok('non-mirrors are rejected', r.nots.every((x) => !x), r.nots);
    ok('each "spot the mirror" row has exactly one mirror and it is the answer', r.spot.every((q) => q.n === 1 && q.right && q.len), r.spot);
    ok('every "build" target is a real mirror number (65, 73, 99, 85)', r.build.map((b) => b.n).join() === '65,73,99,85' && r.build.every((b) => b.mirror), r.build);
    ok('the hint explains left vs right-backwards, and is silent for a real mirror', /left side is 100/.test(r.hint) && /read backwards, is 110/.test(r.hint) && r.hintOk === '', [r.hint, r.hintOk]);
    ok('sandbox characters: 65 A, 97 a, 32 space, 0 and 127 none, 33 !, 48 0', r.chars.join('|') === 'A|a|space|||!|0', r.chars);
    ok('python line for 65 shows int() and chr()', /int\("1000001", 2\)/.test(r.py65) && /chr\(65\)/.test(r.py65), r.py65);
    ok('no chr() line for a number with no character (5)', !/chr\(/.test(r.py5), r.py5);
    ok('sandbox number adds the lit lights (64 + 1 = 65)', r.num === 65, r.num);
    await ctx.close();
  } finally { await browser.close(); }
}

async function testMirrorPlay() {
  console.log('Mirror Maze play: 3 spot rounds + 4 builds, kind wording, one payout, at 360px');
  const browser = await launch();
  try {
    const { page, ctx, requests, errors } = await openPage(browser);
    ok('title has the Mirror Maze button', await page.isVisible('#btn-mirror'));
    await page.click('#btn-mirror');
    ok('mirror screen opens, title closes', await page.isVisible('#screen-mirror') && !(await page.isVisible('#screen-title')));
    const before = await page.evaluate(() => Progress.data.points);
    const status = () => page.textContent('#mirror-status');
    // Spot round 1: answer is option 0. Try a wrong one first.
    await page.click('#mirror-options button[data-i="1"]');
    ok('a wrong pick explains it kindly (never "wrong")', /backwards is .*different/.test(await status()) && !/wrong|fail|lose/i.test(await status()), await status());
    ok('...and the round stays open', !(await page.isVisible('#mirror-next')) && (await page.$$eval('#mirror-options button', (bs) => bs.every((b) => !b.disabled))));
    await page.click('#mirror-options button[data-i="0"]');
    ok('the right pick is celebrated and Next appears', /^Yes!/.test(await status()) && await page.isVisible('#mirror-next'), await status());
    await page.click('#mirror-next');
    await page.click('#mirror-options button[data-i="1"]'); await page.click('#mirror-next');
    await page.click('#mirror-options button[data-i="2"]'); await page.click('#mirror-next');
    ok('after 3 spot rounds the build phase starts with 7 lights and target 65', await page.isVisible('#mirror-build') && (await page.textContent('#mirror-target')) === '65' && (await page.$$('#mirror-mine .sm-cell')).length === 7);
    const press = (i) => page.click(`#mirror-mine .sm-cell[data-i="${i}"]`);
    await press(1);
    ok('too many: kind wording', /too many|more to go/.test(await status()) && !/wrong/i.test(await status()), await status());
    await press(1);
    await page.click('#mirror-tip-btn');
    ok('tip is opt-in and shows the sum', /65 = 64 \+ 1/.test(await page.textContent('#mirror-tip')), await page.textContent('#mirror-tip'));
    await press(0); await press(6);
    ok('65 built: names the pattern and says mirror', /65 is 1000001.*mirror/i.test(await status()), await status());
    ok('lights lock after a win', await page.$$eval('#mirror-mine .sm-cell', (cs) => cs.every((c) => c.disabled)));
    for (const t of [73, 99, 85]) {
      await page.click('#mirror-next');
      ok(`build round target ${t}`, (await page.textContent('#mirror-target')) === String(t));
      for (let i = 0; i < 7; i++) if (t & PLACES[i]) await press(i);
    }
    ok('last button says Finish', (await page.textContent('#mirror-next')) === 'Finish');
    await page.click('#mirror-next');
    ok('ending: found the mirrors, mentions palindromes, no winner wording', /found the mirrors/.test(await page.textContent('#mirror-h')) && /palindromes/.test(await page.textContent('#mirror-intro')) && !/winner|you won|beat/i.test(await page.textContent('#screen-mirror')));
    ok('+10 points for taking part', (await page.evaluate(() => Progress.data.points)) === before + 10);
    const again = await page.evaluate(() => { MirrorMaze.finish(); return Progress.data.points; });
    ok('finishing twice in one play-through never double-pays', again === before + 10, again);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/mirror-end-360.png` });
    await page.click('#mirror-back');
    ok('Back to menu returns to the title', await page.isVisible('#screen-title') && !(await page.isVisible('#screen-mirror')));
    ok('no network requests and no script errors', requests.length === 0 && errors.length === 0, { requests, errors });
    await ctx.close();
  } finally { await browser.close(); }
}

async function testSandboxPlay() {
  console.log('Sandbox play: no goals, no points, live number / character / Python');
  const browser = await launch();
  try {
    const { page, ctx, requests, errors } = await openPage(browser);
    await page.click('#btn-sandbox');
    ok('sandbox opens', await page.isVisible('#screen-sandbox') && !(await page.isVisible('#screen-title')));
    const before = await page.evaluate(() => Progress.data.points);
    ok('starts at 0000000 / 0 / no character', (await page.textContent('#sandbox-bin')) === '0000000' && (await page.textContent('#sandbox-num')) === '0' && /no character/.test(await page.textContent('#sandbox-char')));
    const press = (i) => page.click(`#sandbox-mine .sm-cell[data-i="${i}"]`);
    await press(0); await press(6);
    ok('64 + 1 = 65, binary 1000001, character A', (await page.textContent('#sandbox-num')) === '65' && (await page.textContent('#sandbox-bin')) === '1000001' && (await page.textContent('#sandbox-char')) === 'A');
    ok('the Python snippet matches', /print\(chr\(65\)\)/.test(await page.textContent('#sandbox-py')) && /int\("1000001", 2\)/.test(await page.textContent('#sandbox-py')));
    await press(5);
    ok('67 is C', (await page.textContent('#sandbox-num')) === '67' && (await page.textContent('#sandbox-char')) === 'C');
    await page.click('#sandbox-clear');
    ok('Clear resets everything', (await page.textContent('#sandbox-num')) === '0');
    await page.click('#sandbox-random');
    const n = Number(await page.textContent('#sandbox-num'));
    ok('Surprise me gives a number from 0 to 127 that matches the lights', n >= 0 && n <= 127 && (await page.$$eval('#sandbox-mine .sm-cell', (cs, ) => cs.reduce((t, c, i) => t + (c.getAttribute('aria-pressed') === 'true' ? [64, 32, 16, 8, 4, 2, 1][i] : 0), 0))) === n, n);
    ok('the sandbox gives no points (nothing to grind)', (await page.evaluate(() => Progress.data.points)) === before);
    await page.click('#sandbox-back');
    ok('Back to menu returns to the title', await page.isVisible('#screen-title') && !(await page.isVisible('#screen-sandbox')));
    ok('no network requests and no script errors', requests.length === 0 && errors.length === 0, { requests, errors });
    await ctx.close();
  } finally { await browser.close(); }
}

async function testPhone() {
  console.log('Phone layout: 360 / 320 wide, no sideways scroll, lights usable');
  const browser = await launch();
  try {
    for (const [w, h] of [[360, 740], [360, 640], [320, 568]]) {
      const { page, ctx } = await openPage(browser, w, h);
      for (const which of ['mirror', 'sandbox']) {
        await page.click(`#btn-${which}`);
        if (which === 'mirror') await page.evaluate(() => { MirrorMaze.step = 3; MirrorMaze.show(); });
        const m = await page.evaluate((id) => {
          const cells = [...document.querySelectorAll(`#${id}-mine .sm-cell`)].map((c) => c.getBoundingClientRect());
          return { vw: innerWidth, scrollW: document.documentElement.scrollWidth, ovW: document.getElementById('screen-' + id).scrollWidth,
            maxRight: Math.max(...cells.map((r) => r.right)), minLeft: Math.min(...cells.map((r) => r.left)), minW: Math.min(...cells.map((r) => r.width)), minH: Math.min(...cells.map((r) => r.height)) };
        }, which);
        ok(`${which} ${w}x${h}: no sideways scroll`, m.scrollW <= m.vw && m.ovW <= m.vw, m);
        ok(`${which} ${w}x${h}: all 7 lights on screen, >= 32px wide and 44px tall`, m.maxRight <= m.vw && m.minLeft >= 0 && m.minW >= 32 && m.minH >= 44, m);
        if (SHOTS && w === 360 && h === 740) {
          await page.click(`#${which === 'mirror' ? 'mirror' : 'sandbox'}-mine .sm-cell[data-i="0"]`);
          await page.screenshot({ path: `${SHOTS}/${which}-play-360.png` });
        }
        await page.click(`#${which}-back`);
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
}

async function testKeyboard() {
  console.log('Keyboard: lights are real buttons that work with Space');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    await page.click('#btn-sandbox');
    await page.focus('#sandbox-mine .sm-cell[data-i="6"]');
    await page.keyboard.press('Space');
    ok('Space toggles a sandbox light', (await page.textContent('#sandbox-num')) === '1' && (await page.getAttribute('#sandbox-mine .sm-cell[data-i="6"]', 'aria-pressed')) === 'true');
    ok('aria-label names the light and its state', /The 1 light, on/.test(await page.getAttribute('#sandbox-mine .sm-cell[data-i="6"]', 'aria-label')));
    await page.click('#sandbox-back'); await page.click('#btn-mirror');
    ok('mirror options have screen-reader labels', /Pattern 1 0 0 1 0 0 1/.test(await page.getAttribute('#mirror-options button[data-i="0"]', 'aria-label')));
    await ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  console.log('Mirror Maze + Sandbox tests: bonus levels\n');
  for (const t of [testRules, testMirrorPlay, testSandboxPlay, testPhone, testKeyboard]) {
    try { await t(); } catch (e) { failed++; console.log('  FAIL -', t.name, 'threw:', e.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
