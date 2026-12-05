## MODIFIED Requirements

### Requirement: Home page

Each enabled language SHALL have a home page presenting its published stories, and SHALL highlight one published tale as tonight's story. The home page's main heading SHALL describe the site's offering in that language and SHALL NOT change from day to day; tonight's story SHALL be presented under a secondary heading. Above tonight's story, the home page SHALL state in one line, in that language, what the site is: classic stories retold for children and narrated by AI voices. When the language has a live voice sample, the home page SHALL offer it between the main heading and tonight's story: a single line with a play control, the sample's length, the tale it comes from, and the site's statement that the narration uses AI voices. Pressing play SHALL play the sample on the home page itself, and nothing of the sample SHALL be loaded before the press. The voice sample SHALL NOT play at the same time as tonight's story. When the language has no live voice sample, the home page SHALL show no sample control. The highlight SHALL be chosen per day from the published tales of that language. When tonight's story has a finished narration, the home page SHALL let the listener start it in place, without first navigating to the story page. After the story highlights, the home page SHALL show the "how a story is made" section in that language. Draft and beta versions MUST NOT appear on the home page.

#### Scenario: Nightly highlight

- **WHEN** the home page of a language is rendered for a given date
- **THEN** the highlighted tonight's story is a published tale in that language, chosen from that language's published tales by the date

#### Scenario: Stable main heading

- **WHEN** the home page of a language is rendered on two different dates
- **THEN** its main heading is the same on both and describes the site's offering, and tonight's story appears under a secondary heading

#### Scenario: What the site is

- **WHEN** a visitor opens a language's home page directly, without passing through the language chooser
- **THEN** a one-line statement of what the site is, in that language, appears before tonight's story

#### Scenario: Voice sample offered before tonight's story

- **WHEN** a visitor opens the home page of a language that has a live voice sample
- **THEN** a single-line sample control showing its length, its source tale and the AI-narration statement appears after the main heading and before tonight's story

#### Scenario: Voice sample played in place

- **WHEN** a visitor presses play on the voice sample
- **THEN** the sample plays on the home page, no navigation occurs, and no sample audio was requested before the press

#### Scenario: One sound at a time

- **WHEN** a visitor starts tonight's story while the voice sample is playing, or the other way round
- **THEN** the one that was playing pauses

#### Scenario: No live sample

- **WHEN** a language has no live voice sample
- **THEN** its home page shows no sample control and is otherwise unchanged

#### Scenario: How a story is made on the home page

- **WHEN** a visitor opens a language's home page
- **THEN** the "how a story is made" section appears in that language after the story highlights, and tonight's story stays the first story on the page

#### Scenario: Tonight's story played in place

- **WHEN** a listener presses play on tonight's story on the home page
- **THEN** the narration starts on the home page itself and no navigation occurs

#### Scenario: Tonight's story without narration

- **WHEN** tonight's story has no finished narration
- **THEN** the home page links to the story page instead of offering playback

#### Scenario: Draft never on the home page

- **WHEN** a story language version is in draft or beta state
- **THEN** it never appears on that language's home page
