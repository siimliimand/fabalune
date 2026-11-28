# content-pipeline Specification

## Purpose

Defines how a public-domain source becomes a published story: the ordered production steps, the points where a person must approve, and the guarantees that keep the process affordable and repeatable for a single operator.

## Requirements

### Requirement: Ordered steps with approvals

The pipeline SHALL produce a story through these steps in order: source, retelling, localization, speaker script, voice generation, mastering, automatic quality check, human sign-off, publication. Localization and audio steps MUST NOT run before the English master text is approved.

#### Scenario: Audio requested before approval

- **WHEN** voice generation is requested for a story whose English master is not approved
- **THEN** the pipeline refuses and names the missing approval

#### Scenario: Approved master

- **WHEN** the English master is approved
- **THEN** localization and speaker-script steps may run

### Requirement: Command-line operation

Every pipeline step SHALL be executable by the owner from the command line, without the admin interface.

#### Scenario: Producing a tale without the admin interface

- **WHEN** the owner runs the steps for a tale from the command line
- **THEN** the tale can be taken from source to publication

### Requirement: Resumable and idempotent steps

A pipeline step that is run again SHALL skip work that is already complete and whose inputs have not changed, and SHALL continue from the first incomplete item.

#### Scenario: Interrupted generation

- **WHEN** voice generation stops after 40 of 100 lines and is run again
- **THEN** only the remaining 60 lines are generated

### Requirement: No silent regeneration

Because generated speech is not deterministic, the pipeline MUST NOT regenerate existing audio unless regeneration is explicitly requested.

#### Scenario: Step re-run with existing audio

- **WHEN** a voice step is re-run for an episode whose segments already exist
- **THEN** the existing segments are kept and no generation cost is incurred

#### Scenario: Explicit redo

- **WHEN** regeneration of a specific line is explicitly requested
- **THEN** only that line is regenerated

### Requirement: Retry of transient failures

The pipeline SHALL retry a failed provider request up to three times. If it still fails, the item SHALL be marked as failed without discarding completed work.

#### Scenario: Provider error on one line

- **WHEN** generation of one line fails three times
- **THEN** that line is marked as failed, the other lines are kept, and the step can be resumed later

### Requirement: Cost tracking and limit

The pipeline SHALL record the cost of every paid provider request and SHALL refuse to start a batch whose estimated cost exceeds the configured limit.

#### Scenario: Batch over the limit

- **WHEN** a batch is estimated to cost more than the configured limit
- **THEN** the pipeline does not start it and reports the estimate and the limit

#### Scenario: Cost report

- **WHEN** the owner asks for pipeline status
- **THEN** the cost so far is reported per story and language

### Requirement: Text before audio

An approved text SHALL be publishable before its audio exists.

#### Scenario: Text ready, audio pending

- **WHEN** a language version's text is approved and its audio is not finished
- **THEN** the page can be published with the text, and the player appears once the audio is published

### Requirement: Cover approval

Every cover image SHALL be approved by a person against the catalog's trademark rules before it is published.

#### Scenario: Unapproved cover

- **WHEN** a story's cover has no recorded approval
- **THEN** the cover is not published

### Requirement: Publication effects

Publishing a language version SHALL make its page visible, refresh the cached page, and add it to that language's sitemap. Publishing a free tale's audio SHALL also add it to that language's podcast feed.

#### Scenario: Tale published

- **WHEN** a tale with audio is published in English
- **THEN** its page is live with current content, it is listed in the English sitemap, and it appears in the English podcast feed

### Requirement: Pipeline status report

The pipeline SHALL report, for every story and language in progress, the furthest incomplete step, what blocks that step from proceeding — such as a missing approval, a failed item or an unmet gate — and the cost recorded so far for that story and language.

#### Scenario: Blocked by sign-off

- **WHEN** the owner asks for pipeline status while an episode waits for its audio sign-off
- **THEN** the report names the story and language, the step that is waiting, the missing sign-off, and the cost so far

#### Scenario: Nothing in progress

- **WHEN** the owner asks for pipeline status while no story is in progress
- **THEN** the report says so and lists no waiting work and no costs
