## ADDED Requirements

### Requirement: Weekly digest

The system SHALL send each opted-in user at most one digest email per weekly run, featuring the stories newly published since that user's last digest (or since they opted in), and SHALL send no digest to a user with no new stories since then.

#### Scenario: New stories this week

- **WHEN** the weekly run finds stories published since a user's last digest
- **THEN** the user receives one email featuring up to three of them, each linking to its public page

#### Scenario: Nothing new

- **WHEN** no story has been published since a user's last digest
- **THEN** the user receives no email, and the next digest they receive covers everything published since their last one
