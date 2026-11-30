## ADDED Requirements

### Requirement: Continuous narration default

Voice generation SHALL render an episode as one continuous narration performance by default, requesting it from the provider as a single request whenever the script fits the provider's per-request budget. The line-by-line mode SHALL remain selectable per episode for targeted per-line repair. Mastering SHALL build an episode's master from the segments of the voice mode its voice step completed with.

#### Scenario: Tale voiced with defaults

- **WHEN** a tale episode's voice step runs with defaults and its script fits the provider's per-request budget
- **THEN** the episode's audio is one segment from a single provider request, and the state records dialogue as the completed voice mode

#### Scenario: Script over the per-request budget

- **WHEN** an episode's script exceeds the configured per-request budget
- **THEN** it is rendered as the fewest sequential segments the budget requires, and the step remains resumable per segment

#### Scenario: Line-by-line repair mode

- **WHEN** line-by-line mode is requested for an episode
- **THEN** each script line is generated as its own segment and individual lines can be explicitly redone

#### Scenario: Master follows the completed mode

- **WHEN** mastering runs for an episode whose voice step completed in dialogue mode while line segments from an earlier state also exist
- **THEN** the master is built from the dialogue segment(s), and the line segments are ignored

## MODIFIED Requirements

### Requirement: No silent regeneration

Because generated speech is not deterministic, the pipeline MUST NOT regenerate existing audio unless regeneration is explicitly requested.

#### Scenario: Step re-run with existing audio

- **WHEN** a voice step is re-run for an episode whose segments already exist
- **THEN** the existing segments are kept and no generation cost is incurred

#### Scenario: Explicit redo in dialogue mode

- **WHEN** regeneration is explicitly requested for an episode whose completed mode is dialogue
- **THEN** that episode's dialogue segment(s) are regenerated and no other episode's audio is touched

#### Scenario: Explicit line redo

- **WHEN** a single script line's regeneration is explicitly requested in line-by-line mode
- **THEN** only that line's segment is regenerated
