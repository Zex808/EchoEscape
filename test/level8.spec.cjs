// Playwright checks for Level 8: "Fork in the Road" (E-C-H-O).
//
// Run: node test/level8.spec.cjs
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

const SPEC = {
  places: '64,32,16,8,4,2,1', prompt: 'Which number has the 64 slot lit?', right: '70',
  makes: [40, 70, 25], binary: ['0101000', '1000110', '0011001'],
  kicker: 'Level 8 complete',
};

async function openPage(browser, width = 360, height = 740, dpr = 1) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.abort());
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof Game !== 'undefined' && typeof Level8Rules !== 'undefined' && Player.data);
  return { page, ctx };
}

// Rules-only simulation: steer to the needed bit, answer the gate wrong on purpose
// (wrong must still open), and check the event order, the builds and no punishment.
async function testRules() {
  console.log(`Level 8 rules: gate -> ${SPEC.makes.join(', ')} (40 left, 70 right, 25 left) -> Kali -> finish, no punishment`);
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const rules = LEVELS.find((l) => l.id === 8).rules, s = rules.newRound(), log = [];
      let q = null, story = null, wrongs = [], coachLines = [];
      for (let i = 0; i < 80000; i++) {
        const needed = rules.script[s.beat] && rules.script[s.beat].type === 'make' ? rules.neededBit(s) : 0;
        const near = s.bits.filter((b) => b.z < 1).sort((a, b) => b.z - a.z);
        const target = i % 7 === 0 ? near[0] : near.find((b) => b.value === needed);
        const lane = target ? target.lane : 1;
        const before = { score: s.score, lives: s.lives, timeLeft: s.timeLeft };
        const events = rules.update(s, 0.05, lane, 0.05);
        for (const e of events) {
          log.push(e.type);
          if (e.type === 'wrong') wrongs.push({ e, before, after: { score: s.score, lives: s.lives, timeLeft: s.timeLeft } });
          if (e.type === 'gate') { q = rules.questionFor(e.beat); rules.answerGate(s, false); }
          if (e.type === 'story') { story = rules.stories[e.beat.id]; rules.storyDone(s); }
          if (e.type === 'numberDone') coachLines.push(e.decimal);
        }
        if (events.some((ev) => ev.type === 'finish')) break;
      }
      return {
        log, q: q && { prompt: q.prompt, right: q.choices.find((c) => c.correct).label },
        story, made: s.made, wrongs: wrongs.slice(0, 5), finished: log.includes('finish'),
        places: rules.places, python: rules.python, text: rules.text, coachLines,
      };
    });
    ok(`slots are ${SPEC.places}`, r.places.join(',') === SPEC.places, r.places);
    ok(`first event is the gate`, r.log[0] === 'gate', r.log.slice(0, 3));
    ok(`gate asks "${SPEC.prompt}"`, r.q && r.q.prompt === SPEC.prompt, r.q && r.q.prompt);
    ok(`the right answer is ${SPEC.right}`, r.q && r.q.right === SPEC.right, r.q && r.q.right);
    ok(`makes are ${SPEC.makes.join(', ')} (40 left, 70 right, 25 left)`, r.made.map((m) => m.decimal).join(',') === SPEC.makes.join(','), r.made);
    ok(`binary is ${SPEC.binary.join(', ')}`, r.made.map((m) => m.binary).join(',') === SPEC.binary.join(','), r.made);
    ok('Kali story comes after the makes, before finish',
      r.log.lastIndexOf('numberDone') < r.log.indexOf('story') && r.log.indexOf('story') < r.log.indexOf('finish'));
    ok('story carries the locked safety question', r.story && r.story.ask === 'You earned 500 points! A website says you can swap them for a prize. What should you do first?');
    ok('story safe answer is exact', r.story && r.story.reply === 'Ask a grown-up you trust first. That is the safe thing to do.');
    ok('round finishes', r.finished);
    ok('some wrong catches happened in the sim', r.wrongs.length > 0, r.wrongs.length);
    ok('wrong catch costs no score, lives or time',
      r.wrongs.every((w) => w.before.score === w.after.score && w.before.lives === w.after.lives && w.before.timeLeft === w.after.timeLeft));
    ok('wrong catch hint starts "Almost! That slot is"', r.wrongs.every((w) => /^Almost! That slot is [01]\./.test(w.e.hint)), r.wrongs[0] && r.wrongs[0].e.hint);
    ok('the starter code actually contains an if / else', /if\s+\w+\s*>=\s*64\s*:/.test(r.python.starter) && /else\s*:/.test(r.python.starter), r.python.starter);
    ok('a coach line fires for each of 40, 70, 25', r.coachLines.join(',') === '40,70,25', r.coachLines);
    await ctx.close();
  } finally { await browser.close(); }
}

