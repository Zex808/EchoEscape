// Playwright checks for the save/load system (one local slot, autosave, manual Save,
// welcome-back screen) and the 6-racer avatar picker (one locked: Zero Day;
// the rest are starters) added on top of the locked engine and Levels 1-5.
//
// Run: node test/saveload.spec.cjs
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

async function openPage(browser, { width = 1000, height = 800 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => /^https?:/.test(r.request().url()) ? r.abort() : r.continue());  // no open internet, ever
  await page.goto(FILE_URL);
  await page.waitForFunction(() => typeof Game !== 'undefined' && Progress && Player.data);
  return { page, ctx };
}

async function withPage(run, opts) {
  const browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  try {
    const { page, ctx } = await openPage(browser, opts);
    await run(page);
    await ctx.close();
  } finally { await browser.close(); }
}

// Seeds a save in localStorage, then reloads so Game.boot() runs against it fresh -
// the same thing a returning player's browser would already hold.
async function seedSave(page, { player, progress }) {
  await page.evaluate(({ player, progress }) => {
    if (player) localStorage.setItem('ee_player_v1', JSON.stringify(player));
    if (progress) localStorage.setItem('ee_progress_v1', JSON.stringify(progress));
  }, { player, progress });
  await page.reload();
  await page.waitForFunction(() => typeof Game !== 'undefined' && Progress && Player.data);
}

async function testNoSaveSkipsLoadScreen() {
  console.log('A brand new player never sees the welcome-back screen');
  await withPage(async (page) => {
    const r = await page.evaluate(() => ({
      loadHidden: document.getElementById('screen-load').hidden,
      titleHidden: document.getElementById('screen-title').hidden,
    }));
    ok('screen-load stays hidden with no save', r.loadHidden);
    ok('title screen shows straight away', !r.titleHidden);
  });
}

async function testWelcomeBackScreen() {
  console.log('A returning player sees a welcome-back screen that summarises their save');
  await withPage(async (page) => {
    await seedSave(page, {
      player: { name: 'Ari', runs: { 1: 2, 2: 1 }, best: {}, character: 'bit' },
      progress: { points: 230, unlocked: ['trim_mint'], grantedKeys: [], activePowerups: {}, avatar: 'trim_mint' },
    });
    const r = await page.evaluate(() => ({
      loadVisible: !document.getElementById('screen-load').hidden,
      titleHidden: document.getElementById('screen-title').hidden,
      name: document.getElementById('load-name').textContent,
      summary: document.getElementById('load-summary').textContent,
    }));
    ok('screen-load shows on relaunch when a save exists', r.loadVisible && r.titleHidden, r);
    ok('welcome-back greets the saved name', r.name.includes('Ari'), r.name);
    ok('summary shows the saved points', r.summary.includes('230 points'), r.summary);
    ok('summary shows levels played', r.summary.includes('2 of 10 levels played'), r.summary);

    await page.click('#load-continue');
    const after = await page.evaluate(() => ({
      loadHidden: document.getElementById('screen-load').hidden,
      titleHidden: document.getElementById('screen-title').hidden,
      name: Player.data.name, character: Player.data.character, worldCharacter: World.character, points: Progress.data.points,
    }));
    ok('Continue dismisses the welcome-back screen', after.loadHidden && !after.titleHidden);
    ok('Continue keeps the saved profile intact', after.name === 'Ari' && after.character === 'bit' && after.worldCharacter === 'bit', after);
    ok('Continue keeps the saved points', after.points === 230, after.points);
  });
}

