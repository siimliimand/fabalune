# seo-discovery Specification

## Purpose

Defines how stories are found: by search engines, by AI assistants and in podcast applications. Pages must be fast, complete without scripts, stable in address, and honest about what they contain.

## Requirements

### Requirement: Complete server-rendered pages

Every public story page SHALL deliver its full text, title, description and "about this tale" block in the initial HTML response. Public content MUST NOT depend on client-side scripts to appear.

#### Scenario: Page fetched without scripts

- **WHEN** a story page is fetched by a client that does not run scripts
- **THEN** the response contains the full story text and the "about this tale" block

### Requirement: Stable canonical addresses

Every public page SHALL have exactly one canonical address under its language, and SHALL declare it. Addresses of published pages MUST NOT change without a permanent redirect.

#### Scenario: Canonical declaration

- **WHEN** a story page is served
- **THEN** it declares its own canonical address

#### Scenario: Alternate address

- **WHEN** the same story is reachable with tracking parameters
- **THEN** the declared canonical address is the plain address without them

### Requirement: Structured data

Story pages SHALL include structured data describing the work as an audiobook or creative work, with its language, duration, author of the original and narration, together with breadcrumb and organization data. The work's structured data SHALL also state its publisher (the site's organization), its publication and last modification dates in that language, its typical age range, the original work it is based on, and the human editor and native reviewer as people. Narration by AI voices SHALL be stated in the node's description and MUST NOT be attributed to a named human narrator. The organization data SHALL include a logo and a link to the editorial policy.

#### Scenario: Tale page

- **WHEN** a published tale page with audio is served
- **THEN** its structured data states the language, the audio duration and that it is read by AI voices

#### Scenario: Attribution and audience

- **WHEN** a published story page is served
- **THEN** its structured data names the publisher, the publication date, the typical age range, the original work it is based on, and the editor and reviewer as people

#### Scenario: Valid structured data

- **WHEN** a story page's structured data is checked with a structured-data validator
- **THEN** it parses without errors

### Requirement: Sitemaps

The system SHALL publish a sitemap per language listing every published, indexable page with its last modification date, and SHALL update it when content is published or changed.

#### Scenario: New story published

- **WHEN** a story is published in a language
- **THEN** it appears in that language's sitemap with its modification date

#### Scenario: Non-indexable pages

- **WHEN** a sitemap is generated
- **THEN** beta, draft, account and admin pages are not listed

### Requirement: Crawler policy

The robots policy SHALL allow search-engine and AI-assistant crawlers on public pages and SHALL disallow account, admin and application-interface paths. Each AI-assistant crawler, including those that fetch pages to answer a user's question or to build an assistant's search index, SHALL be named explicitly with that disallow list. No crawler SHALL be disallowed from public pages; every named group carries the same disallow list as the default group.

#### Scenario: AI crawler on a story page

- **WHEN** an AI-assistant crawler consults the robots policy for a story page
- **THEN** the page is allowed

#### Scenario: Assistant fetching on a user's behalf

- **WHEN** an assistant's user-initiated fetcher or search-index crawler consults the robots policy
- **THEN** it finds a group naming it that allows public pages and disallows account, admin and application-interface paths

#### Scenario: Unnamed crawler

- **WHEN** a crawler without a named group consults the robots policy for a story page
- **THEN** the page is allowed and account, admin and application-interface paths are disallowed

#### Scenario: Crawler on the account area

- **WHEN** any crawler consults the robots policy for an account path
- **THEN** the path is disallowed

### Requirement: Podcast feed

The system SHALL publish, per language, a podcast feed of the free tales in that language. The feed description SHALL disclose that the narration uses AI voices, and each item SHALL link to its story page.

#### Scenario: Feed contents

- **WHEN** the English feed is fetched
- **THEN** it lists the published English tales with their audio files and links to their pages, and no paid episodes

#### Scenario: Disclosure

- **WHEN** the feed is read by a podcast directory
- **THEN** the show description states that the narration uses AI voices

### Requirement: Editorial identity

The site SHALL have an About page and an editorial policy page that name the editor and explain how tales are selected, retold, reviewed and narrated. The editorial policy SHALL state the retelling rules: a retelling keeps the plot and the moments the tale is known for, softens fear and violence, updates dated values, and the "about this tale" block of each story says what was changed.

#### Scenario: Reader looks for who made this

