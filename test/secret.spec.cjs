// Playwright checks for the bonus "Secret Message" (decode a word from 1s and 0s).
// Run: node test/secret.spec.cjs   (SHOTS_DIR=/some/dir saves screenshots)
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
  await page.waitForFunction(() => typeof SecretMsg !== 'undefined' && typeof Game !== 'undefined' && Player.data);
  // The bonus buttons live in a collapsed <details> on the title screen; most tests just need them reachable.
  if (openBonus) await page.evaluate(() => { document.getElementById('bonus-menu').open = true; });
  return { page, ctx, requests, errors };
}

async function testRules() {
  console.log('Rules: safe fixed word list; binary of each letter is right');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate(() => ({
      words: SecretRules.words.map((w) => w.word),
      allCaps: SecretRules.words.every((w) => /^[A-Z]{3,6}$/.test(w.word)),
      clues: SecretRules.words.every((w) => w.clue && w.clue.length > 10),
      b: SecretRules.bitsOf('B').map(Number).join(''),
      a: SecretRules.bitsOf('A').map(Number).join(''),
      z: SecretRules.bitsOf('Z').map(Number).join(''),
      roundTrip: SecretRules.words.every((w) => [...w.word].every((ch) => SecretRules.letterOf(SecretRules.bitsOf(ch)) === ch)),
      code: SecretRules.codeOf(SecretRules.bitsOf('T')),
      diff: SecretRules.differences(SecretRules.bitsOf('B'), 'B'),
      diff1: SecretRules.differences(SecretRules.bitsOf('C'), 'B'),
      diff2: SecretRules.differences(SecretRules.bitsOf('D'), 'B'),
      noLetter: SecretRules.letterOf([false, false, false, false, false, false, true]),
    }));
    ok('word list is a fixed set of 20 short capital words', r.words.length === 20 && r.allCaps, r.words);
    ok('every word has a kid-friendly clue', r.clues);
    ok('B = 1000010, A = 1000001, Z = 1011010', r.b === '1000010' && r.a === '1000001' && r.z === '1011010', [r.b, r.a, r.z]);
    ok('bitsOf -> letterOf round-trips for every letter used', r.roundTrip);
    ok('T is 84', r.code === 84, r.code);
    ok('differences counts mismatched lights', r.diff === 0 && r.diff1 === 1 && r.diff2 === 2, [r.diff, r.diff1, r.diff2]);
    ok('a number that is not a capital letter shows no letter', r.noLetter === '', r.noLetter);
    await ctx.close();
  } finally { await browser.close(); }
}

