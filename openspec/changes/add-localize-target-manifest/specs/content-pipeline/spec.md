## ADDED Requirements

### Requirement: Applied translation is ready for its next steps

Applying a translation of a story into a language SHALL leave the pipeline's per-story-language state in a condition where the next step for that story and language can run directly, carrying the same story and row identity as the translation rows that were applied, and without manually creating or copying state.

#### Scenario: First apply of a translation

- **WHEN** a translation is applied for a story-language that has no pipeline state
- **THEN** the pipeline state for that story-language is created with the applied translation recorded as done, the same story identity and row ids as the applied rows, and the next step for that language runs without reporting missing state

#### Scenario: Re-applying a translation

- **WHEN** a translation is re-applied for a story-language whose pipeline state already exists with later steps completed
- **THEN** the existing state is kept with its later steps still completed and its recorded costs intact, and only the applied translation's record is refreshed

#### Scenario: Conflicting existing state

- **WHEN** pipeline state for that story-language already exists under a different story identity
- **THEN** applying the translation is refused with an explanation before any translation rows or state are written
