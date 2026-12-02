# accessibility Specification

## Purpose

TBD - created by archiving change fix-design-review-findings. Update Purpose after archive.

## Requirements

### Requirement: Text contrast

All text on public pages SHALL meet a contrast ratio of at least 4.5:1 against its background, and large text at least 3:1, in both the daylight and the bedtime presentation, measured on the colours as finally rendered (including any dimming). This includes secondary text such as story details, the AI-narration disclosure, provenance lines and the footer. Text drawn inside a cover placeholder SHALL meet the same ratio against the placeholder.

#### Scenario: Disclosure label in bedtime

- **WHEN** a story page is shown in bedtime mode
- **THEN** the "Narrated by AI voices" label has a contrast of at least 4.5:1 against the surface it sits on

#### Scenario: Secondary text in daylight

- **WHEN** the home page's tonight's-story card is shown in daylight
- **THEN** its details line has a contrast of at least 4.5:1 against the card

### Requirement: Non-text contrast

Icons that carry meaning on their own (such as the favorite heart), the boundary of every text field and select, and the boundary of any control that is identified only by its outline (such as the play control) SHALL have a contrast of at least 3:1 against adjacent colours, in both presentations. The visible keyboard focus indicator SHALL meet the same ratio.

#### Scenario: Idle favorite button

- **WHEN** a story page shows the favorite button in its not-favorited state in daylight
- **THEN** its outline has a contrast of at least 3:1 against the page

#### Scenario: Form fields

- **WHEN** a text field or select is shown in daylight or in bedtime mode
- **THEN** its boundary has a contrast of at least 3:1 against the surface around it

#### Scenario: Play control in bedtime

- **WHEN** the player is shown in bedtime mode
- **THEN** the play control's boundary has a contrast of at least 3:1 against the surface around it

### Requirement: Touch target size

Every link and control on public pages SHALL offer an activation area of at least 44 by 44 CSS pixels, or be spaced so that a 44-pixel circle centred on it does not overlap another target. Links inside running text of a story are exempt.

#### Scenario: Header links on a phone

- **WHEN** a language page is shown at a phone width
- **THEN** the header's navigation links, language switcher and bedtime control each have an activation area of at least 44 by 44 pixels

#### Scenario: Footer and breadcrumb

- **WHEN** a story page is shown at a phone width
- **THEN** each breadcrumb link, the "also in another language" link and each footer link has an activation area of at least 44 by 44 pixels or the required spacing
