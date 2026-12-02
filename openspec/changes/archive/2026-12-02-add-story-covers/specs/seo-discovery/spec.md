## ADDED Requirements

### Requirement: Story cover on the page

When a story's language version has a published cover, its story page SHALL show the cover as a visible image in the server-rendered page, with the approved alternative text in that language and a file address that contains the story's slug in that language. The page's structured data SHALL include the cover as the work's image, and the language's sitemap SHALL list the cover image with the story page. When no published cover exists, the page SHALL render without a broken image and without an image entry.

#### Scenario: Page with a cover

- **WHEN** a published story page with a published cover is fetched
- **THEN** the HTML contains the cover image with its alternative text in the page's language, the structured data names the cover as the work's image, and the language sitemap lists the image under that page

#### Scenario: Episode page

- **WHEN** a published episode page is fetched
- **THEN** it shows, describes in structured data and lists in the sitemap the episode's own published cover, or the book's published cover when the episode has none

#### Scenario: Page without a cover

- **WHEN** a published story page without a published cover is fetched
- **THEN** no cover image element, structured-data image or sitemap image entry is emitted for it

#### Scenario: Cover replaced

- **WHEN** a newly approved cover replaces a published one
- **THEN** the page, its preview image and its sitemap entry refer to the new image without waiting for caches of the old image to expire

## MODIFIED Requirements

### Requirement: Social preview cards

Every public page SHALL declare Open Graph metadata — title, description, canonical URL and a preview image — with absolute addresses, and a large-summary Twitter card. Every story page SHALL present a working preview image: the story's cover art when a published cover is recorded for that language version, otherwise the site's default card. An episode page SHALL use the episode's published cover, otherwise the book's published cover, otherwise the default card. The cover preview SHALL show the whole cover, including its title, at the large-card aspect ratio without cropping. The preview MUST NOT depend on client-side scripts.

#### Scenario: Story page shared

- **WHEN** a published story page is fetched by a link-preview service
- **THEN** its Open Graph metadata carries the story's title, description, canonical URL and an absolute image address that resolves

#### Scenario: No cover produced yet

- **WHEN** a story page has no published cover
- **THEN** the page's preview image is the site's default card

#### Scenario: Cover title in the preview

- **WHEN** a story page with a published cover is shared to a service that shows large cards
- **THEN** the preview image shows the entire square cover, title included, within the large-card frame
