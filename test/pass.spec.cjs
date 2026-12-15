// Playwright checks for the bonus "Pass-the-Code": make a number code from a safe word, crack one back.
// Run: node test/pass.spec.cjs   (SHOTS_DIR=/some/dir saves screenshots)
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
async function openPage(browser, width = 360, height = 740) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const requests = [], errors = [];
  page.on('request', (r) => {
    // The game loads Python (Pyodide) in the background and the harness aborts that. Anything else is new.
    if (!/^(file|data|blob):/.test(r.url()) && !r.url().startsWith('https://cdn.jsdelivr.net/npm/pyodide')) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.abort());
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof PassCode !== 'undefined' && Player.data);
  await page.evaluate(() => { document.getElementById('bonus-menu').open = true; });
  return { page, ctx, requests, errors };
}

async function testRules() {
  console.log('Rules: codes, cleaning, decoding only safe words');
  const browser = await launch();
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate(() => ({
      echo: PassRules.codeOf('ECHO'), bit: PassRules.codeOf('BIT'),
      clean: PassRules.clean('  66,73 <b>84</b>  '),
      dec: SecretRules.words.map((w) => PassRules.decode(PassRules.codeOf(w.word).join(' ')) === w.word),
      messy: PassRules.decode('  66   73 84 '),
      notWord: PassRules.decode('66 73 85'), letters: PassRules.looksLikeLetters('66 73 85'), notLetters: PassRules.looksLikeLetters('1 2 3'),
      empty: PassRules.decode(''), partial: PassRules.decode('66 73'), py: PassRules.pythonOf('BIT'),
    }));
    ok('ECHO is 69 67 72 79', JSON.stringify(r.echo) === '[69,67,72,79]', r.echo);
    ok('BIT is 66 73 84', JSON.stringify(r.bit) === '[66,73,84]', r.bit);
    ok('cleaning keeps only the numbers (commas count as spaces)', r.clean === '66 73 84', r.clean);
    ok('every safe word round-trips', r.dec.every(Boolean), r.dec);
    ok('extra spaces still decode', r.messy === 'BIT', r.messy);
    ok('a made-up word of capital letters is NOT revealed', r.notWord === '' && r.letters === true && r.notLetters === false);
    ok('empty and partial codes decode to nothing', r.empty === '' && r.partial === '');
    ok('the Python line is real', r.py === 'print(ord("B"), ord("I"), ord("T"))', r.py);
    await ctx.close();
  } finally { await browser.close(); }
}

async function testPlay() {
  console.log('Play: make a code, crack a code, points, at 360px');
  const browser = await launch();
  try {
    const { page, ctx, requests, errors } = await openPage(browser);
    const p0 = await page.evaluate(() => Progress.data.points);
    await page.click('#btn-pass');
    ok('opens its own screen', await page.isVisible('#screen-pass') && !(await page.isVisible('#btn-play')));
    await page.click('#pass-send-btn');
    ok('send side shows the safe words only', (await page.locator('#pass-words button').count()) === 20);
    await page.click('#pass-words button[data-word="ECHO"]');
    ok('shows the code 69 67 72 79', (await page.textContent('#pass-code')) === '69 67 72 79');
    ok('shows the Python', /ord\("E"\)/.test(await page.textContent('#pass-py')));
    ok('first make pays 10 points, in the status', /\+10 points/.test(await page.textContent('#pass-status')));
    await page.click('#pass-words button[data-word="BIT"]');
    ok('making a second code pays nothing more', !/\+10 points/.test(await page.textContent('#pass-status')));
    await page.click('#pass-back');
    ok('back goes to the Pass-the-Code home, not the title', await page.isVisible('#pass-send-btn'));
    await page.click('#pass-get-btn');
    await page.fill('#pass-input', '66 73 85');
    await page.click('#pass-decode');
    ok('a made-up word is not revealed, and the wording is kind', /not one of our safe words/.test(await page.textContent('#pass-status')) && !/Cracked/.test(await page.textContent('#pass-status')));
    await page.fill('#pass-input', 'hello <b>x</b>');
    ok('letters and symbols cannot be typed', (await page.inputValue('#pass-input')).trim() === '');
    await page.fill('#pass-input', '');
    await page.click('#pass-decode');
    ok('empty input gets a hint', /Type some numbers/.test(await page.textContent('#pass-status')));
    await page.click('#pass-tip-btn');
    ok('tip appears on request', /A is 65/.test(await page.textContent('#pass-tip')));
    await page.fill('#pass-input', '66 73 84');
    await page.press('#pass-input', 'Enter');
    const st = await page.textContent('#pass-status');
    ok('Enter cracks it, names the word, pays 10', /Cracked it! The word is BIT/.test(st) && /\+10 points/.test(st), st);
    await page.click('#pass-practice');
    ok('practice fills a real safe code', /^[0-9 ]+$/.test(await page.inputValue('#pass-input')) && await page.evaluate(() => !!PassRules.decode(document.getElementById('pass-input').value)));
    await page.click('#pass-decode');
    ok('practice decodes but pays nothing again', !/\+10 points/.test(await page.textContent('#pass-status')) && /Cracked it/.test(await page.textContent('#pass-status')));
    const p1 = await page.evaluate(() => Progress.data.points);
    ok('exactly 20 participation points in total', p1 - p0 === 20, [p0, p1]);
    const m = await page.evaluate(() => { const c = document.querySelector('#screen-pass .card'); return { vw: innerWidth, sw: document.documentElement.scrollWidth, cw: c.scrollWidth, cc: c.clientWidth }; });
    ok('no sideways scroll at 360px', m.sw <= m.vw && m.cw <= m.cc + 1, m);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pass-360.png') });
    await page.click('#pass-back'); await page.click('#pass-back');
    ok('Back returns to the title with the section still open', await page.isVisible('#btn-pass') && await page.isVisible('#btn-play'));
    ok('no network requests, no page errors', requests.length === 0 && errors.length === 0, { requests, errors });
    await ctx.close();
  } finally { await browser.close(); }
}

async function testPhone() {
  console.log('Layout: 320x568 and 360x640');
  const browser = await launch();
  try {
    for (const [w, h] of [[320, 568], [360, 640]]) {
      const { page, ctx } = await openPage(browser, w, h);
      await page.click('#btn-pass'); await page.click('#pass-send-btn'); await page.click('#pass-words button[data-word="ROBOT"]');
      const m = await page.evaluate(() => ({ vw: innerWidth, sw: document.documentElement.scrollWidth,
        btn: Math.min(...[...document.querySelectorAll('#pass-words button')].map((b) => b.getBoundingClientRect().height)),
        code: document.getElementById('pass-code').getBoundingClientRect().right }));
      ok(`${w}px: no sideways scroll, buttons at least 44px tall, code fits`, m.sw <= m.vw && m.btn >= 44 && m.code <= m.vw, m);
      await ctx.close();
    }
  } finally { await browser.close(); }
}

(async () => {
  for (const t of [testRules, testPlay, testPhone]) await t();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