// The "you check it" line requires a real loop over the four codes, and says nothing for
// four separate chr() calls (Level 6's trick) or for the wrong printed word.
async function testCheckPython() {
  console.log('Check-it line: requires a real if/else, matches a path line, says nothing otherwise');
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser);
    const ifCode = "number = 70\nif number >= 64:\n    print('64 is lit - go RIGHT')\nelse:\n    print('64 is dark - go LEFT')";
    const noIfCode = "print('64 is lit - go RIGHT')";
    const r = await page.evaluate((c) => ({
      good: Level8Rules.checkPython(c.ifCode, ['64 is lit - go RIGHT']),
      goodLeft: Level8Rules.checkPython(c.ifCode, ['64 is dark - go LEFT']),
      badOutput: Level8Rules.checkPython(c.ifCode, ['hello']),
      noIf: Level8Rules.checkPython(c.noIfCode, ['64 is lit - go RIGHT']),
    }), { ifCode, noIfCode });
    ok('check line fires for a real if/else that printed a path', /64/.test(r.good) && /RIGHT/.test(r.good), r.good);
    ok('also fires for the LEFT path (number = 40)', /LEFT/.test(r.goodLeft), r.goodLeft);
    ok('says nothing when the printed line is wrong', r.badOutput === '', r.badOutput);
    ok('says nothing when there is no if/else, even if the line is right', r.noIf === '', r.noIf);
    await ctx.close();
  } finally { await browser.close(); }
}

// Layout at 360px: no sideways scroll, every slot and every gate choice on screen.
async function testPhone() {
  console.log('Level 8 at 360px: no sideways scroll, slots and gate choices fit');
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser, 360, 740, 1);
    await page.evaluate(() => { Game.start(8); });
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
    ok(`all ${SPEC.places.split(',').length} slots fit on screen`, hud.count === SPEC.places.split(',').length && hud.slotsLeft >= 0 && hud.slotsRight <= hud.vw, hud);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/level8-race-360.png` });

    await page.waitForFunction(() => Game.mode === 'question', null, { timeout: 30000 });
    const gate = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const btns = [...document.querySelectorAll('#q-choices button')].map((b) => b.getBoundingClientRect());
      return { vw, scrollW: document.documentElement.scrollWidth, allIn: btns.every((b) => b.left >= 0 && b.right <= vw), n: btns.length };
    });
    ok('gate choices all fit at 360px', gate.allIn && gate.n === 3, gate);
    ok('gate page has no sideways scroll', gate.scrollW <= gate.vw, gate);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/level8-gate-360.png` });
    await ctx.close();
  } finally { await browser.close(); }
}

// Start screen: Level 8 has its own Play button with the new label.
async function testStartScreen() {
  console.log('Start screen: roadmap label and Play button for Level 8 (360px)');
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser, 360, 740, 1);
    const labels = await page.$$eval('#levels li', (ls) => ls.map((l) => l.textContent));
    ok('roadmap has "Level 8: Fork in the Road"', labels.some((l) => l.startsWith('Level 8: Fork in the Road')), labels);
    const btn = await page.$('#btn-level-8');
    ok('Play button for Level 8 exists', !!btn);
    if (btn) {
      const box = await btn.boundingBox();
      ok('Level 8 button fits 360px', box && box.x >= 0 && box.x + box.width <= 360, box);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/title-level8-360.png` });
    await ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  console.log("Level 8 tests: Fork in the Road (if / else)\n");
  const tests = [testRules, testCheckPython, testPhone, testStartScreen];
  for (const t of tests) {
    try { await t(); } catch (err) { failed++; console.log('  FAIL - threw:', err.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