async function testStartFreshClearsSave() {
  console.log('"Start a new game" clears the one save slot after a confirm');
  await withPage(async (page) => {
    await seedSave(page, {
      player: { name: 'Ari', runs: { 1: 2 }, best: {}, character: 'kali' },
      progress: { points: 90, unlocked: ['trim_mint'], grantedKeys: [], activePowerups: {}, avatar: 'trim_mint' },
    });
    await page.waitForSelector('#screen-load:not([hidden])');
    let dialogSeen = false;
    page.once('dialog', (d) => { dialogSeen = true; d.accept(); });
    await page.click('#load-fresh');
    await page.waitForFunction(() => Player.data.name === '');
    const r = await page.evaluate(() => ({
      name: Player.data.name, points: Progress.data.points, character: Player.data.character, worldCharacter: World.character,
      storedPlayer: localStorage.getItem('ee_player_v1'), storedProgress: localStorage.getItem('ee_progress_v1'),
      loadHidden: document.getElementById('screen-load').hidden, titleHidden: document.getElementById('screen-title').hidden,
    }));
    ok('a confirm dialog was shown before wiping the save', dialogSeen);
    ok('name resets to empty', r.name === '', r.name);
    ok('points reset to 0', r.points === 0, r.points);
    ok('racer resets to Echo', r.character === 'echo' && r.worldCharacter === 'echo', r);
    // Nothing re-writes localStorage until the next real action (a name, a grant, Save) -
    // that is correct: an untouched reload would derive the same clean defaults anyway.
    ok('old save data is gone, not left behind', r.storedPlayer === null && r.storedProgress === null, r);
    ok('lands back on the title screen', r.loadHidden && !r.titleHidden);
  });
}

async function testStartFreshDeclined() {
  console.log('Declining the confirm on "Start a new game" keeps the save');
  await withPage(async (page) => {
    await seedSave(page, { player: { name: 'Ari', runs: {}, best: {}, character: 'echo' }, progress: null });
    await page.waitForSelector('#screen-load:not([hidden])');
    page.once('dialog', (d) => d.dismiss());
    await page.click('#load-fresh');
    const r = await page.evaluate(() => ({ name: Player.data.name, loadHidden: document.getElementById('screen-load').hidden }));
    ok('declining the confirm keeps the saved name', r.name === 'Ari', r.name);
    ok('declining the confirm leaves the welcome-back screen up', !r.loadHidden);
  });
}

async function testManualSaveButton() {
  console.log('The Save button writes immediately and shows a confirmation');
  await withPage(async (page) => {
    await page.evaluate(() => { Player.setName('Robin'); Progress.grant('test-key', 40); });
    const before = await page.evaluate(() => document.getElementById('save-status').hidden);
    ok('save confirmation starts hidden', before);
    await page.click('#btn-save');
    const r = await page.evaluate(() => ({
      hidden: document.getElementById('save-status').hidden, text: document.getElementById('save-status').textContent,
      stored: JSON.parse(localStorage.getItem('ee_player_v1')).name,
    }));
    ok('clicking Save shows a confirmation', !r.hidden && r.text === 'Saved!', r);
    ok('the current name is in localStorage', r.stored === 'Robin', r.stored);
  });
}

async function testAutosaveNeedsNoButton() {
  console.log('Progress is written to localStorage the moment it happens, with no Save click');
  await withPage(async (page) => {
    await page.evaluate(() => Progress.grant('autosave-key', 25));
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('ee_progress_v1')).points);
    ok('a points grant autosaves without pressing Save', stored === 25, stored);
  });
}

async function testFiveRacersNullLocked() {
  console.log('Player setup offers 6 racers; Zero Day is locked until every level is finished once');
  await withPage(async (page) => {
    await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
    await page.waitForSelector('#screen-player:not([hidden])');
    const r = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('#player-avatars button')];
      return {
        ids: btns.map((b) => b.dataset.id),
        nullDisabled: btns.find((b) => b.dataset.id === 'zeroday').disabled,
        nullLockNote: btns.find((b) => b.dataset.id === 'zeroday').querySelector('.lock-note')?.textContent || '',
        echoPressed: btns.find((b) => b.dataset.id === 'echo').getAttribute('aria-pressed'),
      };
    });
    ok('6 racers offered', r.ids.length === 6 && r.ids.join(',') === 'echo,kali,bit,sprout,alder,zeroday', r.ids);
    ok('Zero Day starts disabled', r.nullDisabled === true);
    ok('Zero Day shows a lock note', r.nullLockNote.includes('\u{1F512}'), r.nullLockNote);
    ok('Echo is the default selection', r.echoPressed === 'true');

    // Clicking a locked racer does nothing - selection stays on Echo.
    await page.click('#player-avatars button[data-id="zeroday"]', { force: true });
    const stillEcho = await page.evaluate(() => document.querySelector('#player-avatars button[data-id="echo"]').getAttribute('aria-pressed'));
    ok('clicking the locked Null tile changes nothing', stillEcho === 'true');

    // Pick Sprout instead, confirm it is saved and applied to World.
    await page.click('#player-avatars button[data-id="sprout"]');
    await page.click('#player-go');
    const applied = await page.evaluate(() => ({ character: Player.data.character, worldCharacter: World.character }));
    ok('Sprout is saved and applied', applied.character === 'sprout' && applied.worldCharacter === 'sprout', applied);
  });
}

