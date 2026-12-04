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

The player SHALL resume an episode from where the listener stopped. For visitors without an account the position SHALL be stored only on the device. For signed-in users the position SHALL also be available on their other devices. Before playback starts, the player SHALL show that it will resume and from which position.

#### Scenario: Anonymous visitor returns

- **WHEN** a visitor without an account returns to an episode on the same device
- **THEN** playback resumes from the stored position

#### Scenario: Signed-in user on another device

- **WHEN** a signed-in user opens the same episode on a second device
- **THEN** playback resumes from the position reached on the first device

#### Scenario: Resume point visible

- **WHEN** a listener opens an episode with a stored position and has not yet pressed play
- **THEN** the play control is labelled as resuming and the stored position is shown together with the total length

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

The player's controls SHALL be operable with a keyboard and SHALL expose playing state, position and the sleep-timer and bedtime choices through accessible names, because they replace the browser's built-in media controls. The player SHALL offer on-page controls to skip back and forward by a fixed short interval.

#### Scenario: Keyboard operation

- **WHEN** a keyboard user moves through the player's controls
- **THEN** play, pause, seeking, skipping and the sleep-timer and bedtime choices can each be operated without a pointer

#### Scenario: State exposed to assistive technology

- **WHEN** playback starts, pauses or seeks
- **THEN** the controls' accessible state reflects playing or paused and the current position

#### Scenario: Skip back

- **WHEN** a listener activates the skip-back control during playback
- **THEN** playback continues from the fixed interval earlier, not before the start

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

### Requirement: Good-night close

When a tale's narration reaches its natural end, the player SHALL show a short good-night close in place of its playback controls. While the bedtime music plays, the close SHALL offer a control that stops the music. Ending SHALL NOT move focus or scroll the page, and no other story or episode SHALL start; the listener SHALL be able to replay the tale from the close.

#### Scenario: Tale ends

- **WHEN** a tale's narration plays to its end
- **THEN** the player shows the good-night close with a replay control, the page does not scroll and no other story or episode starts playing

#### Scenario: Music stopped from the close

- **WHEN** the listener presses the stop-music control on the good-night close
- **THEN** the music fades out briefly and stops, and the good-night close remains

#### Scenario: Sleep timer stops a tale early

- **WHEN** a sleep timer fades out and stops a tale before its end
- **THEN** the player shows its paused state, not the good-night close, and no music plays

### Requirement: Known length before playback

When a finished narration exists, the player SHALL show its length before the listener presses play, without downloading the audio.

#### Scenario: Player at rest

- **WHEN** a visitor opens a page whose episode has a finished narration and has not pressed play
- **THEN** the player shows the narration's length and no audio file has been downloaded

### Requirement: Bedtime music after the story

When a tale plays to its end, or a book episode plays to its end and the next episode does not start, the player SHALL play the bedtime music track in a loop for the length the listener has chosen, then fade it out and stop. The choices SHALL be off, 5, 10, 20, 30 and 45 minutes, and 1, 1½ and 2 hours, with 10 minutes as the default. The choice SHALL be remembered on the device only, without an account. The music SHALL keep playing with the screen locked, SHALL be controllable from the lock screen, and SHALL NOT count as listening to the episode. When no bedtime music track exists, the player SHALL offer no music choice and play no music.

#### Scenario: Tale ends with the default choice

- **WHEN** a tale plays to its end on a device where no music choice has been made
- **THEN** the bedtime music plays in a loop for 10 minutes, then fades out and stops

#### Scenario: Music switched off

- **WHEN** the listener has chosen "off" and a tale ends
- **THEN** no music plays

#### Scenario: Next episode starts

- **WHEN** a book episode ends and the next episode starts automatically
- **THEN** no music plays between the episodes

#### Scenario: Stop after this episode

- **WHEN** the listener has chosen "stop after this episode" and the episode ends
- **THEN** the next episode does not start and the bedtime music plays for the chosen length

#### Scenario: Choice remembered

- **WHEN** a listener chooses 2 hours and returns to the site on the same device the next evening
- **THEN** the music choice is still 2 hours

#### Scenario: Sleep timer during the music

- **WHEN** a sleep timer expires while the bedtime music is playing
- **THEN** the music fades out and stops

#### Scenario: Screen locked

- **WHEN** a tale ends while the device's screen is locked
- **THEN** the bedtime music starts and can be paused from the lock screen

#### Scenario: No track yet

- **WHEN** no bedtime music track has been prepared
- **THEN** the player shows no music choice and a finished tale stays silent
