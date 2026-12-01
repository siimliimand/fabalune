## MODIFIED Requirements

### Requirement: Home page

Each enabled language SHALL have a home page presenting its published stories, and SHALL highlight one published tale as tonight's story. The highlight SHALL be chosen per day from the published tales of that language. When tonight's story has a finished narration, the home page SHALL let the listener start it in place, without first navigating to the story page. Draft and beta versions MUST NOT appear on the home page.

#### Scenario: Nightly highlight

- **WHEN** the home page of a language is rendered for a given date
- **THEN** the highlighted tonight's story is a published tale in that language, chosen from that language's published tales by the date

#### Scenario: Tonight's story played in place

- **WHEN** a listener presses play on tonight's story on the home page
- **THEN** the narration starts on the home page itself and no navigation occurs

#### Scenario: Tonight's story without narration

- **WHEN** tonight's story has no finished narration
- **THEN** the home page links to the story page instead of offering playback

#### Scenario: Draft never on the home page

- **WHEN** a story language version is in draft or beta state
- **THEN** it never appears on that language's home page

## ADDED Requirements

### Requirement: Displayed story length

Wherever a story's or episode's length is shown to visitors (cards, tonight's story, story and book pages, episode lists), the length SHALL come from the finished narration when one exists for that language version, and from the text estimate only when none exists.

#### Scenario: Narration exists

- **WHEN** a tale's text estimate is 7 minutes and its finished narration lasts 5 minutes 28 seconds
- **THEN** every place showing its length shows about 5 minutes

#### Scenario: No narration yet

- **WHEN** a story has no finished narration in a language
- **THEN** its displayed length is the text estimate
