// Playwright checks for Levels 3-5: "Meet 16", "Meet 32", "Spell a letter".
//
// Run: node test/levels345.spec.cjs
// Needs no network (the Python CDN is blocked, so Python is only checked for "it tried").
// Every layout check runs at 360px wide, the phone width the prompt doc asks for.
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const FILE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SHOTS = process.env.SHOTS_DIR || null;   // optional: save screenshots here
let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failed++; console.log('  FAIL -', name, detail !== undefined ? '(' + JSON.stringify(detail) + ')' : ''); }
}

// The spec for each level, written from the prompt doc. Anything the engine does is checked against it.
const SPEC = {
  3: { rules: () => Level3Rules, places: '16,8,4,2,1', prompt: 'In 10000, how much is the 1 worth?', right: '16',
       makes: [16, 17, 18], binary: ['10000', '10001', '10010'], python: 'print(int("10010", 2))', pyValue: 18, kicker: 'Level 3 complete' },
  4: { rules: () => Level4Rules, places: '32,16,8,4,2,1', prompt: 'In 100000, how much is the 1 worth?', right: '32',
       makes: [32, 33, 34], binary: ['100000', '100001', '100010'], python: 'print(int("100010", 2))', pyValue: 34, kicker: 'Level 4 complete' },
  5: { rules: () => Level5Rules, places: '64,32,16,8,4,2,1', prompt: 'In 1000000, how much is the 1 worth?', right: '64',
       makes: [64, 65], binary: ['1000000', '1000001'], python: 'print(chr(int("1000001", 2)))', pyValue: 65, kicker: 'Level 5 complete' },
};

async function openPage(browser, width = 360, height = 740, dpr = 1) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  // Keep it offline: block every http(s) request. The Python reveal must still work.
  await page.route('**/*', (r) => /^https?:/.test(r.request().url()) ? r.abort() : r.continue());  // no open internet, ever
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof Game !== 'undefined' && typeof Level5Rules !== 'undefined' && Player.data);
  return { page, ctx };
}

// Rules-only simulation, like level2.spec.cjs: steer to the needed bit, answer the gate
// wrong on purpose (wrong must still open), and check the event order and the builds.
async function testRules(n) {
  const sp = SPEC[n];
  console.log(`Level ${n} rules: gate -> ${sp.makes.join(', ')} -> Kali -> finish, no punishment`);
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate((n) => {
      const rules = LEVELS.find((l) => l.id === n).rules, s = rules.newRound(), log = [];
      let q = null, story = null, wrongs = [];
      for (let i = 0; i < 60000; i++) {
        const needed = rules.script[s.beat] && rules.script[s.beat].type === 'make' ? rules.neededBit(s) : 0;
        const near = s.bits.filter((b) => b.z < 1).sort((a, b) => b.z - a.z);
        // Every 7th step grabs ANY near bit on purpose, so wrong catches really happen.
        const target = i % 7 === 0 ? near[0] : near.find((b) => b.value === needed);
        const lane = target ? target.lane : 1;
        const before = { score: s.score, lives: s.lives, timeLeft: s.timeLeft };
        const events = rules.update(s, 0.05, lane, 0.05);
        for (const e of events) {
          log.push(e.type);
          if (e.type === 'wrong') wrongs.push({ e, before, after: { score: s.score, lives: s.lives, timeLeft: s.timeLeft } });
          if (e.type === 'gate') { q = rules.questionFor(e.beat); rules.answerGate(s, false); }
          if (e.type === 'story') { story = rules.stories[e.beat.id]; rules.storyDone(s); }
        }
        if (events.some((ev) => ev.type === 'finish')) break;
      }
      return {
        log, q: q && { prompt: q.prompt, right: q.choices.find((c) => c.correct).label },
        story, made: s.made, wrongs: wrongs.slice(0, 5), finished: log.includes('finish'),
        places: rules.places, python: rules.python, text: rules.text,
      };
    }, n);
    ok(`slots are ${sp.places}`, r.places.join(',') === sp.places, r.places);
    ok(`first event is the gate`, r.log[0] === 'gate', r.log.slice(0, 3));
    ok(`gate asks "${sp.prompt}"`, r.q && r.q.prompt === sp.prompt, r.q && r.q.prompt);
    ok(`the right answer is ${sp.right}`, r.q && r.q.right === sp.right, r.q && r.q.right);
    ok(`makes are ${sp.makes.join(', ')}`, r.made.map((m) => m.decimal).join(',') === sp.makes.join(','), r.made);
    ok(`binary is ${sp.binary.join(', ')}`, r.made.map((m) => m.binary).join(',') === sp.binary.join(','), r.made);
    ok('Kali story comes after the makes, before finish',
      r.log.lastIndexOf('numberDone') < r.log.indexOf('story') && r.log.indexOf('story') < r.log.indexOf('finish'));
    ok('story carries the locked safety question', r.story && r.story.ask === 'You earned 500 points! A website says you can swap them for a prize. What should you do first?');
    ok('story safe answer is exact', r.story && r.story.reply === 'Ask a grown-up you trust first. That is the safe thing to do.');
    ok('round finishes', r.finished);
    ok('some wrong catches happened in the sim', r.wrongs.length > 0, r.wrongs.length);
    ok('wrong catch costs no score, lives or time',
      r.wrongs.every((w) => w.before.score === w.after.score && w.before.lives === w.after.lives && w.before.timeLeft === w.after.timeLeft));
    ok('wrong catch hint starts "Almost! That slot is"', r.wrongs.every((w) => /^Almost! That slot is [01]\./.test(w.e.hint)), r.wrongs[0] && r.wrongs[0].e.hint);
    ok(`Python is ${sp.python}`, r.python.starter.includes(sp.python), r.python.starter);
    await ctx.close();
  } finally { await browser.close(); }
}

