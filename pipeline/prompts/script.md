# Speaker-script prompt (version 1, 2026-11-27)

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
- The script text is the episode text verbatim — do not rewrite, reorder
  or summarize. Words become spoken words exactly.

## The cast (allowed speakers)

{{CAST}}

## The episode text

{{EPISODE_TEXT}}