async function testNullStaysLockedAfterFive() {
  console.log('Zero Day stays locked with only Levels 1-5 (or 1-9) finished');
  for (const done of [5, 9]) {
    await withPage(async (page) => {
      const runs = {}; for (let i = 1; i <= done; i++) runs[i] = 1;
      await seedSave(page, {
        player: { name: 'Max', runs, best: {}, character: 'null', nullRule: 10 },
        progress: { points: 500, unlocked: ['trim_mint'], grantedKeys: [], activePowerups: {}, avatar: 'trim_mint' },
      });
      await page.click('#load-continue');
      await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
      await page.waitForSelector('#screen-player:not([hidden])');
      const n = await page.$eval('#player-avatars button[data-id="zeroday"]', (b) => ({ disabled: b.disabled, text: b.textContent }));
      ok(`Null locked after ${done} levels, even with 500 points`, n.disabled && /10 levels/.test(n.text), n);
      const chosen = await page.evaluate(() => PlayerSetup.chosen);
      ok(`a saved Null pick falls back to Echo while locked (${done})`, chosen === 'echo', chosen);
    });
  }
}

async function testNullGrandfathered() {
  console.log('Zero Day is grandfathered for saves made under the old Levels 1-5 rule');
  const cases = [[5, true, 'old save with Levels 1-5 done keeps Null'], [4, false, 'old save with only 4 levels does not get Null']];
  for (const [done, open, label] of cases) {
    await withPage(async (page) => {
      const runs = {}; for (let i = 1; i <= done; i++) runs[i] = 1;
      await seedSave(page, {
        player: { name: 'Old', runs, best: {}, character: 'null' },   // no nullRule: made before the change
        progress: { points: 5, unlocked: ['trim_mint'], grantedKeys: [], activePowerups: {}, avatar: 'trim_mint' },
      });
      await page.click('#load-continue');
      await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
      await page.waitForSelector('#screen-player:not([hidden])');
      const n = await page.$eval('#player-avatars button[data-id="zeroday"]', (b) => b.disabled);
      ok(label, n === !open, n);
    });
  }
  await withPage(async (page) => {
    const r = await page.evaluate(() => {
      Player.data.runs = {}; for (let i = 1; i <= 9; i++) Player.data.runs[i] = 1; Player.data.nullUnlocked = false;
      const before = Player.nullOpen(); Player.finishRun(10, 5, false);
      return { before, after: Player.nullOpen(), saved: JSON.parse(localStorage.getItem(Player.KEY)).nullUnlocked };
    });
    ok('finishing Level 10 opens Null and remembers it', r.before === false && r.after === true && r.saved === true, r);
  });
}

async function testNullUnlocksAfterAllTenLevels() {
  console.log('Zero Day unlocks once every level has a finished run, never from a points total');
  await withPage(async (page) => {
    await seedSave(page, {
      player: { name: 'Max', runs: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 }, best: {}, character: 'echo' },
      progress: { points: 5, unlocked: ['trim_mint'], grantedKeys: [], activePowerups: {}, avatar: 'trim_mint' },
    });
    await page.click('#load-continue');
    await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
    await page.waitForSelector('#screen-player:not([hidden])');
    const nullBtn = await page.$eval('#player-avatars button[data-id="zeroday"]', (b) => ({ disabled: b.disabled, lockNote: !!b.querySelector('.lock-note') }));
    ok('Zero Day unlocks once all 10 levels are finished (not a points check - only 5 points here)', !nullBtn.disabled && !nullBtn.lockNote, nullBtn);

    await page.click('#player-avatars button[data-id="zeroday"]');
    await page.click('#player-go');
    const applied = await page.evaluate(() => ({ character: Player.data.character, worldCharacter: World.character }));
    ok('Zero Day can be picked and applied once unlocked', applied.character === 'zeroday' && applied.worldCharacter === 'zeroday', applied);
  });
}

