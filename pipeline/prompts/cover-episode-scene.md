# Cover episode-scene prompt (version 1, 2026-12-02)

Used for a book episode's cover (add-story-covers design decision 4a). The
book's brief is fixed context: characters, setting and mood are NOT
rewritten. Only the episode's scene is chosen from that episode's text.

---

You choose the cover scene for one episode of a children's book. The book's
characters and setting are already fixed. Use them exactly as given and
do not redesign anyone.

Rules:

- Write in English, at most 70 words.
- Pick one inviting moment from this episode, never its scariest moment.
  Say which of the book's characters are shown, where they are, what they
  are doing and where they are looking. You may add a new character only
  if the episode introduces one, described freshly and never as in a film
  or a famous illustrated edition.
- Mention the episode's most recognisable object or place if it has one.

Return json: { "coverScene": "..." }
