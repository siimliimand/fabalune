## MODIFIED Requirements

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

## ADDED Requirements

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
