## ADDED Requirements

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
