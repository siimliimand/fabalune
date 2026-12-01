## MODIFIED Requirements

### Requirement: Bedtime mode

The site SHALL offer a dark, low-brightness mode suitable for a dark room, and the control that switches it SHALL be available on every public page of a language, not only next to a player.

#### Scenario: Bedtime mode enabled

- **WHEN** the listener enables bedtime mode
- **THEN** the page switches to a dark, low-contrast presentation with no bright elements

#### Scenario: Enabled before reaching a story

- **WHEN** a listener opens a language's home page or catalog, which carry no player
- **THEN** the bedtime control is present and enabling it switches that page to the bedtime presentation

### Requirement: Bedtime preference remembered

Bedtime mode SHALL be remembered on the device: when the listener enables or disables it and later opens a public page on the same device, the page SHALL be presented according to that choice without choosing again. When the listener has never made a choice on the device, public pages SHALL be presented in bedtime mode between 19:00 and 06:00 on the device's local clock and in the daylight presentation otherwise. The presentation SHALL be decided before the page is first shown, so no bright flash precedes it. Neither the stored preference nor the clock reading MUST identify the visitor to the server or be sent to it.

#### Scenario: Returning listener

- **WHEN** a listener enables bedtime mode and later opens a public page on the same device
- **THEN** the page is presented in bedtime mode without the listener enabling it again

#### Scenario: Evening visit without a choice

- **WHEN** a visitor who never chose a mode on this device opens a public page at 20:30 device time
- **THEN** the page is presented in bedtime mode from its first paint

#### Scenario: Daytime visit without a choice

- **WHEN** a visitor who never chose a mode on this device opens a public page at 14:00 device time
- **THEN** the page is presented in the daylight presentation

#### Scenario: Explicit daylight choice wins in the evening

- **WHEN** a listener has switched bedtime mode off on this device and opens a public page at 21:00 device time
- **THEN** the page is presented in the daylight presentation

## ADDED Requirements

### Requirement: Good-night close

When a tale's narration reaches its natural end, the player SHALL show a short good-night close in place of its playback controls. Ending SHALL NOT move focus, scroll the page or start anything; the listener SHALL be able to replay the tale from the close.

#### Scenario: Tale ends

- **WHEN** a tale's narration plays to its end
- **THEN** the player shows the good-night close with a replay control, the page does not scroll and nothing else starts playing

#### Scenario: Sleep timer stops a tale early

- **WHEN** a sleep timer fades out and stops a tale before its end
- **THEN** the player shows its paused state, not the good-night close

### Requirement: Known length before playback

When a finished narration exists, the player SHALL show its length before the listener presses play, without downloading the audio.

#### Scenario: Player at rest

- **WHEN** a visitor opens a page whose episode has a finished narration and has not pressed play
- **THEN** the player shows the narration's length and no audio file has been downloaded
