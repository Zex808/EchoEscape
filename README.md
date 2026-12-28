# EchoEscape

**Echo's Binary Race — Level 1.** A browser game that teaches kids (about 7–12) how binary works, then lets them run one line of real Python: `print(int("101", 2))`.

## Play it

Open `index.html` in a browser. That is the whole install. It is one file with no build step.

- **Move Echo:** tap a lane, or use the ← → keys (A / D also work).
- **Answer gates:** tap a choice, or press 1 / 2 / 3.
- **Pause:** the pause button, P or Esc.
- **Sound:** off until you press the speaker button.
- **Race speed:** four named speeds on the title screen and the pause screen: **Beginner** (0.55x), **Cruiser** (0.75x, the default), **Racer** (1x) and **Turbo** (1.3x). It is saved on this device and slows the whole simulation down (not just the drawing), so it stays smooth at any frame rate. A speed saved by the old slider snaps to the nearest of the four.

## Levels open one at a time

Level 1 is open from the start. Finishing a level opens the next one (the end screen shows a **Next level** button), and the title screen's **Continue** button starts the first open level you have not finished. A level you have finished stays open for good, so older saves lose nothing. See `4e-2. UNLOCKS`.

- **Skip tokens:** finishing Level 2 for the first time earns one, finishing Level 5 earns a second (two at most). On the level screen a token skips the level you are on (Level 3 or later) and opens the next one. It takes two taps, so a stray tap never spends one. A skipped level stays playable.
- **Practice picks:** the level screen shows two random picks from your open levels and the bonus games, with a Shuffle button. They never lock or unlock anything.

The Python panel on the end screen needs an internet connection the first time, to fetch the Python runtime (Pyodide, pinned to 0.29.5, standard library only). Everything else works offline, including onboarding, points and rewards.

## Level 2: "Meet 8" (hosted by Jolt)

On the title screen, press **Level 2: Meet 8 with Jolt**. One new idea: a 4th slot worth **8**, so the slots are 8 / 4 / 2 / 1.

- **Setup:** your name + one of 6 racers (Echo, Kali, Bit, Sprout, Alder - Zero Day unlocks once every level has a finished run). Saved on this device only (`ee_player_v1`), no account, no internet.
- **Loop:** gate ("In 1000, how much is the 1 worth?" -> 8) -> make 8 -> make 9 -> make 10 -> Kali's checkpoint (a story beat with the gift question, not a test) -> Python reveal `print(int("1010", 2))` = 10, which Echo runs on the end screen.
- **Pace:** no clock and no lives on screen. Bits auto-slow just before Echo, there is a **SLOW** button, and the drive pauses whenever a panel is up. Wrong catch = soft boing + "Almost! That slot is 0..." with no time, lives or score lost.
- **Timer:** run 1 is a practice run with no clock at all. From run 2 the run is timed, and the time is shown once, on the end screen.
- **Juice:** +100 pop, confetti, chime, Echo happy hop, coloured slots that turn green as they fill, Echo's mouth changes with your streak / misses, and a music loop (only with sound on) that speeds up as your streak grows.

### Adding Level 3 and beyond

