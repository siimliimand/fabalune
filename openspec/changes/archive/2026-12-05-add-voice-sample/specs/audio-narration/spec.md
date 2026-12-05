## ADDED Requirements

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