// The "you check it" line must match what Python prints. Level 5 checks the LETTER.
async function testCheckPython() {
  console.log('Check-it line: matches the printed answer, and says nothing when it does not');
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate((c) => ({
      l3: Level3Rules.checkPython(c.py3, ['18']), l3bad: Level3Rules.checkPython(c.py3, ['17']),
      l4: Level4Rules.checkPython(c.py4, ['34']),
      l5: Level5Rules.checkPython(c.py5, ['A']), l5bad: Level5Rules.checkPython(c.py5, ['65']),
    }), { py3: SPEC[3].python, py4: SPEC[4].python, py5: SPEC[5].python });
    ok('Level 3 check line for 18', /10010 = .* = 18\. Python printed 18\. It matches!/.test(r.l3), r.l3);
    ok('Level 3 says nothing when the output is wrong', r.l3bad === '', r.l3bad);
    ok('Level 4 check line for 34', /100010 = .* = 34/.test(r.l4), r.l4);
    ok('Level 5 check line for the letter A', /1000001 = .* = 65/.test(r.l5) && /"A"/.test(r.l5), r.l5);
    ok('Level 5 says nothing when Python printed the number, not the letter', r.l5bad === '', r.l5bad);
    await ctx.close();
  } finally { await browser.close(); }
}

// Layout at 360px: no sideways scroll, every slot and every gate choice on screen.
async function testPhone(n) {
  const sp = SPEC[n];
  console.log(`Level ${n} at 360px: no sideways scroll, slots and gate choices fit`);
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser, 360, 740, 1);
    await page.evaluate((n) => { Game.start(n); }, n);
    await page.waitForFunction(() => Game.mode === 'racing');
    const hud = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const boxes = [...document.querySelectorAll('#hud-slots .slot')].map((el) => el.getBoundingClientRect());
      const hudSlots = document.getElementById('hud-slots').getBoundingClientRect();
      return {
        vw, scrollW: document.documentElement.scrollWidth,
        slotsLeft: Math.min(...boxes.map((b) => b.left)), slotsRight: Math.max(...boxes.map((b) => b.right)),
        hudSlotsW: hudSlots.width, count: boxes.length,
      };
    });
    ok('page has no sideways scroll at 360px', hud.scrollW <= hud.vw, hud);
    ok(`all ${sp.places.split(',').length} slots fit on screen`, hud.count === sp.places.split(',').length && hud.slotsLeft >= 0 && hud.slotsRight <= hud.vw, hud);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/level${n}-race-360.png` });

    await page.waitForFunction(() => Game.mode === 'question', null, { timeout: 30000 });
    const gate = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const btns = [...document.querySelectorAll('#q-choices button')].map((b) => b.getBoundingClientRect());
      return { vw, scrollW: document.documentElement.scrollWidth, allIn: btns.every((b) => b.left >= 0 && b.right <= vw), n: btns.length };
    });
    ok('gate choices all fit at 360px', gate.allIn && gate.n === 3, gate);
    ok('gate page has no sideways scroll', gate.scrollW <= gate.vw, gate);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/level${n}-gate-360.png` });
    await ctx.close();
  } finally { await browser.close(); }
}

// Start screen: Levels 3-5 have their own Play buttons with the new labels, and the old ones are gone.
async function testStartScreen() {
  console.log('Start screen: roadmap labels and Play buttons for Levels 3-5 (360px)');
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser, 360, 740, 1);
    const labels = await page.$$eval('#levels li', (ls) => ls.map((l) => l.textContent));
    ok('roadmap has "Level 3: Meet 16", "Level 4: Meet 32", "Level 5: Spell a letter"',
      ['Level 3: Meet 16', 'Level 4: Meet 32', 'Level 5: Spell a letter'].every((t) => labels.some((l) => l.startsWith(t))), labels);
    // Old placeholder names for Levels 2-5 before the binary-counting pivot. "Loops" is now a
    // real, later level (7), so this only checks Levels 1-5 don't carry a leftover placeholder.
    const levels1to5 = labels.filter((l) => /^Level [1-5]:/.test(l));
    ok('old labels are gone', !levels1to5.some((l) => /Loops|If \/ else|Lists|Hexadecimal/.test(l)), levels1to5);
    for (const id of [3, 4, 5]) {
      const btn = await page.$(`#btn-level-${id}`);
      ok(`Play button for Level ${id} exists`, !!btn);
      if (btn) {
        const box = await btn.boundingBox();
        ok(`Level ${id} button fits 360px`, box && box.x >= 0 && box.x + box.width <= 360, box);
      }
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/title-360.png` });
    await ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  console.log("Levels 3-5 tests: Meet 16, Meet 32, Spell a letter\n");
  const tests = [
    () => testRules(3), () => testRules(4), () => testRules(5),
    testCheckPython,
    () => testPhone(3), () => testPhone(4), () => testPhone(5),
    testStartScreen,
  ];
  for (const t of tests) {
    try { await t(); } catch (err) { failed++; console.log('  FAIL - threw:', err.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