Levels from 2 on are a **script of beats** (`gate`, `make`, `story`, `finish`) built with `makeBeatLevel()` (section `2b`). To add a level: copy the Level 2 block (`2c`), change `places`, `script`, `questions`, `stories`, `python` and the text, write its hooks object (or reuse Level 2's pattern), and register it in `LEVELS` with `built: true`. No engine edits.

The engine got a one-time set of **plug-in points** so this works: a level can supply its own slot values, hide the clock/lives, show the Slow button, and handle any event (`correct`, `wrong`, `gate`, `story`...) through `hooks`. A level without hooks, like Level 1, takes the original code path, so Level 1 plays exactly as before (`test/features.spec.cjs` is unchanged and still passes).

## Modes: Normal and Swirls

Picked at Level 1 onboarding, or on the racer screen from Level 2 up. Saved on the device. **Normal** is the classic race. **Swirls** (section `4d-2. SWIRLS MODE`) nudges race speed between 0.82x and 1.22x every few seconds, and drops the odd cupcake or swirl tornado. Get hit and the racer is dizzy, stuck in that lane for 1.3s. No points, lives or time are lost. Test: `node test/swirls.spec.cjs`.

## Racer picker and save/load

Level 2+ opens with "Who is racing today?": a name and a pick from 6 racers - **Echo**, **Kali**, **Bit**, **Sprout** and **Alder** start unlocked; **Zero Day** unlocks once `Player.allLevelsComplete()` is true, i.e. every one of Levels 1-10 has at least one finished run (the bonus games do not count) - never a points total, so nothing turns into a grind. The pick is purely cosmetic: it only changes which shape `World.drawRacer` draws (`drawKaliRacer` / `drawBitRacer` / `drawPixelRacer` / `drawNullRacer` in `7. UI: WORLD`), never a level's rules. Level 1 always races as Echo; it never calls `World.setCharacter`.

Everything is **one local save slot** (`ee_player_v1` + `ee_progress_v1`, no account, no internet, no in-app purchases). Autosave is not a separate system to opt into - every points grant, finished run, and name/racer change already calls `.save()` the instant it happens, so progress can't be lost between those points. On top of that:
- a **Save game** button on the title screen writes both keys again and shows a "Saved!" confirmation, for a kid who wants to press something on purpose
- a **welcome-back screen** appears once, right after `Progress.load()`/`Player.load()`, only when a save is already on the device (a name, a run, or points > 0) - **Continue** goes straight to the title with everything already loaded, **Start a new game** (behind a confirm) clears both keys and resets to a clean profile

A second save slot (so a device can hold two kids' profiles) is a natural next step, left for later on purpose - see `4g. SAVE/LOAD`.

## Onboarding, points and rewards

Pressing **Play** (or **Play again**) walks through four quick picks before the race starts: a **subject** (Binary Numbers, or Online Safety - which makes every gate a Kali safety question instead of just the 45s one), a **mode** (Normal or Swirls), a **course** (Explorer is easier, Trailblazer gives fewer free bits and spawns them faster), and a **mission** (the classic 60-second race, or a shorter 40-second Checkpoint Sprint with gates every 10s). Each pick is a small override of `Level1Rules.config` - see `Game.applyProfile` - so it is still the one built Level 1, just configured differently. Gate questions also get harder across a round: gate 1 asks a concept question, later gates ask you to read or build the actual bits.

Right answers at gates and finishing a race earn points. Points and unlocks are a **guest profile saved in this browser's `localStorage`** (`ee_progress_v1`) - there is no account server, so none of it syncs between devices or survives clearing site data. Doing that for real would need a backend: an authenticated API this code could call instead of `localStorage`, with the server (not the browser) deciding what a round actually earned. Until that exists:
  - every reward grant carries a one-time key (see `Game.sessionId` and `Progress.grant`) so a duplicated or replayed event can't pay out twice
  - loading progress rejects negative or non-numeric points
  - this stops accidental or naive tampering, not a determined user editing `localStorage` by hand in devtools - only a real server can fully close that, which is the point above

**Rewards** (see the `REWARDS` table and the "My rewards" button): cosmetic Echo glow colours (Mint, Jolt Blue and Violet are free for everyone from the start; Swirl is free at onboarding; Gold unlocks automatically at 150 points - none change Echo's locked design, and they are independent of the racer picker above), and three power-ups bought with points from the rewards screen: **Shield** (60 pts, absorbs your next wrong catch, one use), **Rush** (80 pts, +15% race speed for 20 real seconds, stacks on top of your speed slider), **Extra Time** (50 pts, +5 seconds the moment your next race starts, one use).

No payments, no real-world redemption, nothing bought with real money - every number above is just points earned in-game.

## Change it

`index.html` is split into labelled sections. The comment at the top of the file lists them.

| To change | Go to |
| --- | --- |
| Round length, points, penalties, questions, the Python lesson | `2. LEVEL 1 RULES` |
| Which levels exist | `3. LEVELS` (Levels 1-10 are built: Echo's Binary Race, Meet 8, Meet 16, Meet 32, Spell a letter, Spell a Word, Loops, Fork in the Road, Boxes for Stuff, Say Your Name.) |
| Levels 3-10 content (gates, makes, Kali, Python) | `2d. LEVELS 3-10` |

| Bonus: Team Build (2 players, 1 screen) rules and screen | `4h. BONUS: TEAM BUILD`, the `screen-team` markup, and the `.team-*` styles |
| Bonus: Secret Message (decode a word) words, rules and screen | `4i. BONUS: SECRET MESSAGE` (the safe word list is `SecretRules.words`), the `screen-secret` markup, and the `.sm-*` styles |
| Bonus: Mirror Maze (palindromes) and Sandbox (free play) | `4j. BONUS: MIRROR MAZE` and `4k. BONUS: SANDBOX`, the `screen-mirror` / `screen-sandbox` markup (they reuse the `.sm-*` light styles) |
| Bonus: Pass-the-Code (swap secret number codes) | `4l. BONUS: PASS-THE-CODE`, the `screen-pass` markup, the `#btn-pass` button inside `#bonus-menu` |
| Title-screen bonus section (the five bonus buttons) | the `#bonus-menu` `<details>` in the `screen-title` markup and the `.bonus-menu` styles |
| Level 2 content (questions, makes, Kali's story, Python) | `2c. LEVEL 2` |
| The beat-script template every later level uses | `2b. BEAT LEVEL TEMPLATE` |
| Sounds | `4. SOUND` |
| The rewards catalogue (cosmetics, power-ups, cost, effect, duration) | `4b. REWARDS CATALOGUE` |
| Guest points/progress storage and anti-duplicate grants | `4c. PROGRESS` |
| The subject/mode/course/mission onboarding flow | `4d. ONBOARDING` |
| Name, run counts, chosen racer | `4e. PLAYER` |
| The 6-racer picker screen, and Zero Day's unlock check | `4f. PLAYER SETUP` |
| The one save slot: autosave, the Save button, the welcome-back screen | `4g. SAVE / LOAD` (inside `Game`) |
| Controls | `5. INPUT` |
| How the world, track and racer are drawn (`drawEcho`, `drawKaliRacer`, `drawBitRacer`, `drawSproutRacer`, `drawAlderRacer`, `drawZeroDayRacer`) | `7. UI: WORLD` |
| Panels and HUD | `8. UI: SCREENS`, plus `STYLES` and `MARKUP` |
| Race speed and per-round session id | `Game` (search `setSpeed` / `applyProfile`) |

### Tests

`test/level2.spec.cjs` (run with `node test/level2.spec.cjs`) covers Level 2: script order, no-punishment catches, auto-slow, pause on panels, the story beat, the practice-run/timed-run rule, name/racer saving, and that Level 1 still looks like Level 1.

`test/levels345.spec.cjs` covers Levels 3-5 (Meet 16, Meet 32, Spell a letter): rules simulation, the Python check-it line, and 360px phone layout for each.

`test/level6.spec.cjs` covers Level 6 (Spell a Word): same seven slots as Level 5, no new slot — the new idea is chaining three letter-builds (B, I, T → "BIT") in one race. Checks rules simulation (gate, the three makes, a coach line per letter), the Python check-it line (`chr(66) + chr(73) + chr(84)`, no loop yet — that reveal is saved for Level 7), and 360px phone layout.

`test/level7.spec.cjs` covers Level 7 (Loops): same seven slots again, four letters this time (E, C, H, O → "ECHO"). The payoff for Level 6's repetition: the starter code uses a real `for code in [...]:` loop instead of four separate `chr()` calls. The check-it line requires an actual loop in the code (Level 6's one-chr()-per-letter trick does not satisfy it) and the correctly printed word, plus rules simulation, per-letter coach lines, and 360px phone layout.

`test/level8.spec.cjs` covers Level 8 (Fork in the Road): same seven slots, three numbers (40, 70, 25) and the first `if / else` - is the 64 slot lit? The check-it line requires a real `if number >= 64:` plus `else:` and one of the two expected printed lines, plus rules simulation, per-number coach lines, and 360px phone layout.

`test/level9.spec.cjs` covers Level 9 (Boxes for Stuff): same seven slots, three numbers (10, 5, 15 = 10 + 5) and the first variables. The check-it line requires two boxes holding 10 and 5, a third box that adds them, and 15 printed (typing `print(15)` does not count), plus rules simulation, per-number coach lines, and 360px phone layout.

`test/level10.spec.cjs` covers Level 10 (Say Your Name): Echo spells the player's own saved name (first 5 letters, A-Z only; empty or letterless names fall back to ECHO). `applyName()` rebuilds the script, Python, Kali story and end text from the name in the level's `prepare` hook, so the engine just sees an ordinary beat script. Tests cover messy names (digits, accents, markup, null), the loop + variable + if/else check-it line, per-letter coach lines, and 360px layout with a long name. The name never leaves the device.

`test/team.spec.cjs` covers the bonus Team Build: two players share one screen (Player 1 owns the 64/16/4/1 lights, Player 2 owns 32/8/2) and build 6, 11, 37, 74 and 127 together. Tests check that every round needs both players, the gentle wording (never "wrong"), the opt-in tip, shared participation points (10 per round, paid once per round per play-through), the same no-winner ending for both, keyboard use, no network requests, and 360px / 320px layouts. It is its own screen: the locked race engine and the game loop are untouched.

`test/secret.spec.cjs` covers the bonus Secret Message: the player copies a secret row of 1s and 0s onto their own 7 lights, and the number and letter appear. Words come only from a fixed safe list of 8 (no free typing). Tests check the binary of every letter used, kind wording on a miss ("N lights are different", never "wrong"), the opt-in tip, one 10-point award per word per play-through, no network requests, keyboard use, and 360px / 320px layouts. It is its own screen: the locked race engine and the game loop are untouched.

`test/mirror.spec.cjs` covers two bonus screens. Mirror Maze: three "spot the mirror" questions (exactly one right answer each) then four "build a mirror number" rounds (65, 73, 99, 85), kind wording on a miss, opt-in tips, one 10-point award per play-through. Sandbox: no goals and no points; flip the 7 lights and see the binary, number, character and Python. Both check no network requests, keyboard use, and 360px / 320px layouts. They are their own screens: the locked race engine and the game loop are untouched.

`test/pass.spec.cjs` covers Pass-the-Code: a safe word becomes a number code (ECHO = 69 67 72 79) with its real Python line; typed numbers decode only when they spell a word on the safe list (a made-up word of capital letters is never revealed); letters and symbols cannot be typed; 10 points once for making and once for cracking per play-through; no network requests; 360px / 320px layouts.

`test/saveload.spec.cjs` (Playwright, run with `node test/saveload.spec.cjs`) covers the save/load system and the racer picker: no welcome-back screen for a brand-new player, the welcome-back screen's summary/Continue/Start-a-new-game (confirm accepted and declined) for a returning one, the manual Save button, autosave with no button pressed, the 6 racers offered with Zero Day locked/unlocked by `allLevelsComplete()` (Levels 1-10, not points; saves made under the old Levels 1-5 rule keep Zero Day, and finishing Level 10 remembers it; it stays locked after 5 or 9 levels, and a saved Zero Day pick falls back to Echo while locked), a racer choice surviving a reload, 360px layout for both new screens, and that Level 1 always races as Echo regardless of the saved pick.

`test/features.spec.cjs` (Playwright, run with `node test/features.spec.cjs`) covers speed persistence, onboarding progression and config isolation, the gate-question difficulty ramp, reward deduplication/tamper-resistance, and power-up purchase/expiry. It needs no network.

Rules that are not up for change: no game over, every gate opens whatever the answer, Bolt Points only for finishing, no autoplay sound, nothing that feels like hustle. See `00_RUNDOWN_FINAL.txt`.

## Source material

- `MASTER_PROMPT_EchoEscape_Level1.md` — the full build spec.
- `00_RUNDOWN_FINAL.txt`, `01_GRAPHICS_OUTLINE_LOCKED.txt`, `02_FABLE_PROMPT_FINAL.txt`, `STYLE_GUIDE_Echo.txt` — the team's plan.
- `01_Echo_hero.png.webp`, `02_Background_track.png.webp`, `03_Kali_final.webp` — locked art. The Echo and Kali pictures inside the game are crops of these, embedded in `index.html`.
- Bit, Sprout, Alder and Zero Day's portraits (used on the racer picker) are crops of supplied reference images, embedded in `index.html` the same way as Echo and Kali's.

`test/levelselect.spec.cjs` covers the "Pick a level" screen (`#screen-levels`): one tile per built level, a tick on finished ones, tiles press the level's own title button so levels start exactly as before, 360px / 320px layouts. The bonus word list (`SecretRules.words`, shared by Secret Message and Pass-the-Code) is now 20 safe words.
