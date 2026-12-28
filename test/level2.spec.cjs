// Playwright checks for Level 2 "Meet 8" and the plug-in hooks it uses.
//
// Run: node test/level2.spec.cjs
// Needs no network. The Python auto-run on the end screen must print the
// real answer offline: the runner is built into the file, nothing downloads.
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const FILE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failed++; console.log('  FAIL -', name, detail !== undefined ? '(' + JSON.stringify(detail) + ')' : ''); }
}

async function withPage(run) {
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  // Keep tests offline: block every http(s) request. The Python reveal must still work.
  await page.route('**/*', (r) => /^https?:/.test(r.request().url()) ? r.abort() : r.continue());  // no open internet, ever
  try {
    await page.goto(FILE_URL);
    await page.waitForFunction(() => typeof Game !== 'undefined' && Progress && Player.data);
    await run(page);
  } finally { await browser.close(); }
}

// In-page autopilot: steer toward the bit Echo needs, dodge the rest. Wrong catches
// are free in Level 2, so the script always finishes even if it fumbles.
const AUTOPILOT = `
  window.__auto = setInterval(() => {
    if (Game.mode !== 'racing' || !Game.level.rules.neededBit) return;
    const s = Game.state, need = Game.level.rules.neededBit(s);
    const near = s.bits.filter((b) => b.z < 1).sort((a, b) => b.z - a.z);
    const good = near.find((b) => b.value === need);
    if (good) Input.lane = good.lane;
    else { const bad = new Set(near.filter((b) => b.z > 0.6).map((b) => b.lane)); Input.lane = [0, 1, 2].find((l) => !bad.has(l)) ?? 1; }
  }, 16);`;

async function testLevel1Untouched() {
  console.log('Level 1 still looks and plays like Level 1');
  await withPage(async (page) => {
    await page.click('#btn-play');
    for (const id of ['binary', 'normal', 'explorer', 'classic']) await page.click(`#onboard-grid button[data-id="${id}"]`);
    await page.waitForFunction(() => Game.mode === 'racing');
    const r = await page.evaluate(() => ({
      slots: [...document.querySelectorAll('#hud-slots .slot .place')].map((e) => e.textContent).join(','),
      colour: document.getElementById('hud-slots').classList.contains('colour'),
      time: !document.getElementById('pill-time').hidden, lives: !document.getElementById('pill-lives').hidden,
      slow: document.getElementById('btn-slow').hidden, code: document.getElementById('code').value,
      coach: document.getElementById('coach').textContent, music: Sound.music.wanted,
    }));
    ok('Level 1 has 3 slots: 4,2,1', r.slots === '4,2,1', r.slots);
    ok('Level 1 slots are not colour-coded', !r.colour);
    ok('Level 1 shows TIME and LIVES', r.time && r.lives);
    ok('Level 1 has no Slow button', r.slow);
    ok('Level 1 Python starter is still 101', r.code.includes('int("101", 2)'), r.code);
    ok('Level 1 intro line unchanged', r.coach === 'Make 5. The slots are worth 4, 2 and 1.', r.coach);
    ok('Level 1 wants no music', r.music === false);
  });
}

async function testLevel2Logic() {
  console.log('Level 2 rules: gate -> make 8, 9, 10 -> Kali story -> finish, no punishment');
  await withPage(async (page) => {
    const r = await page.evaluate(() => {
      const rules = Level2Rules, s = rules.newRound(), log = [];
      let q = null, story = null, wrongs = [], before = null;
      for (let i = 0; i < 40000; i++) {
        const need = s.slots.length < 4 && rules.script[s.beat].type === 'make' ? rules.neededBit(s) : 0;
        const near = s.bits.filter((b) => b.z < 1).sort((a, b) => b.z - a.z);
        // Every 7th step steer into ANY near bit, so some wrong catches happen on purpose.
        const target = i % 7 === 0 ? near[0] : near.find((b) => b.value === need);
        const lane = target ? target.lane : 1;
        before = { score: s.score, lives: s.lives, timeLeft: s.timeLeft };
        const events = rules.update(s, 0.05, lane, 0.05);
        for (const e of events) {
          log.push(e.type);
          if (e.type === 'wrong') wrongs.push({ e, before, after: { score: s.score, lives: s.lives, timeLeft: s.timeLeft } });
          if (e.type === 'gate') { q = rules.questionFor(e.beat); rules.answerGate(s, false); }   // answer WRONG on purpose
          if (e.type === 'story') { story = rules.stories[e.beat.id]; rules.storyDone(s); }
        }
        if (events.some((e) => e.type === 'finish')) break;
      }
      return { log, q, story, made: s.made, wrongs: wrongs.slice(0, 5), finished: log.includes('finish'), elapsed: s.elapsed };
    });
    ok('first event is the gate', r.log[0] === 'gate', r.log.slice(0, 3));
    ok('gate asks "In 1000, how much is the 1 worth?"', r.q && r.q.prompt === 'In 1000, how much is the 1 worth?', r.q && r.q.prompt);
    ok('the right answer is 8', r.q && r.q.choices.find((c) => c.correct).label === '8');
    ok('a wrong gate answer still moves on (makes happened)', r.made.length === 3);
    ok('makes are 8, then 9, then 10', r.made.map((m) => m.decimal).join(',') === '8,9,10', r.made);
    ok('binary is 1000, 1001, 1010', r.made.map((m) => m.binary).join(',') === '1000,1001,1010', r.made);
    ok('Kali story comes after the makes, before finish', r.log.lastIndexOf('numberDone') < r.log.indexOf('story') && r.log.indexOf('story') < r.log.indexOf('finish'));
    ok('story carries the gift question', r.story && r.story.ask === 'You earned 500 points! A website says you can swap them for a prize. What should you do first?');
    ok('story safe answer is exact', r.story && r.story.reply === 'Ask a grown-up you trust first. That is the safe thing to do.');
    ok('round finishes', r.finished);
    ok('some wrong catches happened in the sim', r.wrongs.length > 0, r.wrongs.length);
    ok('wrong catch costs no score, lives or time', r.wrongs.every((w) => w.before.score === w.after.score && w.before.lives === w.after.lives && w.before.timeLeft === w.after.timeLeft));
    ok('wrong catch hint says "Almost! That slot is ..."', r.wrongs.every((w) => /^Almost! That slot is [01]\./.test(w.e.hint)), r.wrongs[0] && r.wrongs[0].e.hint);
  });
}

