## ADDED Requirements

### Requirement: Language switcher

Every public page of a language SHALL offer a control that lists the other enabled languages, each named in its own language and linked to that language's home page, together with a link to the language chooser. The control SHALL work without client-side scripts. Switching language MUST NOT store the choice on the device or the server, and MUST NOT depend on the visitor's browser language.

#### Scenario: Switching from a page

- **WHEN** a visitor on any public page of the English site opens the language control
- **THEN** it lists every other enabled language by its own name, linked to that language's home page, and a link to the language chooser

#### Scenario: Disabled language not offered

- **WHEN** the language control is rendered
- **THEN** no language that is not enabled appears in it

#### Scenario: Nothing remembered

- **WHEN** a visitor switches language through the control
- **THEN** no cookie or device storage entry records the choice, and a later visit to the root address shows the language chooser

### Requirement: Same story in another language

A story page — tale, book overview or chapter — SHALL link to the same story in each other enabled language in which a published, reviewed version exists. Beta versions MUST NOT be offered.

#### Scenario: Bilingual tale

- **WHEN** a visitor opens a tale published and reviewed in English and German
- **THEN** the English page links to the German version at its German address, named in German

#### Scenario: Only a beta version exists

- **WHEN** a story's only other-language version is in beta
- **THEN** the page offers no link to it

#### Scenario: Single-language story

- **WHEN** a story exists in one language only
- **THEN** the page shows no other-language link

## MODIFIED Requirements

### Requirement: Language chooser

The root address SHALL serve a language chooser that lists exactly the enabled languages, each named in its own language, accompanied by a one-line description written in that same language, and linked to its home page. Before the list, the chooser SHALL state in plain words what the site is: classic public-domain stories retold for children, each retelling reviewed by a person before publication, and narrated by AI voices, with no advertising and no trackers. When the visitor's device states a preferred language that is enabled, the chooser SHALL suggest continuing in that language, in that language, above the list; the suggestion SHALL be determined on the device only. Languages that are not enabled MUST NOT be listed. The chooser MUST NOT track the visitor, MUST NOT store the visitor's language, and MUST NOT redirect.

#### Scenario: Chooser contents

- **WHEN** a visitor opens the root address
- **THEN** every enabled language is listed with a link to its home page, and no disabled language appears

#### Scenario: Each language described in its own words

- **WHEN** a visitor opens the root address
- **THEN** each listed language shows a one-line description written in that language, marked with that language

#### Scenario: What the site is, stated up front

- **WHEN** a visitor opens the root address
- **THEN** the page states that the stories are public-domain classics retold for children, reviewed by a person, and narrated by AI voices, before the visitor picks a language

#### Scenario: Device language suggested, not imposed

- **WHEN** a visitor whose device prefers German opens the root address
- **THEN** the chooser shows a suggestion in German to continue in German above the full list, stays at the root address, and makes no analytics or tracking request

#### Scenario: No suggestion without a match

- **WHEN** a visitor whose device prefers only languages that are not enabled opens the root address
- **THEN** the chooser shows no suggestion and lists the enabled languages

#### Scenario: Language addresses are never second-guessed

- **WHEN** a visitor whose device prefers English opens a German page address
- **THEN** the German page is served without a redirect or a language suggestion

#### Scenario: Disabled language requested directly

- **WHEN** a visitor requests the home page of a language that is not enabled
- **THEN** the system responds that the page does not exist
