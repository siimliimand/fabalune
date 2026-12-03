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

#### Scenario: Explicit redo in dialogue mode

- **WHEN** regeneration is explicitly requested for an episode whose completed mode is dialogue
- **THEN** that episode's dialogue segment(s) are regenerated and no other episode's audio is touched

#### Scenario: Explicit line redo

- **WHEN** a single script line's regeneration is explicitly requested in line-by-line mode
- **THEN** only that line's segment is regenerated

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

Every cover image, of a story, a book or a book episode, SHALL be approved by a named person against the story's trademark checklist before it is published. The approval SHALL record the approver's name, the time and the exact image approved, together with a short description of the image in the cover's language for use as its alternative text. An approval SHALL apply only to the image it was given for: a regenerated image MUST be approved again before it replaces the published one.

#### Scenario: Unapproved cover

- **WHEN** a story's cover has no recorded approval
- **THEN** the cover is not published

#### Scenario: Regenerated after approval

- **WHEN** an approved cover is regenerated
- **THEN** the previously approved cover stays published until the new image is approved

#### Scenario: Approval without alternative text

- **WHEN** an approval is recorded with no alternative text for the cover's language
- **THEN** the approval is refused and names the missing text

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

### Requirement: Cover production

The pipeline SHALL produce a square cover image for each language version of a story through a cover step the owner runs from the command line. The cover step MAY run only once that language's text is approved, SHALL run independently of the audio steps, and MUST NOT be a precondition for publishing the language version's text or audio. The cover SHALL show the story's title in that language, spelled exactly as published, and the author line "fabaluna.com", and no other text. The cover SHALL follow the style assigned to the story, and the pipeline SHALL record which style and style version each cover was made with. Generation cost SHALL be recorded and counted toward the story's cost limit like every other provider call, and an existing cover image MUST NOT be regenerated unless regeneration is explicitly requested.

#### Scenario: Cover requested before the text is approved

- **WHEN** the cover step is run for a language whose text is not approved
- **THEN** the pipeline refuses and names the missing approval

#### Scenario: Title misspelled in the generated image

- **WHEN** the title read back from a generated image differs from the published title
- **THEN** the image is not offered for approval, the pipeline retries up to a configured limit, and when the retries are exhausted it produces the cover with the title and author line set by the pipeline itself so the spelling is exact

#### Scenario: Story without a cover

- **WHEN** a language version is published and has no approved cover
- **THEN** the publication succeeds and the status report lists the cover as pending

#### Scenario: Re-run with an existing cover

- **WHEN** the cover step is re-run for a language that already has a generated cover and no regeneration is requested
- **THEN** the existing cover is kept and no generation cost is incurred

#### Scenario: Style changed after approval

- **WHEN** a story's style receives a new version after its covers were approved
- **THEN** the approved covers stay published unchanged until a regeneration is explicitly requested

### Requirement: Cover visual brief

Before any cover of a story is generated, the pipeline SHALL produce one English visual brief for the story from its approved master text, describing the main characters' appearance, the setting, the key objects, the scene to show and the mood. For a book, the brief SHALL additionally describe one scene per episode, taken from that episode's text, while the characters, setting and style stay those of the book. The brief SHALL be readable and editable by the owner before use, and SHALL be reused for every language's covers of that story so that the characters look the same in every language and every episode.

#### Scenario: Second language cover

- **WHEN** a cover is generated for a second language of a story that already has a brief
- **THEN** the existing brief is used and no new brief is produced

#### Scenario: Owner edits the brief

- **WHEN** the owner edits the brief
- **THEN** covers generated afterwards use the edited brief, and covers already generated are not regenerated unless that is explicitly requested

#### Scenario: Book episodes share characters

- **WHEN** covers are generated for two episodes of the same book
- **THEN** both use the book's character and setting descriptions, each with its own episode scene

### Requirement: Episode covers

Every episode of a book SHALL be able to have its own cover for each language, produced, checked and approved under the same rules as a story cover. An episode cover SHALL show the book's title, the episode's title in that language, both spelled exactly as published, and the author line "fabaluna.com", and no other text. It SHALL use the book's style. The book itself SHALL also have its own cover. An episode cover MUST NOT be a precondition for publishing the episode.

#### Scenario: Episode cover generated

- **WHEN** the cover step is run for episode 3 of a book in German
- **THEN** the cover shows the book's German title, episode 3's German title and "fabaluna.com", in the book's style

#### Scenario: Episode title misspelled

- **WHEN** either the book title or the episode title read back from a generated episode cover differs from the published text
- **THEN** the image is handled as a misspelled title under the cover production rules

#### Scenario: Episode without its own cover

- **WHEN** an episode is published and has no approved episode cover
- **THEN** the publication succeeds and the status report lists that episode's cover as pending

### Requirement: Trademark checklist

Each story SHALL have a trademark checklist naming the designs its cover must not imitate: character appearances, costumes, colour schemes and signature poses from known adaptations. The checklist SHALL be given to the cover generation and SHALL be the list the approver checks the cover against. A story without its own checklist SHALL use the generic rules (no imitation of any studio, brand, illustrator or adaptation) and the status report SHALL warn that the story-specific checklist is missing.

#### Scenario: Story with a famous film adaptation

- **WHEN** a cover is generated for a story whose checklist lists a film adaptation's character designs
- **THEN** those designs are passed to the generation as prohibited, and the approval step shows the same list to the approver

#### Scenario: Missing checklist

- **WHEN** the cover step runs for a story without a story-specific checklist
- **THEN** the generic rules are applied and the status report warns that the checklist is missing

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
