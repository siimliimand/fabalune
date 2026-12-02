## ADDED Requirements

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
