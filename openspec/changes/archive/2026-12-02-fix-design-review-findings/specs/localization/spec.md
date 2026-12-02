## ADDED Requirements

### Requirement: Page language declared

Every page SHALL declare, in its markup, the language of its content: pages under a language segment declare that language, and the language chooser at the root declares the site's default language while each listed language name declares its own language. A page MUST NOT declare a language other than the one its content is written in.

#### Scenario: German page

- **WHEN** any page under the German language segment is fetched
- **THEN** its document declares German as its language in the server-rendered HTML

#### Scenario: Language chooser entries

- **WHEN** the root language chooser is fetched
- **THEN** each language's name and one-line description declare that entry's own language

### Requirement: Localized not-found page

An address that does not exist SHALL be answered with a "page not found" response whose page is written in the language of the address's language segment, carries the site header and footer of that language, and links to that language's home page and catalog. An address outside every enabled language SHALL be answered with a not-found page that links to the language chooser. The not-found page MUST NOT be indexable.

#### Scenario: Unknown story address

- **WHEN** a visitor opens an address under the German segment whose story does not exist
- **THEN** the response is "not found" and the page, in German, offers links to the German home page and catalog

#### Scenario: Address outside any language

- **WHEN** a visitor opens an address whose first segment is not an enabled language
- **THEN** the response is "not found" and the page links to the language chooser
