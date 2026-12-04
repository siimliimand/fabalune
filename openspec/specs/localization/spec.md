# localization Specification

## Purpose

Defines which languages Fabaluna offers, how a language version becomes visible to search engines, and how stories are adapted to each language rather than merely translated. The central rule is that nothing is indexed until a native reviewer has approved it.

## Requirements

### Requirement: Explicit language list

The system SHALL serve only languages on an explicit list of enabled languages. Estonian and Russian MUST NOT be offered.

#### Scenario: Enabled language

- **WHEN** a visitor requests a page under an enabled language
- **THEN** the page is served in that language

#### Scenario: Estonian requested

- **WHEN** a visitor requests any page under the Estonian language code
- **THEN** the system responds that the page does not exist

### Requirement: Review before indexing

A language version of a story SHALL be indexable by search engines only after a native reviewer's approval is recorded with the reviewer's identity and the date.

#### Scenario: Approved version

- **WHEN** a language version has a recorded reviewer approval and is published
- **THEN** its page allows indexing

#### Scenario: Version without approval

- **WHEN** a language version has no recorded reviewer approval
- **THEN** its page cannot be made indexable

### Requirement: Beta versions

A language version shown without reviewer approval SHALL carry a noindex directive and a visible "beta" label, and SHALL be excluded from sitemaps and alternate-language links.

#### Scenario: Beta page

- **WHEN** a visitor opens a beta language version
- **THEN** the page shows a "beta" label and instructs search engines not to index it

#### Scenario: Beta page in the sitemap

- **WHEN** the sitemap for that language is generated
- **THEN** the beta page is not listed

### Requirement: Alternate-language links

Each published story page SHALL declare alternate-language links to the published, reviewed versions of the same story only, with English as the default.

#### Scenario: Three reviewed languages and one beta

- **WHEN** a story is published in English, German and Finnish and is in beta in Dutch
- **THEN** each published page links to the English, German and Finnish versions and not to the Dutch one

### Requirement: Localized, stable slugs

Each language version SHALL have its own slug in that language, unique within the language. A slug MUST NOT change after publication without a permanent redirect from the old address.

#### Scenario: Local title in the address

- **WHEN** Cinderella is published in German
- **THEN** its address uses the German title

#### Scenario: Slug corrected after publication

- **WHEN** a published slug is changed
- **THEN** requests to the old address are permanently redirected to the new one

### Requirement: Localization sheet

Each story SHALL have a localization sheet per language recording the locally known title, character names, the traditional opening formula and the version of the tale known in that market. Translations SHALL follow the sheet.

#### Scenario: Local names applied

- **WHEN** a story is localized into German with a sheet naming the heroine "Aschenputtel"
- **THEN** the German text and audio script use that name throughout

### Requirement: Source-language retelling

Where a story was originally written in the target language, its version in that language SHALL be retold from the original-language source. All other language versions SHALL be translated from the reviewed English master.

#### Scenario: Grimm tale in German

- **WHEN** a Brothers Grimm tale is produced in German
- **THEN** it is retold from the German original, not translated from the English retelling

#### Scenario: Grimm tale in Finnish

- **WHEN** the same tale is produced in Finnish
- **THEN** it is translated from the reviewed English master

### Requirement: Language demand signal

The system SHALL let visitors request a language that is not yet available and SHALL record the requests per language so that demand can be measured.

#### Scenario: Visitor requests a language

- **WHEN** a visitor requests a story in a language that is not offered
- **THEN** the request is counted for that language

### Requirement: Localized section segment

Story addresses SHALL carry a per-language section word after the language code, for example `stories` in English and `geschichten` in German. A request whose section word does not match the word configured for its language MUST respond as if the page does not exist.

#### Scenario: Correct section word

- **WHEN** a story address is requested with the section word configured for its language
- **THEN** the page is served

#### Scenario: Wrong section word

- **WHEN** a story address uses a section word that is not the one configured for its language
- **THEN** the system responds that the page does not exist

### Requirement: Language chooser

The root address SHALL serve a language chooser that lists exactly the enabled languages, each named in its own language, accompanied by a one-line description written in that same language, and linked to its home page. Above the statement of what the site is, the chooser SHALL show the front-door illustration: one picture of characters from the site's published tales with the site's name painted in, with a text alternative. In the bedtime presentation the illustration SHALL be dimmed like a story cover. Before the list, the chooser SHALL state in plain words what the site is: classic public-domain stories retold for children, each retelling reviewed by a person before publication, and narrated by AI voices, with no advertising and no trackers. On a phone-sized screen, the first language row SHALL be visible without scrolling. After the list, the chooser SHALL show the "how a story is made" section. When the visitor's device states a preferred language that is enabled, the chooser SHALL suggest continuing in that language, in that language, above the list; the suggestion SHALL be determined on the device only. Languages that are not enabled MUST NOT be listed. The chooser MUST NOT track the visitor, MUST NOT store the visitor's language, and MUST NOT redirect.

#### Scenario: Chooser contents

- **WHEN** a visitor opens the root address
- **THEN** every enabled language is listed with a link to its home page, and no disabled language appears

#### Scenario: Each language described in its own words

- **WHEN** a visitor opens the root address
- **THEN** each listed language shows a one-line description written in that language, marked with that language

#### Scenario: What the site is, stated up front

- **WHEN** a visitor opens the root address
- **THEN** the page states that the stories are public-domain classics retold for children, reviewed by a person, and narrated by AI voices, before the visitor picks a language

#### Scenario: Front-door illustration

- **WHEN** a visitor opens the root address
- **THEN** the front-door illustration appears above the statement of what the site is, with a text alternative describing it, and the page's main heading is the site's name

#### Scenario: Illustration at bedtime

- **WHEN** a visitor opens the root address with the bedtime presentation on
- **THEN** the illustration is dimmed and desaturated like a story cover

#### Scenario: Languages within reach on a phone

- **WHEN** a visitor opens the root address on a phone-sized screen
- **THEN** the first language row is visible without scrolling

#### Scenario: How a story is made, after the list

- **WHEN** a visitor opens the root address
- **THEN** the "how a story is made" section appears after the language list and before the footer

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
