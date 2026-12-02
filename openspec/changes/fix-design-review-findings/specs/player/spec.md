## MODIFIED Requirements

### Requirement: Bedtime mode

The site SHALL offer a dark, low-brightness mode suitable for a dark room, and the control that switches it SHALL be available on every public page of a language, not only next to a player. While bedtime mode is on, nothing the site controls SHALL appear brighter than the bedtime palette: story covers and other images SHALL be shown dimmed and with reduced colour, the colour the site asks the browser to use for its own interface SHALL be the bedtime background, embedded third-party widgets that offer a dark appearance SHALL use it, and error pages (including "page not found") SHALL use the bedtime presentation.

#### Scenario: Bedtime mode enabled

- **WHEN** the listener enables bedtime mode
- **THEN** the page switches to a dark, low-contrast presentation with no bright elements

#### Scenario: Enabled before reaching a story

- **WHEN** a listener opens a language's home page or catalog, which carry no player
- **THEN** the bedtime control is present and enabling it switches that page to the bedtime presentation

#### Scenario: Covers in bedtime

- **WHEN** a page showing story covers is displayed in bedtime mode
- **THEN** every cover is shown dimmed and with reduced colour, and switching bedtime off restores it without a reload

#### Scenario: Browser interface colour follows bedtime

- **WHEN** bedtime mode is on, whether chosen by the listener or applied by the evening default
- **THEN** the colour the page declares for the browser's interface is the bedtime background from first paint, and it changes to the daylight value when bedtime is switched off

#### Scenario: Sign-in check in bedtime

- **WHEN** the sign-in page is shown in bedtime mode
- **THEN** the human-verification widget renders in its dark appearance

#### Scenario: Page not found in bedtime

- **WHEN** a visitor in bedtime mode opens an address that does not exist
- **THEN** the not-found page is shown in the bedtime presentation with no light flash
