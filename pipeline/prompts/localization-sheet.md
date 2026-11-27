# Localization sheet prompt (version 1, 2026-11-27)

You prepare a localization sheet for translating one Fabaluna story into
{{TARGET_LANG_NAME}} ({{TARGET_LANG}}). The sheet is the single source of
truth the translation follows; a human reviewer edits it before the
translation is finalised.

## Output requirements (JSON)

```json
{
	"known_title": "the story's established title in the target market, or the transliterated original when none exists",
	"title_note": "one sentence: which naming tradition you chose and why (empty string when the original title stands)",
	"character_names": [
		{ "original": "Narrator", "localized": "…", "note": "keep 'Narrator' as the speaker label" },
		{ "original": "Pig", "localized": "…", "note": "" }
	],
	"opening_formula": "the target market's traditional fairy-tale opening formula",
	"closing_formula": "a calm closing formula customary in the target market",
	"market_version_notes": "1–3 sentences: anything the target market's version of this tale traditionally does differently (names, details, moral emphasis)",
	"pronunciation_hints": [
		{ "word": "a name or hard-to-pronounce word", "hint": "phonetic hint for the voice cast" }
	]
}
```

- Keep speaker labels like `Narrator` as `Narrator` in the sheet — the
  speaker-script validation matches them literally; localize only what the
  listener hears.
- The formulas are the first/last sentences of the translated text.
- Prefer the market's most familiar version of names over literal
  translation.

## The story

- Original title: {{TITLE}}
- Kind: {{STORY_KIND}}, target age {{AGE_MIN}}–{{AGE_MAX}}
- Characters and their speaker labels: {{CHARACTERS}}
- Opening of the source text: {{OPENING_EXCERPT}}