- **WHEN** a visitor follows the editorial policy link from a story page
- **THEN** the page names the editor and describes the retelling and review process

#### Scenario: Retelling rules stated

- **WHEN** a visitor follows the editorial policy link from the "how a story is made" section
- **THEN** the policy states what a retelling keeps, what it softens, and that each story's "about this tale" block says what was changed

### Requirement: Internal linking

Story pages SHALL link to their collection, to the next and previous episode where they exist, and to similar stories. Each collection SHALL have a hub page listing its stories. When a story shares no collection with other published stories in its language, its similar stories SHALL be chosen by shared origin or author, then age range, then length, so that every story page with at least one other published story in its language links to at least one other story.

#### Scenario: Episode navigation

- **WHEN** a visitor is on episode 3 of a book
- **THEN** links to episode 2, episode 4 and the book overview are present

#### Scenario: Collection hub

- **WHEN** a visitor opens a collection hub
- **THEN** every published story of that collection in the current language is listed

#### Scenario: Story without a collection

- **WHEN** a published story belongs to no collection and other stories are published in its language
- **THEN** its page links to at least one other published story in that language and never to itself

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

### Requirement: Sitemap discovery

When indexing is allowed, the robots policy SHALL reference every language's sitemap. When indexing is disallowed, the robots policy MUST NOT reference any sitemap.

#### Scenario: Launch build robots policy

- **WHEN** the robots policy is served by a build that allows indexing
- **THEN** it references each enabled language's sitemap

#### Scenario: Pre-launch build robots policy

- **WHEN** the robots policy is served by a build that disallows indexing
- **THEN** it references no sitemap

### Requirement: Feed addresses

Each enabled language SHALL expose its podcast feed at a stable address derived from that language prefix, and the feed SHALL be readable without authentication. A language that is not enabled SHALL have no feed address.

#### Scenario: Directory fetch

- **WHEN** a podcast directory fetches the English feed address
- **THEN** it receives the English feed without authentication

#### Scenario: Disabled language

- **WHEN** any client requests the feed address of a language that is not enabled
- **THEN** the response is 404

### Requirement: Front-door structured data

The root address and every language home page SHALL include structured data describing the site as a website and its operator as an organization, with absolute addresses.

#### Scenario: Root structured data

- **WHEN** the root address is rendered
- **THEN** it includes website and organization structured data that parses as valid structured data

#### Scenario: Language home structured data

- **WHEN** a language home page is rendered
- **THEN** it includes website structured data in that language and organization structured data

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

### Requirement: Single canonical host

Public pages SHALL be reachable for visitors and crawlers at exactly one host per environment. Requests to any other production host that serves the site SHALL be answered with a permanent redirect to the same path on the canonical host, except for addresses that third-party services call back and that cannot yet be moved.

#### Scenario: www host

- **WHEN** a visitor requests a page on the www host of the production domain
- **THEN** the response is a permanent redirect to the same path on the canonical host

#### Scenario: Provider callback on the alternate host

- **WHEN** the payment provider's webhook or the sign-in provider's callback is delivered to an exempted alternate host
- **THEN** it is processed without a redirect

### Requirement: Site guide for AI assistants

When indexing is allowed, the site SHALL publish a plain-text guide at `/llms.txt` that states what the site is, lists the enabled languages with their home, catalog, about and editorial-policy addresses and sitemaps, and states that narration uses AI voices and text is human-reviewed. When indexing is not allowed, the address SHALL answer with a noindex directive like every other page.

#### Scenario: Assistant reads the guide

- **WHEN** a client requests `/llms.txt` from a build that allows indexing
- **THEN** it receives plain text listing each enabled language's catalog and sitemap addresses

### Requirement: Story facts

Every story page SHALL show, as server-rendered plain text near its title, the story's listening length, age range, the origin or original author, and the name of its native reviewer when one is recorded. The story text SHALL be introduced by its own heading.

#### Scenario: Facts on a tale page

- **WHEN** a published tale page is fetched without running scripts
- **THEN** its markup contains the length, the age range and the origin or author as text, before the story text

### Requirement: Feed autodiscovery

Each language's home page and story pages SHALL announce that language's podcast feed address in their document head so that feed readers and crawlers can discover it.

#### Scenario: Home page announces the feed

- **WHEN** an English home page is fetched
- **THEN** its head declares the English feed as an alternate feed representation
