## ADDED Requirements

### Requirement: Intro and outro texts

The pipeline SHALL draft the intro and outro text of every tale and book episode in each language from that language's approved story text, and SHALL keep the draft as an editable file. Voice generation for an episode MUST NOT run until its intro and outro texts are approved by a named person; for a non-English language the approver SHALL be the language's native reviewer. An approval SHALL be bound to the exact approved text, so that any later edit requires a new approval.

#### Scenario: Draft and approve

- **WHEN** the operator runs the intro and outro step for an approved English tale, edits the draft and approves it with a name
- **THEN** the approval is recorded with the name, the time and the approved text's digest

#### Scenario: Voice before approval

- **WHEN** voice generation is requested for an episode whose intro and outro are not approved
- **THEN** the pipeline refuses and names the missing approval

#### Scenario: Edited after approval

- **WHEN** an approved outro is edited
- **THEN** its approval no longer applies and voice generation refuses until it is approved again

#### Scenario: Story text not approved

- **WHEN** intro and outro drafting is requested for a language version whose text is not approved
- **THEN** the pipeline refuses and names the missing approval
