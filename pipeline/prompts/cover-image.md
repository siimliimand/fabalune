# Cover image prompt (version 1, 2026-12-02)

The image-model prompt of the `cover` step (add-story-covers). Everything
below the `---` line is sent verbatim after placeholder substitution:

- `{TEXT_LINES}`: the exact text block. For a story, the title. For a book
  episode, the book title plus the episode title. Built by the step, never
  typed by hand.
- `{STYLE}`: the series style's `prompt` and `typography`
  (pipeline/styles/<id>.json).
- `{TRADEMARK_CHECKS}`: the generic rules plus the story's checklist
  (pipeline/covers/<slug>.json).
- `{STORY}`: the English visual brief (for an episode: the book's characters,
  setting and mood plus that episode's scene).

---

Create the front cover of a children's picture book.

TEXT ON THE COVER: render exactly this and nothing else
{TEXT_LINES}

- Spell every line exactly as written, letter for letter, keeping every
  accent, umlaut and capital letter. Do not translate, shorten or add words.
- The author line "fabaluna.com" is small, plain and legible, centred along
  the bottom edge.
  There must be no other text anywhere in the image: no letters, numbers,
  signs, logos, signatures or watermarks.

FORMAT

- Square, 1:1. Keep all text and the main characters inside the central 80%
  of the image so nothing is lost when it is cropped.
- One clear focal scene that still reads well at 200 × 200 px.

ART STYLE (series style: follow it exactly so the cover matches the others)
{STYLE}

ORIGINALITY AND TRADEMARK RULES (mandatory)
{TRADEMARK_CHECKS}

FOR CHILDREN AGED 3–8

- Warm, inviting and safe. No blood, no weapons in use, no frightening faces,
  and never the most frightening moment of the story. A villain may look
  mysterious but not horrifying.
- Expressive, kind faces; natural proportions; no uncanny details
  (check hands, eyes and the number of fingers).

THE STORY (use it to choose the picture; do not write any of it on the cover)
{STORY}