async function testRacerPersistsAcrossReload() {
  console.log('The chosen racer is part of the one save slot and survives a reload');
  await withPage(async (page) => {
    await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
    await page.waitForSelector('#screen-player:not([hidden])');
    await page.click('#player-avatars button[data-id="bit"]');
    await page.click('#player-go');
    await page.waitForFunction(() => Game.mode === 'racing');
    await page.reload();
    await page.waitForFunction(() => typeof Game !== 'undefined' && Player.data);
    const r = await page.evaluate(() => ({ character: Player.data.character, worldCharacter: World.character }));
    ok('racer choice survives a reload (one local save slot)', r.character === 'bit' && r.worldCharacter === 'bit', r);
  });
}

async function testAvatarPicker360() {
  console.log('Avatar picker and welcome-back screen fit a 360px phone width');
  await withPage(async (page) => {
    await page.$eval('#btn-level-2', (b) => b.click());   // hidden starter button (see 4e-2 UNLOCKS)
    await page.waitForSelector('#screen-player:not([hidden])');
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const tiles = [...document.querySelectorAll('#player-avatars button')];
      return {
        vw, scrollW: document.documentElement.scrollWidth,
        allIn: tiles.every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= vw + 1; }),
        n: tiles.length,
        namesVisible: tiles.every((b) => b.querySelector('.avatar-name').getBoundingClientRect().width > 0),
      };
    });
    ok('no sideways scroll at 360px', r.scrollW <= r.vw + 1, r);
    ok('all 6 racer tiles fit on screen', r.allIn && r.n === 6, r);
    ok('racer names are visible (not clipped to zero width)', r.namesVisible);
  }, { width: 360, height: 740 });

  await withPage(async (page) => {
    await seedSave(page, { player: { name: 'Sam', runs: { 1: 1 }, best: {}, character: 'echo' }, progress: { points: 40, unlocked: ['trim_mint'], grantedKeys: [], activePowerups: {}, avatar: 'trim_mint' } });
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const card = document.querySelector('#screen-load .card').getBoundingClientRect();
      const btns = [...document.querySelectorAll('#screen-load .btn')];
      return { vw, scrollW: document.documentElement.scrollWidth, cardFits: card.right <= vw + 1, allBtnsIn: btns.every((b) => b.getBoundingClientRect().right <= vw + 1) };
    });
    ok('welcome-back screen has no sideways scroll at 360px', r.scrollW <= r.vw + 1, r);
    ok('welcome-back card fits the 360px width', r.cardFits, r);
    ok('Continue / Start new game buttons fit at 360px', r.allBtnsIn, r);
  }, { width: 360, height: 740 });
}

async function testEngineUntouched() {
  console.log('Level 1 and the beat-level engine are untouched by the save/avatar work');
  await withPage(async (page) => {
    await page.click('#btn-play');
    for (const id of ['binary', 'normal', 'explorer', 'classic']) await page.click(`#onboard-grid button[data-id="${id}"]`);
    await page.waitForFunction(() => Game.mode === 'racing');
    const r = await page.evaluate(() => ({
      character: World.character, slots: [...document.querySelectorAll('#hud-slots .slot .place')].map((e) => e.textContent).join(','),
    }));
    ok('Level 1 always races as Echo, regardless of any saved racer pick', r.character === 'echo', r.character);
    ok('Level 1 still has 3 slots: 4,2,1', r.slots === '4,2,1', r.slots);
  });
}

(async () => {
  console.log('Save/Load + avatar picker tests\n');
  for (const t of [
    testNoSaveSkipsLoadScreen, testWelcomeBackScreen, testStartFreshClearsSave, testStartFreshDeclined,
    testManualSaveButton, testAutosaveNeedsNoButton, testFiveRacersNullLocked, testNullUnlocksAfterAllTenLevels, testNullStaysLockedAfterFive, testNullGrandfathered,
    testRacerPersistsAcrossReload, testAvatarPicker360, testEngineUntouched,
  ]) {
    try { await t(); } catch (err) { failed++; console.log('  FAIL -', t.name, 'threw:', err.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
})();
