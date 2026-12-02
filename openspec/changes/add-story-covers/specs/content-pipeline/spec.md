## ADDED Requirements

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

## MODIFIED Requirements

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
