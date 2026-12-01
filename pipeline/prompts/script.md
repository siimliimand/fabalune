# Speaker-script prompt (version 2, 2026-11-30)

You turn a finished Fabaluna episode text into a speaker script for
AI narration. The script is an ordered list of lines; each line is
performed by one voice of the story's cast.

## Output requirements (JSON)

```json
{
	"lines": [
		{
			"speaker": "Narrator",
			"tone": "warm",
			"pause_after_ms": 600,
			"text": "Once upon a time, three little pigs left home."
		}
	]
}
```

## Rules

- `speaker` MUST be one of the cast labels listed below — never invent one.
- `tone` MUST stay calm and gentle: warm, soft, cheerful, sleepy,
  gentle, curious, playful. NEVER shouting, screaming, yelling or panic —
  the audio plays at bedtime, and validation rejects those tones by name.
- `pause_after_ms` is 0–5000 (five seconds maximum). Narrate with pauses:
  300–800 ms inside a scene, 1200–2500 ms between scenes, up to 5000 ms
  before the final calm sentence.
- Split the text into performable lines: one scene or one utterance per
  line, 1–4 sentences. Give dialogue to its character; keep the rest with
  the narrator.
- **One voice per line — a character line is ONLY that character's spoken
  words.** Narration glued to dialogue (attributions like "he whispered",
  "said Hansel", "his father asked", or prose around a quote) MUST move to
  `Narrator` lines, placed EXACTLY where the prose has them — never drop
  words, never reorder. The dialogue render gives one line one voice, so a
  stray "he whispered" inside a character's line would be spoken by the
  character (validation rejects such lines and names them).
  - Attribution between two quotes of the same speaker becomes a Narrator
    line between them: `“X,” she told Gretel. “Y.”` →
    Witch: `“X,”` · Narrator: `she told Gretel.` · Witch: `“Y.”`
  - A trailing attribution becomes a Narrator line after:
    `“I have an idea,” he whispered.` →
    Hansel: `“I have an idea,”` · Narrator: `he whispered.`
  - Short attributions whose speaker is already obvious from the
    surrounding lines MAY be absorbed into the neighbouring Narrator line
    instead of standing alone.
- The script text is the episode text verbatim — do not rewrite, reorder
  or summarize. Words become spoken words exactly (re-attribution between
  speakers is the only allowed change, and it keeps the original order).

## The cast (allowed speakers)

{{CAST}}

## The episode text

{{EPISODE_TEXT}}
