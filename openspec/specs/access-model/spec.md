# access-model Specification

## Purpose

Defines what is free and what requires a subscription. Reading is always free, short tales are free to hear, and chapter books are the paid product after their free opening. Prices and plans are deliberately not part of this specification.

## Requirements

### Requirement: Free reading

The full text of every published tale and every book episode SHALL be readable by anyone without an account.

#### Scenario: Anonymous visitor reads a later episode

- **WHEN** a visitor without an account opens episode 9 of a book
- **THEN** the full text of the episode is shown

### Requirement: Free tale audio

The audio of every published tale SHALL be playable by anyone without an account.

#### Scenario: Anonymous visitor plays a tale

- **WHEN** a visitor without an account presses play on a tale
- **THEN** the audio plays

### Requirement: Free opening chapters

Each book SHALL have a configurable number of free chapters, one by default, whose audio is playable by anyone. The audio of all later chapters SHALL require an active subscription.

#### Scenario: First chapter

- **WHEN** a visitor without an account plays chapter 1 of a book with the default setting
- **THEN** the audio plays

#### Scenario: Later chapter without a subscription

- **WHEN** a visitor without an active subscription tries to play chapter 2 of that book
- **THEN** the audio does not play and a subscription offer is shown

#### Scenario: Book with three free chapters

- **WHEN** a book is configured with three free chapters
- **THEN** chapters 1 to 3 play for anyone and chapter 4 requires a subscription

### Requirement: One subscription for everything

An active subscription SHALL give access to the audio of every paid episode in every available language, including books published after the subscription started.

#### Scenario: New book published

- **WHEN** a new book is published while a user has an active subscription
- **THEN** the user can play all of its episodes without further payment

#### Scenario: Second language

- **WHEN** a subscriber switches the site to another available language
- **THEN** paid episodes in that language play

### Requirement: Locked episode presentation

A paid episode viewed without entitlement SHALL still show its text and its place in the book, with the player locked and a clear subscription offer. It MUST NOT be presented as missing.

#### Scenario: Locked episode page

- **WHEN** a visitor without a subscription opens a paid episode
- **THEN** the page shows the episode text, a locked player and the subscription offer

### Requirement: Subscriber downloads

Subscribers SHALL be able to download paid and free episodes as MP3 files for offline listening and for use on their own audio players.

#### Scenario: Subscriber downloads an episode

- **WHEN** a subscriber requests the download of a paid episode
- **THEN** the MP3 file is delivered

#### Scenario: Non-subscriber requests a paid download

- **WHEN** a user without an active subscription requests the download of a paid episode
- **THEN** the request is refused

### Requirement: Free account features

The sleep timer SHALL be available without an account. Favorites and resuming across devices SHALL be available with a free account and MUST NOT require a subscription.

#### Scenario: Free account saves a favorite

- **WHEN** a signed-in user without a subscription marks a story as a favorite
- **THEN** the favorite is saved
