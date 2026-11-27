## ADDED Requirements

### Requirement: Catalog browsing

The catalog page of a language SHALL list every published story of that language and SHALL offer filters by story type, collection, recommended age and estimated listening length. An age filter SHALL match a story whose recommended age range overlaps the requested window. Only published language versions that are not market-restricted MUST appear.

#### Scenario: Age overlap

- **WHEN** the catalog is filtered for ages 6 to 9
- **THEN** a story recommended for ages 4 to 8 appears in the results

#### Scenario: Type and collection combined

- **WHEN** the catalog is filtered by the type tale and by a collection
- **THEN** only published tales that are members of that collection are listed

#### Scenario: Length filter

- **WHEN** the catalog is filtered by an estimated listening length
- **THEN** stories are matched by their total estimated listening minutes in that language, and stories without an estimate are excluded from a length-filtered listing

### Requirement: Story addresses

A tale SHALL be served at one address ending in its per-language slug. A book SHALL be served at an overview address ending in its slug that lists its episodes in order with their free or paid presentation, and each episode SHALL have its own address ending in the slug and the episode number.

#### Scenario: Book overview lists episodes

- **WHEN** a visitor opens the overview address of a published book
- **THEN** every published episode in that language is listed in order, each marked as free or paid

#### Scenario: Episode address

- **WHEN** a visitor opens the address of episode 2 of that book
- **THEN** the episode page is served with that episode's text and player

#### Scenario: Unknown episode number

- **WHEN** a visitor requests an episode number the book does not have
- **THEN** the system responds that the page does not exist

### Requirement: Home page

Each enabled language SHALL have a home page presenting its published stories, and SHALL highlight one published tale as tonight's story. The highlight SHALL be chosen per day from the published tales of that language. Draft and beta versions MUST NOT appear on the home page.

#### Scenario: Nightly highlight

- **WHEN** the home page of a language is rendered for a given date
- **THEN** the highlighted tonight's story is a published tale in that language, chosen from that language's published tales by the date

#### Scenario: Draft never on the home page

- **WHEN** a story language version is in draft or beta state
- **THEN** it never appears on that language's home page
