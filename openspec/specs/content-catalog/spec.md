# content-catalog Specification

## Purpose

Defines what may be published on Fabaluna: classic stories derived from verified public-domain sources, their two types (tale and book), their legal provenance, and the states a story passes through before visitors can see it.

## Requirements

### Requirement: Public-domain sources only

Every story SHALL be derived from a work listed in the verified public-domain catalog, and the system SHALL record its source collection, source reference and public-domain notes before the story can be published.

#### Scenario: Story without a recorded source

- **WHEN** a story has no source reference recorded
- **THEN** the system refuses to publish it in any language

#### Scenario: Story with a recorded source

- **WHEN** a story records a catalog entry, a source reference and public-domain notes
- **THEN** the story is eligible for publication

### Requirement: Fresh retellings

Published story text SHALL be a new retelling written for Fabaluna. It MUST NOT reproduce the source text, a modern edition or a modern translation verbatim.

#### Scenario: Draft copies its source

- **WHEN** a retelling draft contains long passages identical to its recorded source text
- **THEN** the draft is flagged and cannot be approved until the passages are rewritten

### Requirement: Per-market restrictions

A story that carries a recorded market restriction SHALL NOT be published in the restricted languages before the restriction's end date.

#### Scenario: Restricted title in a restricted language

- **WHEN** a story is restricted for a language until a future date and publication in that language is requested
- **THEN** the system refuses and reports the restriction and its end date

#### Scenario: Restricted title elsewhere

- **WHEN** the same story is requested for a language the restriction does not cover
- **THEN** publication proceeds normally

### Requirement: Two story types

A story SHALL be either a tale or a book. A tale SHALL have exactly one chapter. A book SHALL have two or more chapters, each published as one episode.

#### Scenario: Tale with a second chapter

- **WHEN** a second chapter is added to a story of type tale
- **THEN** the system rejects the change

#### Scenario: Book episodes

- **WHEN** a book is published
- **THEN** each chapter is available as a separately addressable, numbered episode

### Requirement: Publication state per language

Each language version of a story SHALL be in exactly one state: draft, beta or published. Draft versions MUST NOT be reachable by visitors.

#### Scenario: Draft version requested

- **WHEN** a visitor requests the page of a language version in draft state
- **THEN** the system responds as if the page does not exist

#### Scenario: Published version requested

- **WHEN** a visitor requests the page of a published language version
- **THEN** the page is served

### Requirement: Age guidance

Every story SHALL carry a minimum and maximum recommended age, and the story page SHALL display it.

#### Scenario: Age range shown

- **WHEN** a visitor opens a story page
- **THEN** the recommended age range is visible on the page

### Requirement: Collections

The system SHALL support grouping published stories into collections, such as an author's works or a book series. Every collection SHALL have a slug that is unique within its language and a display name per language, and a story's membership SHALL be recorded so catalog pages and collection hubs can list the stories of a collection in each language.

#### Scenario: Collection story list

- **WHEN** the stories of a collection are requested in a language
- **THEN** only stories with a published version in that language are listed, under the collection's display name in that language

#### Scenario: Story leaves a collection

- **WHEN** a story's membership in a collection is removed
- **THEN** the story no longer appears in that collection's story list

#### Scenario: Collection resolved by slug

- **WHEN** a collection's per-language slug is requested in that language
- **THEN** exactly one collection is resolved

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

### Requirement: Displayed story length

Wherever a story's or episode's length is shown to visitors (cards, tonight's story, story and book pages, episode lists), the length SHALL come from the finished narration when one exists for that language version, and from the text estimate only when none exists.

#### Scenario: Narration exists

- **WHEN** a tale's text estimate is 7 minutes and its finished narration lasts 5 minutes 28 seconds
- **THEN** every place showing its length shows about 5 minutes

#### Scenario: No narration yet

- **WHEN** a story has no finished narration in a language
- **THEN** its displayed length is the text estimate

### Requirement: Covers in story listings

Every story listing (the catalog, collection pages, a story page's related stories and the home page's other stories) SHALL show each story's published cover in that language next to its title and details. The home page's tonight's story SHALL show its published cover as well. A story without a published cover SHALL show a neutral placeholder of the same size, so a listing keeps an even layout and never shows a broken image. A listing's cover images MUST NOT delay the page's text: images outside the first screen load only as the visitor scrolls toward them.

#### Scenario: Catalog with covers

- **WHEN** the catalog of a language lists a story with a published cover
- **THEN** its entry shows that cover with the cover's alternative text

#### Scenario: Story without a cover in a listing

- **WHEN** a listing includes a story without a published cover
- **THEN** its entry shows the placeholder in the cover's place, and no image request is made for it

#### Scenario: Tonight's story with a cover

- **WHEN** the home page highlights a tonight's story that has a published cover
- **THEN** the cover is shown with the highlight, alongside its details and player

### Requirement: Length and age hubs

Each enabled language SHALL offer hub pages that list its published stories by listening-length band and by age range, each at a stable address in that language with a human-written introduction in that language. A hub with fewer than three published stories MUST NOT be indexable and MUST NOT be listed in the sitemap.

#### Scenario: Short-stories hub

- **WHEN** a visitor opens the shortest length-band hub of a language
- **THEN** every published story of that language whose listening length falls in the band is listed, with its length

#### Scenario: Thin hub

- **WHEN** a hub has fewer than three published stories in its language
- **THEN** the page carries a noindex directive and is absent from that language's sitemap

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
