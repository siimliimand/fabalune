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
