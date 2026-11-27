## ADDED Requirements

### Requirement: Pipeline status report

The pipeline SHALL report, for every story and language in progress, the furthest incomplete step, what blocks that step from proceeding — such as a missing approval, a failed item or an unmet gate — and the cost recorded so far for that story and language.

#### Scenario: Blocked by sign-off

- **WHEN** the owner asks for pipeline status while an episode waits for its audio sign-off
- **THEN** the report names the story and language, the step that is waiting, the missing sign-off, and the cost so far

#### Scenario: Nothing in progress

- **WHEN** the owner asks for pipeline status while no story is in progress
- **THEN** the report says so and lists no waiting work and no costs
