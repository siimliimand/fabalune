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

The system SHALL transcribe every generated episode and compare the transcript with its script. An episode with skipped or invented words beyond the allowed tolerance SHALL be flagged and MUST NOT be published until resolved.

#### Scenario: Skipped sentence

- **WHEN** the transcript of an episode is missing a sentence that is in the script
- **THEN** the episode is flagged and the affected lines are identified for regeneration

#### Scenario: Clean episode

- **WHEN** the transcript matches the script within tolerance
- **THEN** the episode passes automatic verification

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
