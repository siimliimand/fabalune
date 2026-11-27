## ADDED Requirements

### Requirement: Social preview cards

Every public page SHALL declare Open Graph metadata — title, description, canonical URL and a preview image — with absolute addresses, and a large-summary Twitter card. Every story page SHALL present a working preview image: the story's cover art when the pipeline has produced one, otherwise the site's default card. The preview MUST NOT depend on client-side scripts.

#### Scenario: Story page shared

- **WHEN** a published story page is fetched by a link-preview service
- **THEN** its Open Graph metadata carries the story's title, description, canonical URL and an absolute image address that resolves

#### Scenario: No cover produced yet

- **WHEN** a story page has no pipeline-produced cover
- **THEN** the page's preview image is the site's default card

### Requirement: Sitemap discovery

When indexing is allowed, the robots policy SHALL reference every language's sitemap. When indexing is disallowed, the robots policy MUST NOT reference any sitemap.

#### Scenario: Launch build robots policy

- **WHEN** the robots policy is served by a build that allows indexing
- **THEN** it references each enabled language's sitemap

#### Scenario: Pre-launch build robots policy

- **WHEN** the robots policy is served by a build that disallows indexing
- **THEN** it references no sitemap