async function testAutoSlow() {
  console.log('Auto-slow: bits slow down right before the choice');
  await withPage(async (page) => {
    const r = await page.evaluate(() => {
      const rules = Level2Rules, s = rules.newRound();
      s.beat = 1; s.target = 8; s.waiting = false; s.spawnIn = 99;
      s.bits = [{ id: 1, lane: 0, value: 1, z: 0.2 }, { id: 2, lane: 2, value: 1, z: 0.6 }];
      rules.update(s, 0.1, 1, 0.1);
      return { far: s.bits[0].z - 0.2, near: s.bits[1].z - 0.6 };
    });
    ok('a bit near Echo moves slower than a far one', r.near < r.far * 0.5, r);
  });
}

async function testLevel2EndToEnd() {
  console.log('Level 2 in the browser: name + racer, pause on panels, story, Python reveal, timer from run 2');
  await withPage(async (page) => {
    ok('title has a (hidden) Level 2 starter button', !!(await page.$('#btn-level-2')));
    await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
    await page.waitForSelector('#screen-player:not([hidden])');
    const avatars = await page.$$eval('#player-avatars button', (bs) => bs.map((b) => b.dataset.id));
    ok('player setup offers 6 racers', avatars.length === 6, avatars);
    ok('racers are Echo, Kali, Bit, Sprout, Alder, Zero Day', avatars.join(',') === 'echo,kali,bit,sprout,alder,zeroday', avatars);
    ok('Zero Day starts locked (no level finished yet)', await page.$eval('#player-avatars button[data-id="zeroday"]', (b) => b.disabled));
    await page.fill('#player-name', '   Sam the Very Long Name  ');
    await page.click('#player-avatars button[data-id="kali"]');
    // Speed the content up for the test only; the order and rules stay the same.
    await page.evaluate(() => Object.assign(Level2Rules.config, { travelSeconds: 0.9, spawnEverySeconds: 0.45, celebrateSeconds: 0.3, slowFactor: 0.6 }));
    await page.evaluate(() => Game.setSpeed(1.5));
    await page.click('#player-go');
    await page.waitForFunction(() => Game.mode === 'racing');
    const setup = await page.evaluate(() => ({
      name: Player.data.name, character: Player.data.character, worldCharacter: World.character,
      saved: JSON.parse(localStorage.getItem('ee_player_v1')).name,
      savedCharacter: JSON.parse(localStorage.getItem('ee_player_v1')).character,
      slots: [...document.querySelectorAll('#hud-slots .slot .place')].map((e) => e.textContent).join(','),
      colour: document.getElementById('hud-slots').classList.contains('colour'),
      timeHidden: document.getElementById('pill-time').hidden, livesHidden: document.getElementById('pill-lives').hidden,
      slowShown: !document.getElementById('btn-slow').hidden, timed: Level2Rules.config.timed,
    }));
    ok('name is trimmed and capped at 14 chars', setup.name === 'Sam the Ver', setup.name);   // input maxlength cuts first, then trim
    ok('name is saved locally', setup.saved === setup.name);
    ok('racer pick is saved and applied', setup.character === 'kali' && setup.worldCharacter === 'kali' && setup.savedCharacter === 'kali', setup);
    ok('4 slots: 8,4,2,1', setup.slots === '8,4,2,1', setup.slots);
    ok('slots are colour-coded', setup.colour);
    ok('no TIME and no LIVES on screen', setup.timeHidden && setup.livesHidden);
    ok('Slow button is shown', setup.slowShown);
    ok('first run is a practice run (not timed)', setup.timed === false);

    await page.click('#btn-slow');
    ok('Slow button turns slow mode on', await page.evaluate(() => Game.slow && document.getElementById('btn-slow').getAttribute('aria-pressed') === 'true'));

    await page.waitForFunction(() => Game.mode === 'question');
    ok('gate prompt is the 1000 question', (await page.textContent('#q-prompt')) === 'In 1000, how much is the 1 worth?');
    ok('Jolt hosts the gate', (await page.textContent('#q-kicker')) === "Jolt's gate");
    const t0 = await page.evaluate(() => Game.state.elapsed);
    await page.waitForTimeout(600);
    ok('the drive is paused while the question is up', (await page.evaluate(() => Game.state.elapsed)) === t0);
    // Pick a WRONG answer: soft feedback, still opens
    const wrongIdx = await page.$$eval('#q-choices button', (bs) => bs.findIndex((b) => b.children[1].textContent !== '8'));
    await page.click(`#q-choices button >> nth=${wrongIdx}`);
    const fb = await page.textContent('#q-feedback');
    ok('wrong gate pick says "Almost!" (no harsh penalty)', fb.startsWith('Almost!'), fb);
    ok('Go button reads "Let\'s make 8!"', (await page.textContent('#q-go')) === "Let's make 8!");
    await page.click('#q-go');
    await page.evaluate(AUTOPILOT);

    await page.waitForFunction(() => !document.getElementById('screen-story').hidden, null, { timeout: 90000 });
    ok('Kali story appears after the makes', (await page.evaluate(() => Game.state.made.map((m) => m.decimal).join(','))) === '8,9,10');
    ok('story shows the gift question', (await page.textContent('#story-lines')).includes('You earned 500 points! A website says you can swap them for a prize. What should you do first?'));
    ok('story is a breather: one answer, no wrong option', (await page.$$('#story-choices button')).length === 1);
    await page.click('#story-choices button');
    ok('Kali replies with the safe answer', (await page.textContent('#story-reply')).includes('Ask a grown-up you trust first. That is the safe thing to do.'));
    await page.click('#story-go');

    await page.waitForFunction(() => Game.mode === 'ended', null, { timeout: 30000 });
    const end = await page.evaluate(() => ({
      kicker: document.getElementById('end-kicker').textContent, h: document.getElementById('end-h').textContent,
      code: document.getElementById('code').value, extra: document.getElementById('end-extra').textContent,
      made: document.getElementById('end-made').textContent, runs: Player.runs(2), out: document.getElementById('py-out').textContent,
    }));
    ok('end screen says Level 2 complete', end.kicker === 'Level 2 complete', end.kicker);
    ok('Python reveal is print(int("1010", 2))', end.code.includes('print(int("1010", 2))'), end.code);
    ok('numbers built are listed in binary', end.made.includes('10 = 1010'), end.made);
    ok('run 1 shows no time, says it was practice', /Practice run done/.test(end.extra) && !/finished in/.test(end.extra), end.extra);
    ok('Echo ran the Python offline and printed 10 (built-in runner, no download)', end.out.trim() === '10', end.out);
    ok('run counted', end.runs === 1);

    await page.click('#btn-again');
    await page.waitForFunction(() => Game.mode === 'racing');
    ok('run 2 is timed', await page.evaluate(() => Level2Rules.config.timed === true));
    ok('Slow mode resets on a new run', await page.evaluate(() => Game.slow === false));
    ok('still no clock on screen in run 2', await page.evaluate(() => document.getElementById('pill-time').hidden));
    await page.waitForFunction(() => Game.mode === 'question');
    await page.click('#q-choices button >> nth=0');
    await page.click('#q-go');
    await page.waitForFunction(() => !document.getElementById('screen-story').hidden, null, { timeout: 90000 });
    await page.click('#story-choices button');
    await page.click('#story-go');
    await page.waitForFunction(() => Game.mode === 'ended', null, { timeout: 30000 });
    const extra2 = await page.textContent('#end-extra');
    ok('run 2 shows the one timer, at the end', /you finished in \d+s/.test(extra2), extra2);
    ok('best time saved', await page.evaluate(() => Number.isFinite(Player.data.best[2])));
  });
}

async function testTamperedPlayerData() {
  console.log('Player save: bad data is cleaned on load');
  await withPage(async (page) => {
    await page.evaluate(() => localStorage.setItem('ee_player_v1', JSON.stringify({ name: '\u0007Hi\u0000', runs: { 2: -5, 3: 'x' }, best: { 2: 12.7 } })));
    await page.reload();
    await page.waitForFunction(() => typeof Game !== 'undefined' && Player.data);
    const d = await page.evaluate(() => Player.data);
    ok('control characters stripped from name', d.name === 'Hi', d.name);
    ok('negative / non-number run counts dropped', d.runs[2] === undefined && d.runs[3] === undefined, d.runs);
    ok('best time floored to whole seconds', d.best[2] === 12, d.best);
  });
}

(async () => {
  console.log("Level 2 'Meet 8' tests\n");
  for (const t of [testLevel1Untouched, testLevel2Logic, testAutoSlow, testLevel2EndToEnd, testTamperedPlayerData]) {
    try { await t(); } catch (err) { failed++; console.log('  FAIL -', t.name, 'threw:', err.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
