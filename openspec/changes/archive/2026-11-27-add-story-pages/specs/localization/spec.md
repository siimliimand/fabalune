## ADDED Requirements

### Requirement: Localized section segment

Story addresses SHALL carry a per-language section word after the language code, for example `stories` in English and `geschichten` in German. A request whose section word does not match the word configured for its language MUST respond as if the page does not exist.

#### Scenario: Correct section word

- **WHEN** a story address is requested with the section word configured for its language
- **THEN** the page is served

#### Scenario: Wrong section word

- **WHEN** a story address uses a section word that is not the one configured for its language
- **THEN** the system responds that the page does not exist

### Requirement: Language chooser

The root address SHALL serve a language chooser that lists exactly the enabled languages, each named in its own language and linked to its home page. Languages that are not enabled MUST NOT be listed, and the chooser MUST NOT track the visitor.

#### Scenario: Chooser contents

- **WHEN** a visitor opens the root address
- **THEN** every enabled language is listed with a link to its home page, and no disabled language appears

#### Scenario: Disabled language requested directly

- **WHEN** a visitor requests the home page of a language that is not enabled
- **THEN** the system responds that the page does not exist
