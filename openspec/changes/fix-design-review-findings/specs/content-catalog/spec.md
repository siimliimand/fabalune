## MODIFIED Requirements

### Requirement: Home page

Each enabled language SHALL have a home page presenting its published stories, and SHALL highlight one published tale as tonight's story. Above tonight's story, the home page SHALL state in one line, in that language, what the site is: classic stories retold for children and narrated by AI voices. The highlight SHALL be chosen per day from the published tales of that language. When tonight's story has a finished narration, the home page SHALL let the listener start it in place, without first navigating to the story page. Draft and beta versions MUST NOT appear on the home page.

#### Scenario: Nightly highlight

- **WHEN** the home page of a language is rendered for a given date
- **THEN** the highlighted tonight's story is a published tale in that language, chosen from that language's published tales by the date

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

### Requirement: Catalog browsing

The catalog page of a language SHALL list every published story of that language and SHALL offer filters by story type, collection, recommended age and estimated listening length once the language has at least 20 published stories; below that, the filters SHALL NOT be shown and the full list is the catalog. An age filter SHALL match a story whose recommended age range overlaps the requested window. Only published language versions that are not market-restricted MUST appear. The type filter and the catalog's descriptive text SHALL mention only story types that have at least one published story in that language. When a combination of filters matches no story, the catalog SHALL say so and SHALL offer a single action that clears every filter.

#### Scenario: Small catalog

- **WHEN** a language has fewer than 20 published stories
- **THEN** its catalog lists them all and shows no filter controls

#### Scenario: Age overlap

- **WHEN** the catalog is filtered for ages 6 to 9
- **THEN** a story recommended for ages 4 to 8 appears in the results

#### Scenario: Type and collection combined

- **WHEN** the catalog is filtered by the type tale and by a collection
- **THEN** only published tales that are members of that collection are listed

#### Scenario: Length filter

- **WHEN** the catalog is filtered by an estimated listening length
- **THEN** stories are matched by their total estimated listening minutes in that language, and stories without an estimate are excluded from a length-filtered listing

#### Scenario: Only existing types offered

- **WHEN** a language has published tales but no published books
- **THEN** neither the type filter nor the catalog's descriptive text mentions books

#### Scenario: No results

- **WHEN** the chosen filters match no published story
- **THEN** the catalog states that nothing matches and offers one action that clears all filters and shows the full list again
