# editorial-format Specification

## Purpose

Defines the editorial rules (the "story bible") that every published text follows, so that each episode fits the bedtime slot, stays recognizable as the classic it retells, and tells parents honestly how it was made.

## Requirements

### Requirement: Tale length

A tale SHALL be between 900 and 1,400 words. A text outside this range SHALL be flagged and SHALL require the owner's explicit approval before publication.

#### Scenario: Tale within range

- **WHEN** a tale of 1,100 words is submitted for approval
- **THEN** no length flag is raised

#### Scenario: Tale too long

- **WHEN** a tale of 1,900 words is submitted for approval
- **THEN** it is flagged as out of range and cannot be published without an explicit override by the owner

### Requirement: Book episode length

A book episode SHALL be between 1,200 and 1,600 words. Books whose original chapters do not fit SHALL be re-divided into episodes of this size.

#### Scenario: Long original chapter

- **WHEN** an original chapter retells to 3,000 words
- **THEN** it is divided into two or more episodes that each fall within the range

### Requirement: Episode shape

Every book episode after the first SHALL open with a one-sentence recap of the story so far. Every episode and tale SHALL end on a calm beat and MUST NOT end on a cliffhanger.

#### Scenario: Second episode without a recap

- **WHEN** episode 2 of a book is submitted without a recap sentence
- **THEN** it is flagged and cannot be approved

#### Scenario: Ending check

- **WHEN** an episode is approved
- **THEN** the approver has confirmed that the ending is calm

### Requirement: About this tale block

Every story page SHALL include an "about this tale" block of 80 to 150 words, written or edited by a named human, covering the tale's origin and author, what was changed in the retelling, and age guidance.

#### Scenario: Missing block

- **WHEN** a language version has no "about this tale" block
- **THEN** it cannot be published

#### Scenario: Block not edited by a human

- **WHEN** the block has no editor recorded
- **THEN** it cannot be published

### Requirement: Recognizable modernization

A retelling SHALL keep the plot structure and the iconic moments of the classic. It SHALL soften violence and fear and update dated values, and the changes SHALL be summarized in the "about this tale" block.

#### Scenario: Softened content is disclosed

- **WHEN** a retelling removes or softens an element of the original
- **THEN** the "about this tale" block states what was changed

### Requirement: Disclosure label

Every story page SHALL display a statement that the text is a public-domain classic retold with AI and edited by a named editor, and that the narration uses AI voices. When the page shows a cover, the statement SHALL also say that the illustration is AI-generated and was reviewed by a person.

#### Scenario: Label on a story page

- **WHEN** a visitor opens any story or episode page
- **THEN** the disclosure statement, including the editor's name, is visible without interaction

#### Scenario: Label on a page with a cover

- **WHEN** a visitor opens a story page that shows a cover
- **THEN** the disclosure statement also says the illustration is AI-generated and reviewed by a person

### Requirement: Consistent narration statement

The statement that narration uses AI voices SHALL use one wording per language wherever it appears on the site: under the player, in the disclosure, in the footer, on the home page and on the language chooser.

#### Scenario: German pages

- **WHEN** the German home page, a German story page and the language chooser are compared
- **THEN** each states the AI narration with the same German wording

### Requirement: Reviewer named near the title

When a story language version has a recorded native reviewer, its story page SHALL name that reviewer near the title, before the story text, in addition to the disclosure statement.

#### Scenario: Reviewed German tale

- **WHEN** a German tale reviewed by a named reviewer is opened
- **THEN** the reviewer's name appears near the title before the story text
