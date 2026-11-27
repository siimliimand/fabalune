# player Specification

## Purpose

Defines the listening experience. The player is used at bedtime, usually on a phone with the screen off, by a parent who wants the story to end quietly and the device to stay out of the child's attention.

## Requirements

### Requirement: Locked-screen playback

Audio SHALL continue playing when the device screen is locked or the browser is in the background, and the device's lock screen SHALL show the story title, cover and controls for play, pause and seeking.

#### Scenario: Screen locked during playback

- **WHEN** a listener locks the phone while an episode plays
- **THEN** playback continues and the lock screen shows the title, the cover and working play, pause and seek controls

### Requirement: Sleep timer

The player SHALL offer a sleep timer with fixed durations and an "end of this episode" option. When the timer ends, the audio SHALL fade out before stopping.

#### Scenario: Timer expires mid-episode

- **WHEN** a 15-minute sleep timer expires during playback
- **THEN** the volume fades out and playback stops

#### Scenario: End of episode option

- **WHEN** the listener selects "end of this episode"
- **THEN** playback stops when the current episode finishes and the next one does not start

### Requirement: Autoplay next episode

After a book episode finishes, the player SHALL start the next episode the listener is entitled to, unless the listener has chosen "stop after this episode".

#### Scenario: Next episode available

- **WHEN** an episode finishes and the next one is playable by the listener
- **THEN** the next episode starts

#### Scenario: Next episode is locked

- **WHEN** an episode finishes and the next one requires a subscription the listener does not have
- **THEN** playback stops and no error sound or abrupt interruption occurs

### Requirement: Resume

The player SHALL resume an episode from where the listener stopped. For visitors without an account the position SHALL be stored only on the device. For signed-in users the position SHALL also be available on their other devices.

#### Scenario: Anonymous visitor returns

- **WHEN** a visitor without an account returns to an episode on the same device
- **THEN** playback resumes from the stored position

#### Scenario: Signed-in user on another device

- **WHEN** a signed-in user opens the same episode on a second device
- **THEN** playback resumes from the position reached on the first device

### Requirement: Bedtime mode

The player SHALL offer a dark, low-brightness mode suitable for a dark room.

#### Scenario: Bedtime mode enabled

- **WHEN** the listener enables bedtime mode
- **THEN** the page switches to a dark, low-contrast presentation with no bright elements

### Requirement: No distractions

The player and story pages MUST NOT show advertising, video, or recommendations that lead to other sites.

#### Scenario: Episode ends

- **WHEN** an episode ends
- **THEN** only Fabaluna stories are suggested, and nothing plays that the listener did not choose or that autoplay rules do not allow

### Requirement: Text first

Story pages SHALL display their text without waiting for audio, and MUST NOT download the audio file before the listener presses play.

#### Scenario: Page opened without playing

- **WHEN** a visitor opens a story page and does not press play
- **THEN** the text is readable and no audio file has been downloaded

### Requirement: Installable with offline episodes

The site SHALL be installable to the device's home screen, and subscribers SHALL be able to keep episodes on the device for playback without a connection.

#### Scenario: Offline playback

- **WHEN** a subscriber has saved an episode for offline use and the device has no connection
- **THEN** the episode plays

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
