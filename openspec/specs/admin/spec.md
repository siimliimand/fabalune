# admin Specification

## Purpose

Defines the administration interface that replaces command-line operation once the product earns it: who may do what, how reviewers in other languages approve content, and how audio is corrected without redoing whole episodes.

## Requirements

### Requirement: Roles

The system SHALL have three administrative roles: owner, with access to everything; editor, with access to content but not to settings; and reviewer, limited to reading, listening to, commenting on and approving content in one assigned language.

#### Scenario: Reviewer opens another language

- **WHEN** a reviewer assigned to Finnish tries to open German content for review
- **THEN** access is refused

#### Scenario: Editor opens settings

- **WHEN** an editor tries to change a site setting
- **THEN** access is refused

### Requirement: Review queue

The system SHALL present each reviewer with the items awaiting review in their language. A reviewer SHALL be able to read the text while listening to the audio, leave comments on specific passages, and approve or return the item.

#### Scenario: Item approved

- **WHEN** a reviewer approves a language version
- **THEN** the approval is recorded with the reviewer's identity and the time, and the item leaves the queue

#### Scenario: Item returned

- **WHEN** a reviewer returns an item with comments
- **THEN** the item is marked as needing changes and the comments are visible to the editor

### Requirement: Script editing and per-line regeneration

An owner or editor SHALL be able to edit an episode's speaker script and regenerate the audio of a single line, after which the episode is re-merged.

#### Scenario: One mispronounced line

- **WHEN** an editor corrects one line and regenerates it
- **THEN** only that line's audio is generated again and the episode is re-merged with it

### Requirement: Per-language publishing

An owner or editor SHALL be able to publish or unpublish each language version of a story independently.

#### Scenario: Unpublish one language

- **WHEN** an editor unpublishes the Dutch version of a story
- **THEN** the Dutch page is no longer reachable and the other language versions are unaffected

### Requirement: Job status and cost

The administration interface SHALL show the status of pipeline jobs and their recorded cost.

#### Scenario: Generation in progress

- **WHEN** an owner opens the jobs view while audio is being generated
- **THEN** the job's progress, any failed items and the cost so far are shown
