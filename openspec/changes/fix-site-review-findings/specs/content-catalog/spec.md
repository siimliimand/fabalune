## MODIFIED Requirements

### Requirement: Home page

Each enabled language SHALL have a home page presenting its published stories, and SHALL highlight one published tale as tonight's story. The home page's main heading SHALL describe the site's offering in that language and SHALL NOT change from day to day; tonight's story SHALL be presented under a secondary heading. Above tonight's story, the home page SHALL state in one line, in that language, what the site is: classic stories retold for children and narrated by AI voices. The highlight SHALL be chosen per day from the published tales of that language. When tonight's story has a finished narration, the home page SHALL let the listener start it in place, without first navigating to the story page. Draft and beta versions MUST NOT appear on the home page.

#### Scenario: Nightly highlight

- **WHEN** the home page of a language is rendered for a given date
- **THEN** the highlighted tonight's story is a published tale in that language, chosen from that language's published tales by the date

#### Scenario: Stable main heading

- **WHEN** the home page of a language is rendered on two different dates
- **THEN** its main heading is the same on both and describes the site's offering, and tonight's story appears under a secondary heading

#### Scenario: What the site is

- **WHEN** a visitor opens a language's home page directly, without passing through the language chooser
- **THEN** a one-line statement of what the site is, in that language, appears before tonight's story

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

### Requirement: Length and age hubs

Each enabled language SHALL offer hub pages that list its published stories by listening-length band and by age range, each at a stable address in that language with a human-written introduction in that language. A hub with fewer than three published stories MUST NOT be indexable and MUST NOT be listed in the sitemap.

#### Scenario: Short-stories hub

- **WHEN** a visitor opens the shortest length-band hub of a language
- **THEN** every published story of that language whose listening length falls in the band is listed, with its length

#### Scenario: Thin hub

- **WHEN** a hub has fewer than three published stories in its language
- **THEN** the page carries a noindex directive and is absent from that language's sitemap
