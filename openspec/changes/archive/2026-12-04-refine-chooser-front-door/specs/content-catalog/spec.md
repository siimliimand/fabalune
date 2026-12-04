## ADDED Requirements

### Requirement: How a story is made

The site SHALL present a "how a story is made" section in plain words, in the language of the page it appears on. It SHALL describe four steps in order: the story starts from a named public-domain original; it is retold for children, keeping the plot and the moments the tale is known for while softening fear and violence and updating dated values; each language version is reviewed by a native speaker; and it is narrated by a cast of AI voices. The section SHALL give one concrete example that contrasts an element of the original with the site's retelling. The example SHALL match what the "about this tale" block of a tale published in that language says was changed. The section SHALL link to the editorial policy in the same language. It MUST NOT claim anything the editorial policy does not state.

#### Scenario: Four steps in the page's language

- **WHEN** a visitor reads the section on a German page
- **THEN** the four steps, the example and the link text are in German, and the link leads to the German editorial policy

#### Scenario: The example is backed by a published tale

- **WHEN** the section contrasts the original with the retelling of a tale
- **THEN** that tale is published in the page's language and its "about this tale" block states the same change

#### Scenario: AI narration named

- **WHEN** a visitor reads the narration step
- **THEN** it states that the voices are AI voices

## MODIFIED Requirements

### Requirement: Home page

Each enabled language SHALL have a home page presenting its published stories, and SHALL highlight one published tale as tonight's story. The home page's main heading SHALL describe the site's offering in that language and SHALL NOT change from day to day; tonight's story SHALL be presented under a secondary heading. Above tonight's story, the home page SHALL state in one line, in that language, what the site is: classic stories retold for children and narrated by AI voices. The highlight SHALL be chosen per day from the published tales of that language. When tonight's story has a finished narration, the home page SHALL let the listener start it in place, without first navigating to the story page. After the story highlights, the home page SHALL show the "how a story is made" section in that language. Draft and beta versions MUST NOT appear on the home page.

#### Scenario: Nightly highlight

- **WHEN** the home page of a language is rendered for a given date
- **THEN** the highlighted tonight's story is a published tale in that language, chosen from that language's published tales by the date

#### Scenario: Stable main heading

- **WHEN** the home page of a language is rendered on two different dates
- **THEN** its main heading is the same on both and describes the site's offering, and tonight's story appears under a secondary heading

#### Scenario: What the site is

- **WHEN** a visitor opens a language's home page directly, without passing through the language chooser
- **THEN** a one-line statement of what the site is, in that language, appears before tonight's story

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