async function testPlay() {
  console.log('Play: pick BIT, wrong tries cost nothing, decode B-I-T, points once, at 360px');
  const browser = await launch();
  try {
    const { page, ctx, requests, errors } = await openPage(browser);
    ok('title screen has the Secret Message button', await page.isVisible('#btn-secret'));
    await page.click('#btn-secret');
    ok('secret screen opens, title closes', await page.isVisible('#screen-secret') && !(await page.isVisible('#screen-title')));
    ok('20 words to pick from and they are NOT spoiled on the buttons', (await page.$$("#secret-menu button")).length === 20 && !/BIT|BYTE/.test(await page.textContent('#secret-menu')));
    const before = await page.evaluate(() => Progress.data.points);
    await page.click('#secret-menu button[data-i="0"]');                 // BIT
    ok('play area shows, menu hides', await page.isVisible('#secret-play') && !(await page.isVisible('#secret-menu')));
    ok('word starts as blanks', (await page.textContent('#secret-word')).trim() === '_ _ _', await page.textContent('#secret-word'));
    const press = (i) => page.click(`#secret-mine .sm-cell[data-i="${i}"]`);
    const target = await page.$$eval('#secret-target .sm-cell', (cs) => cs.map((c) => c.textContent.charAt(0)).join(''));
    ok('the secret code for B shows as digits 1000010', target === '1000010', target);
    // Wrong on purpose: switch on the wrong light. No penalty, kind wording.
    await press(1);
    const wrongMsg = await page.textContent('#secret-status');
    ok('a wrong try says how many lights differ, never "wrong"', /lights? (is|are) different/.test(wrongMsg) && !/wrong|fail|lose/i.test(wrongMsg), wrongMsg);
    ok('live readout shows the number and letter of the player\'s own lights', (await page.textContent('#secret-num')) === '32' && (await page.textContent('#secret-letter')) === '?');
    await press(1);
    await page.click('#secret-tip-btn');
    ok('tip is opt-in and names the lights', /64, 2 lights|64, 2/.test(await page.textContent('#secret-tip')), await page.textContent('#secret-tip'));
    await press(0); await press(5);
    ok('B matches: status and Next button appear', /Match! 66 is the letter B/.test(await page.textContent('#secret-status')) && await page.isVisible('#secret-next'), await page.textContent('#secret-status'));
    ok('word reveals the first letter', (await page.textContent('#secret-word')).trim() === 'B _ _', await page.textContent('#secret-word'));
    ok('lights lock after a match', await page.$$eval('#secret-mine .sm-cell', (cs) => cs.every((c) => c.disabled)));
    // I = 73 = 1001001, T = 84 = 1010100
    for (const code of [73, 84]) {
      await page.click('#secret-next');
      const places = [64, 32, 16, 8, 4, 2, 1];
      for (let i = 0; i < 7; i++) if (code & places[i]) await press(i);
    }
    ok('last button says Reveal the word', (await page.textContent('#secret-next')) === 'Reveal the word');
    await page.click('#secret-next');
    ok('ending names the word and gives the clue', /You decoded BIT!/.test(await page.textContent('#secret-h')) && /smallest piece/.test(await page.textContent('#secret-intro')));
    ok('+10 points for taking part, once', (await page.evaluate(() => Progress.data.points)) === before + 10);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/secret-end-360.png` });
    await page.click('#secret-again');
    ok('Another word returns to the picker', await page.isVisible('#secret-menu'));
    await page.click('#secret-menu button[data-i="0"]');
    for (const code of [66, 73, 84]) {
      const places = [64, 32, 16, 8, 4, 2, 1];
      for (let i = 0; i < 7; i++) if (code & places[i]) await press(i);
      await page.click('#secret-next');
    }
    ok('decoding the SAME word again in the same visit pays nothing more', (await page.evaluate(() => Progress.data.points)) === before + 10);
    await page.click('#secret-back');
    ok('Back to menu returns to the title', await page.isVisible('#screen-title') && !(await page.isVisible('#screen-secret')));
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
      await page.click('#btn-secret');
      await page.click('#secret-menu button[data-i="7"]');      // ROBOT, a 5-letter word
      const m = await page.evaluate(() => {
        const rs = [...document.querySelectorAll('#secret-mine .sm-cell, #secret-target .sm-cell')].map((c) => c.getBoundingClientRect());
        const mine = [...document.querySelectorAll('#secret-mine .sm-cell')].map((c) => c.getBoundingClientRect());
        return { vw: innerWidth, scrollW: document.documentElement.scrollWidth, ovW: document.getElementById('screen-secret').scrollWidth,
          maxRight: Math.max(...rs.map((r) => r.right)), minLeft: Math.min(...rs.map((r) => r.left)), minW: Math.min(...mine.map((r) => r.width)), minH: Math.min(...mine.map((r) => r.height)) };
      });
      ok(`${w}x${h}: no sideways scroll`, m.scrollW <= m.vw && m.ovW <= m.vw, m);
      ok(`${w}x${h}: all 14 cells fit on screen`, m.maxRight <= m.vw && m.minLeft >= 0, m);
      ok(`${w}x${h}: your lights are at least 32px wide and 44px tall`, m.minW >= 32 && m.minH >= 44, m);
      if (SHOTS && w === 360 && h === 740) {
        await page.click('#secret-mine .sm-cell[data-i="0"]');
        await page.screenshot({ path: `${SHOTS}/secret-play-360.png` });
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
    await page.click('#btn-secret'); await page.click('#secret-menu button[data-i="0"]');
    await page.focus('#secret-mine .sm-cell[data-i="0"]');
    await page.keyboard.press('Space');
    ok('Space toggles the focused light', (await page.getAttribute('#secret-mine .sm-cell[data-i="0"]', 'aria-pressed')) === 'true');
    ok('aria-label names the light and its state', /Your 64 light, on/.test(await page.getAttribute('#secret-mine .sm-cell[data-i="0"]', 'aria-label')));
    ok('the secret code has a text label for screen readers', /Secret code: 1 0 0 0 0 1 0/.test(await page.getAttribute('#secret-target', 'aria-label')));
    await ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  console.log('Secret Message tests: bonus decode level\n');
  for (const t of [testRules, testPlay, testPhone, testKeyboard]) {
    try { await t(); } catch (e) { failed++; console.log('  FAIL -', t.name, 'threw:', e.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
