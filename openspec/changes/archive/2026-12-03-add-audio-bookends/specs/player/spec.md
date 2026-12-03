## ADDED Requirements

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

## MODIFIED Requirements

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
