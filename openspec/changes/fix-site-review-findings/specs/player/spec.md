## MODIFIED Requirements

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
