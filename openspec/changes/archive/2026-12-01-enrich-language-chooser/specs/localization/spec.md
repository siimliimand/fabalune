## MODIFIED Requirements

### Requirement: Language chooser

The root address SHALL serve a language chooser that lists exactly the enabled languages, each named in its own language, accompanied by a one-line description written in that same language, and linked to its home page. Before the list, the chooser SHALL state in plain words what the site is: classic public-domain stories retold for children, each retelling reviewed by a person before publication, and narrated by AI voices, with no advertising and no trackers. Languages that are not enabled MUST NOT be listed. The chooser MUST NOT track the visitor, MUST NOT infer the visitor's language, and MUST NOT redirect.

#### Scenario: Chooser contents

- **WHEN** a visitor opens the root address
- **THEN** every enabled language is listed with a link to its home page, and no disabled language appears

#### Scenario: Each language described in its own words

- **WHEN** a visitor opens the root address
- **THEN** each listed language shows a one-line description written in that language, marked with that language

#### Scenario: What the site is, stated up front

- **WHEN** a visitor opens the root address
- **THEN** the page states that the stories are public-domain classics retold for children, reviewed by a person, and narrated by AI voices, before the visitor picks a language

#### Scenario: No guessing and no tracking

- **WHEN** a visitor whose browser prefers a non-default language opens the root address
- **THEN** the same chooser is served without a redirect, and no analytics or tracking request is made

#### Scenario: Disabled language requested directly

- **WHEN** a visitor requests the home page of a language that is not enabled
- **THEN** the system responds that the page does not exist
