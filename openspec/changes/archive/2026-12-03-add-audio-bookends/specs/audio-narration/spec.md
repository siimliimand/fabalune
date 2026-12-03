## ADDED Requirements

### Requirement: Spoken intro and outro

Every published tale and book episode SHALL open with a short spoken intro and close with a short spoken outro, both voiced by the story's narrator voice for that language. The intro SHALL be written for that story and SHALL be no longer than 25 seconds when spoken. The outro of a tale and of a book's last episode SHALL end with a goodnight; the outro of any other book episode SHALL add a calm "next time" line before the goodnight and MUST NOT end on a cliffhanger. Intro and outro texts SHALL be generated separately from the story's speaker script, so that adding or changing them does not regenerate the story's narration.

#### Scenario: Tale with bookends

- **WHEN** a tale's audio is published
- **THEN** the audio opens with its intro, then the story, then an outro that ends with a goodnight

#### Scenario: Middle episode of a book

- **WHEN** episode 3 of a 10-episode book is published
- **THEN** its outro contains a calm "next time" line followed by a goodnight

#### Scenario: Intro text changed after narration exists

- **WHEN** an approved intro is edited and re-approved for a story whose narration is finished
- **THEN** only the intro is regenerated and the story's narration segments are reused

### Requirement: Bedtime music track

The system SHALL keep one bedtime music track, shared by every story and language and kept separate from episode audio: episode audio files MUST NOT contain music. The track SHALL be prepared so that playing it in a loop has no audible jump at the loop point, SHALL be normalized to an integrated loudness no louder than -22 LUFS with a true peak no higher than -1.5 dBTP, and SHALL be publicly available like free audio. The track's source, licence and content digest SHALL be recorded, and the licence MUST permit commercial use. Replacing the track SHALL NOT require regenerating, re-mastering or re-approving any episode.

#### Scenario: Track prepared

- **WHEN** the operator prepares a new track with its source and licence
- **THEN** a loopable, loudness-normalized version is published and its provenance is recorded

#### Scenario: Track without a licence

- **WHEN** the operator prepares a track without stating its licence
- **THEN** the preparation is refused

#### Scenario: Track replaced

- **WHEN** the owner replaces the bedtime music with a different track
- **THEN** listeners hear the new track after their next story and no episode is re-mastered

## MODIFIED Requirements

### Requirement: Speech-to-text verification

The system SHALL transcribe every generated episode, including its intro and outro, and compare the transcript with its script and its approved intro and outro texts. An episode with skipped or invented words beyond the allowed tolerance SHALL be flagged and MUST NOT be published until resolved.

#### Scenario: Skipped sentence

- **WHEN** the transcript of an episode is missing a sentence that is in the script
- **THEN** the episode is flagged and the affected lines are identified for regeneration

#### Scenario: Clean episode

- **WHEN** the transcript matches the script, intro and outro within tolerance
- **THEN** the episode passes automatic verification

#### Scenario: Intro misread

- **WHEN** the transcript is missing a sentence of the intro
- **THEN** the episode is flagged and the intro is identified for regeneration
