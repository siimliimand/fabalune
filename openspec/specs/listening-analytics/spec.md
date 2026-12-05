# listening-analytics Specification

## Purpose

Defines how listening is measured. The roadmap's stop/continue gates depend on a few numbers (completion, progression to the next chapter, conversion), and these must be measured by the site itself without tracking anonymous visitors.

## Requirements

### Requirement: First-party listen events

The player SHALL report listening to the site's own endpoint: when playback starts, when a quarter, half and three quarters of an episode are reached, when it completes, and the seconds listened.

#### Scenario: Episode played to the end

- **WHEN** a listener plays an episode from start to finish
- **THEN** a start, the three progress milestones and a completion are recorded for that episode and language

### Requirement: No tracking of anonymous listeners

Listen events from visitors without an account MUST NOT contain an identifier that persists beyond the page session.

#### Scenario: Anonymous listener returns the next day

- **WHEN** a visitor without an account listens on two different days
- **THEN** the recorded events cannot be linked to each other

#### Scenario: Signed-in listener

- **WHEN** a signed-in user listens
- **THEN** the events are associated with the user's account

### Requirement: Non-blocking reporting

Listen events SHALL be sent in batches without delaying playback. A failure to report MUST NOT interrupt or delay the audio.

#### Scenario: Reporting endpoint unavailable

- **WHEN** the reporting endpoint cannot be reached
- **THEN** playback continues unaffected

### Requirement: Daily aggregates and retention

The system SHALL aggregate listen events daily per episode and language, and SHALL delete raw events after a fixed retention period.

#### Scenario: Nightly aggregation

- **WHEN** a day ends
- **THEN** that day's starts, completions and seconds listened are available per episode and language

#### Scenario: Retention

- **WHEN** raw events are older than the retention period
- **THEN** they are deleted and the aggregates remain

### Requirement: Gate metrics

The system SHALL report the metrics that the roadmap gates use: the share of tale plays completed, the share of chapter-1 listeners who try chapter 2, checkout starts per paywall view, and the paying share of monthly listeners.

#### Scenario: Gate review

- **WHEN** the owner reviews a gate after the measurement period
- **THEN** each of these metrics is available for the period, per language

### Requirement: Language payback

The system SHALL report, per language, the recorded production cost against cumulative net revenue attributed to that language.

#### Scenario: Language launched three months ago

- **WHEN** the owner reviews a language
- **THEN** its production cost, its net revenue to date and the resulting payback status are shown

### Requirement: Revenue attribution recording

The system SHALL keep a monthly record of net revenue attributed to each language, recorded by the owner until billing attribution is automatic, so the payback report can compare it with production cost.

#### Scenario: Owner records a month

- **WHEN** the owner records a month's net revenue for a language
- **THEN** the payback report includes that month in the language's cumulative revenue

### Requirement: Voice sample plays

The system SHALL count voice sample starts and completions per language and day, separately from listen events. Voice sample plays MUST NOT be counted as episode starts, completions or listening seconds, and MUST NOT enter any gate metric. Sample counts SHALL be recorded without any identifier of the visitor or the session. The owner SHALL be able to see the sample counts for a period, per language, alongside the gate metrics but reported apart from them. A failure to record a sample play MUST NOT interrupt or delay the sample.

#### Scenario: Sample played to the end

- **WHEN** a visitor plays the voice sample from start to finish
- **THEN** one sample start and one sample completion are counted for that language and day, and tale starts and completions are unchanged

#### Scenario: Gate metrics unaffected

- **WHEN** the gate metrics are computed for a period in which voice samples were played
- **THEN** they equal the values computed from episode listening alone

#### Scenario: Owner reviews sample plays

- **WHEN** the owner reviews the gate metrics for a language and period
- **THEN** the voice sample starts and completions for the same period are shown, labelled as outside the gates
