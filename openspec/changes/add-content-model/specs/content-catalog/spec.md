## ADDED Requirements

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
