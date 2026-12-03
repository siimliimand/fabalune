## MODIFIED Requirements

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
