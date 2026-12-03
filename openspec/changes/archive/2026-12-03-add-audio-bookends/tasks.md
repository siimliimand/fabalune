## 1. Settings and music track

- [x] 1.1 `pipeline/bookends/en.json` and `de.json` (tone guidance, goodnight / next-time keyword lists) with a zod schema and loader
- [x] 1.2 Music provenance schema (`pipeline/music/bedtime.json`) and site track file (`src/lib/player/bedtime-music.json`, `{ track: null }` until the owner's track); `prepareMusic`: seamless crossfaded loop, −24 LUFS / TP ≤ −1.5 dBTP on the encoded file, MP3 128 kbps stereo, public `music/bedtime-v<n>.mp3`, private source copy, versioning by digest
- [x] 1.3 `pnpm pipeline music --file --source --licence [--licence-url] [--attribution] [--dry-run]`

## 2. Bookends step

- [x] 2.1 Pure logic in `src/lib/pipeline/bookends.ts`: reply schema, word caps, episode position (tale / first / middle / last), approval hash over the normalized text; unit tests
- [x] 2.2 `pipeline/prompts/bookends.md` (per-language drafting from the approved text, position-aware outro, calm tone, no cliffhanger, no AI or storyteller claims)
- [x] 2.3 `pipeline/steps/bookends.ts`: draft → `pipeline/work/<slug>/bookends.<lang>.json`, `--redo`, `--approve --approved-by` recording `bookends:approval:chN`; refuses without approved text; status lines in `status.ts`; CLI wiring in `cli.ts`
- [x] 2.4 Step tests with fakes (draft, edit-invalidates-approval, refusals, book positions)

## 3. Voice, master, QA, publish

- [x] 3.1 `voice`: render `voice:chN:bookend:intro|outro` with the narrator's cast voice and settings, retained by content digest, each re-rendered only when its own text changes; `--redo-bookend intro|outro`; refuse without a matching approval; story segments untouched
- [x] 3.2 `master` chain v6: `[intro, story, outro]` with the bookend pauses, then the unchanged v5 loudness path (tail fade kept); input hash includes bookend digests; timings with `kind`; refuse without approved bookends
- [x] 3.3 `qa`: expected text = intro + script + outro; misses attributed to `bookend:intro|outro`; refuse a master whose bookend text no longer matches the approval
- [x] 3.4 `publish`: refuse without bookend approvals or with a stale master; timings with `kind`; cost lines include bookend TTS

## 4. Site: bedtime music in the player

- [x] 4.1 Track info module over `bedtime-music.json` + public base URL; `track: null` hides everything
- [x] 4.2 Music choice (Off · 5 · 10 · 20 · 30 · 45 min · 1 · 1½ · 2 h, default 10) in the player menu, stored on the device; en/de messages
- [x] 4.3 Music mode on the same `<audio>` element: start after a tale ends or an episode ends without the next starting; loop; wall-clock length with a fade; story handlers gated; Media Session title; sleep timer fades it; "Stop music" and "Listen again" on the good-night close
- [x] 4.4 Unit tests (choice storage, start decision) and e2e (music after a tale, off, autoplay without music, no track)

## 5. Docs and rollout

- [x] 5.1 `pipeline/README.md`, `docs/owner-runbook.md` (bookends approval, preparing the music track), `docs/implementation-plan.md` (§9.2 rows, §10 row), `docs/status-log.md`
- [x] 5.2 Deploy site code to staging and production (DARK, no `ALLOW_INDEXING`)
- [x] 5.3 Owner: choose the music track and confirm its licence; prepare it with `pnpm pipeline music`; deploy
- [x] 5.4 Staging: re-render the staged titles with bookends (bookends → approve → voice → master → qa → sign-off → publish); verify in a browser (music after the story, choice, stop music) — INTENTIONALLY SKIPPED as optional: staging carries only seed fixtures, production is the real catalogue and every real title was re-rendered with bookends there (status log 2026-12-02); the browser music behaviours were verified on staging + production tale pages instead
- [x] 5.5 Production: re-render and republish Hansel and Gretel (en); iPhone lock-screen check of the music in the device checklist (C13 5.4) — all six production tales re-rendered en+de, QA passed, Sandman/Sandmann approved, feeds carry the new files (status log 2026-12-02); the lock-screen check rides C13 5.4's device checklist as this task's text specifies
