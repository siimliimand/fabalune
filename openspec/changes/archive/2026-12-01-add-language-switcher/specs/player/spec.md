## MODIFIED Requirements

### Requirement: Bedtime preference remembered

Bedtime mode SHALL be remembered on the device: when the listener enables or disables it and later opens a public page on the same device, the page SHALL be presented according to that choice without choosing again. When the listener has never made a choice on the device, public pages SHALL be presented in bedtime mode when the device prefers a dark appearance, or between 19:00 and 06:00 on the device's local clock, and in the daylight presentation otherwise. The presentation SHALL be decided before the page is first shown, so no bright flash precedes it. Neither the stored preference, the appearance preference nor the clock reading MUST identify the visitor to the server or be sent to it.

#### Scenario: Returning listener

- **WHEN** a listener enables bedtime mode and later opens a public page on the same device
- **THEN** the page is presented in bedtime mode without the listener enabling it again

#### Scenario: Evening visit without a choice

- **WHEN** a visitor who never chose a mode on this device opens a public page at 20:30 device time
- **THEN** the page is presented in bedtime mode from its first paint

#### Scenario: Daytime visit without a choice

- **WHEN** a visitor who never chose a mode on this device, whose device prefers a light appearance, opens a public page at 14:00 device time
- **THEN** the page is presented in the daylight presentation

#### Scenario: Dark device without a choice

- **WHEN** a visitor who never chose a mode on this device, whose device prefers a dark appearance, opens a public page at 14:00 device time
- **THEN** the page is presented in bedtime mode from its first paint

#### Scenario: Explicit daylight choice wins in the evening

- **WHEN** a listener has switched bedtime mode off on this device and opens a public page at 21:00 device time
- **THEN** the page is presented in the daylight presentation

#### Scenario: Explicit daylight choice wins on a dark device

- **WHEN** a listener whose device prefers a dark appearance has switched bedtime mode off on this device and opens a public page
- **THEN** the page is presented in the daylight presentation
