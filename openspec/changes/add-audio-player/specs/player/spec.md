## ADDED Requirements

### Requirement: Sleep timer continuity

A running sleep timer SHALL keep its remaining time across an automatic transition to the next episode, and SHALL still fade out and stop playback when it expires during that next episode.

#### Scenario: Timer survives the transition

- **WHEN** an episode finishes while a sleep timer runs and the player automatically starts the next episode
- **THEN** the timer continues with its remaining time and fades playback out at its expiry during the next episode

### Requirement: Accessible player controls

The player's controls SHALL be operable with a keyboard and SHALL expose playing state, position and the sleep-timer and bedtime choices through accessible names, because they replace the browser's built-in media controls.

#### Scenario: Keyboard operation

- **WHEN** a keyboard user moves through the player's controls
- **THEN** play, pause, seeking and the sleep-timer and bedtime choices can each be operated without a pointer

#### Scenario: State exposed to assistive technology

- **WHEN** playback starts, pauses or seeks
- **THEN** the controls' accessible state reflects playing or paused and the current position

### Requirement: Bedtime preference remembered

Bedtime mode SHALL be remembered on the device: when the listener enables it and later opens a public page on the same device, the page SHALL be presented in bedtime mode without enabling it again. The stored preference MUST NOT identify the visitor to the server.

#### Scenario: Returning listener

- **WHEN** a listener enables bedtime mode and later opens a public page on the same device
- **THEN** the page is presented in bedtime mode without the listener enabling it again
