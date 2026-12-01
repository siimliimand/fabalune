## ADDED Requirements

### Requirement: Front-door structured data

The root address and every language home page SHALL include structured data describing the site as a website and its operator as an organization, with absolute addresses.

#### Scenario: Root structured data

- **WHEN** the root address is rendered
- **THEN** it includes website and organization structured data that parses as valid structured data

#### Scenario: Language home structured data

- **WHEN** a language home page is rendered
- **THEN** it includes website structured data in that language and organization structured data
