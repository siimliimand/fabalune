# Staged PD source texts — Year 1 (W002–W052)

One `<slug>.txt` per planned title, fetched 2026-12-05: the **verbatim public-domain source
text** (safe-list translations only — `docs/public-domain-stories-catalog.md` §7) plus
`provenance.json`, the durable provenance record (collection, ref, author, translator, ebook
id, URL, verification notes).

**61 of 61 Year-1 titles sourced** (the two Russian tales from the Russian original, 2026-12-05).

## Using a staged source

The pipeline `source` step accepts the staged file offline while the provenance flags still
record the canonical URL:

```
pnpm pipeline source <slug> \
  --file pipeline/sources/<slug>.txt \
  --url "https://www.gutenberg.org/cache/epub/<id>/pg<id>.txt" \
  --collection "<collection>" --ref "<ref>" --author "<author>" \
  --kind tale|book --chapters <n> --free-chapters <n> --ages <min-max> [--origin-lang de]
```

Per-slug values for `--collection/--ref/--author/--url` (plus editorial notes and caveats)
live in `provenance.json`. Slugs here are the pipeline slugs (kebab-case, matching
`pipeline/covers/*.json` where a draft cover already exists).

## Conventions and caveats

- **Fidelity:** texts are verbatim except that PG boilerplate/illustration captions were
  stripped and hard-wrapped lines rejoined into paragraphs. Two OCR-extracted items were
  repaired: `the-gingerbread-man` (1875 syllable hyphens removed; verified word by word
  against the scan 2026-12-05 — clean) and `goldilocks-and-the-three-bears` (black-letter
  lines repaired from identical clean lines in the same scan). The similarity gate only needs the translation's wording.
- **Grimm:** PG #2591 is the Taylor/Edwardes retelling — the true Margaret Hunt 1884
  translation is **PG #5314** (used here). Files open with the book's own heading
  (KHM number + Hunt title); Hunt titles can differ from modern ones
  (`tom-thumb` = "Thumbling", `the-twelve-dancing-princesses` = "The Shoes That Were
  Danced to Pieces", `the-star-money` = "The Star-Money").
- **Andersen:** Paull (d. 1909) via the credited Warne 1888 Wikisource transcription and
  Paull 1872, plus Howitt 1846 (`ole-shut-eye`) — all on the safe list. Paull's titles:
  Thumbelina = "Little Tiny", Tin Soldier = "The Brave Tin Soldier".
- **Perrault:** Samber 1729 (PG #29021, the same ebook the sleeping-beauty pilot used).
- **Beauty and the Beast:** anonymous c.1820 chapbook translation of Beaumont (PD) — not
  a named safe-list translation; swap to Lang's Blue Fairy Book version if the owner prefers.
- **Ali Baba:** not in Lang 1898 — taken from Lang's **Blue Fairy Book (1889)**; the
  calendar's source-basis cell was corrected.
- **Heidi:** German original, PG #7511 + #7512 joined (both parts).
- **Pinocchio:** the M. A. Murray 1892 translation (Wikisource, cross-checked against the
  1892 scan). PG #500 is Della Chiesa 1925 — translator died 1972, **forbidden**.
- **Winnie-the-Pooh:** fetched (PG #67098) but **kept out of git until 2027-01-01** (EU PD only from that date) — re-fetch it then on another machine — run the
  pipeline `source` step and any de localization after that date; no Shepard art (EU
  until 2047); localize from English (German translations protected).
- **Russian tales:** retold from **Afanasyev's Russian original** (PD worldwide; owner
  decision 2026-12-05, the same rule as Heidi's German original). The Guterman 1944
  translation is copyrighted and was never used; A. N. Tolstoy's 1940 adaptations are off
  limits too. `the-frog-princess` = Afanasyev 267–269 (base the retell on no. 269, the
  Koschei version); `the-giant-turnip` = Afanasyev 89 (an archaic variant) plus the familiar
  dog–cat–mouse chain attributed to Ushinsky as a motif-only companion text.

## Flagged — no source

None (the two Russian tales were resolved 2026-12-05 — see above).

## Cross-language sources (Heidi, the Russian tales)

The similarity gate compares the retelling with the staged source. When the source is in
German or Russian and the retelling is in English, the gate cannot catch wording borrowed
from a copyrighted English translation (Guterman 1944 for Afanasyev; modern Heidi
editions). The owner's edit is the check there: the retell prompt gets only the staged
original, never an English translation.
