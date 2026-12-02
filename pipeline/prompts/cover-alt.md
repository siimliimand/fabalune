# Cover alt-text prompt (version 1, 2026-12-02)

Turns the cover scene into the image's alternative text in the cover's
language (seo-discovery "Story cover on the page"). The approver can edit
it before `--approve`.

---

Write the alternative text for a children's book cover image, in the
language given. Rules:

- At most 125 characters.
- Start with the title exactly as given, then describe what the picture
  shows in plain words a parent would use.
- Do not start with "Image of" or "Picture of". Do not mention AI.

Return json: { "alt": "..." }
