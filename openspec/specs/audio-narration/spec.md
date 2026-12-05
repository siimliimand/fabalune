# audio-narration Specification

## Purpose

Defines the quality bar for narrated audio. AI narration is the attribute parents reject most often, so every published episode must sound like a consistent performance, be safe to play at bedtime, match its text, and be approved by a person.

## Requirements

### Requirement: Speaker script

Every episode's audio SHALL be generated from a speaker script: an ordered list of lines, each with a speaker, a tone, a pause after the line and the text. Every speaker MUST be a member of the story's cast for that language.

#### Scenario: Valid script

- **WHEN** a script's lines all name speakers from the story's cast
- **THEN** the script is accepted for generation

#### Scenario: Unknown speaker

- **WHEN** a script line names a speaker that is not in the story's cast
- **THEN** the script is rejected before any audio is generated

### Requirement: Cast consistency

Within one story and language, a character SHALL be voiced by the same voice with the same settings in every chapter.

#### Scenario: Character returns in a later chapter

- **WHEN** a character who spoke in chapter 1 speaks again in chapter 7
- **THEN** the same voice and settings are used

### Requirement: Bedtime-safe loudness

Every published episode SHALL be normalized to an integrated loudness of -16 LUFS within 1 LU, with a true peak no higher than -1.5 dBTP, and SHALL end with a fade-out.

#### Scenario: Episode within tolerance

- **WHEN** a mastered episode measures -16.3 LUFS and -1.8 dBTP
- **THEN** it passes the loudness check

#### Scenario: Episode too loud

- **WHEN** a mastered episode measures -13 LUFS
- **THEN** it fails the loudness check and cannot be published

### Requirement: Calm delivery

Speaker scripts MUST NOT call for shouting or sudden sound effects.

#### Scenario: Shouted line

- **WHEN** a script line specifies a shouting tone
- **THEN** script validation fails and names the line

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

### Requirement: Human sign-off

An episode SHALL be published only after a named person has listened to it and approved it, and the approval SHALL be recorded.

#### Scenario: Unheard episode

- **WHEN** an episode passes automatic checks but has no recorded listener approval
- **THEN** it cannot be published

### Requirement: Segment retention

The system SHALL retain the speaker script and every generated segment of an episode, so that a single line can be regenerated and the episode re-merged without regenerating the other lines.

#### Scenario: One line fixed

- **WHEN** one line of a finished episode is regenerated
- **THEN** the episode is re-merged using the new segment and the retained segments of all other lines

### Requirement: Pronunciation list

The system SHALL keep a pronunciation list per language and SHALL apply it whenever audio is generated in that language.

#### Scenario: Name with a listed pronunciation

- **WHEN** a script contains a name that is on the language's pronunciation list
- **THEN** the listed pronunciation is applied during generation

### Requirement: Audio provenance

For every audio asset the system SHALL record the provider, the model, the cost, the duration and the measured loudness.

#### Scenario: Asset record

- **WHEN** an episode's audio is finished
- **THEN** its record shows provider, model, cost, duration and loudness

### Requirement: Timings

The system SHALL store line or word timings for every published episode so that text can later be highlighted in sync with the audio.

#### Scenario: Timings available

- **WHEN** an episode is published
- **THEN** timings that map script lines to positions in the audio are stored with it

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

### Requirement: Voice sample

A voice sample SHALL be a continuous excerpt of 30 to 45 seconds from an approved narration of a tale whose version in that language is published, chosen so that more than one voice of the cast is heard. The excerpt SHALL begin and end on whole spoken segments, SHALL meet the same loudness target and true-peak limit as an episode, and SHALL go live only after a named person has listened to it and approved it, with the approval recorded. A language SHALL have at most one live voice sample at a time.

#### Scenario: Sample from an unpublished version

- **WHEN** an excerpt is requested from a narration whose story version in that language is draft or beta, or whose narration is not approved
- **THEN** no sample is created

#### Scenario: Unheard sample

- **WHEN** a sample passes the automatic loudness checks but has no recorded listener approval
- **THEN** it cannot go live

#### Scenario: Replacing the live sample

- **WHEN** a new sample for a language is approved while another is live
- **THEN** the new sample becomes the live one and the previous one is no longer offered
