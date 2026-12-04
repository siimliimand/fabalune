# accounts Specification

## Purpose

Defines user accounts. Accounts belong to adults, exist to remember favorites and listening position and to hold a subscription, and collect as little personal data as possible. Nothing about a child is ever stored.

## Requirements

### Requirement: Adult accounts without child data

Accounts SHALL be for adults. The system MUST NOT offer child profiles and MUST NOT ask for or store a child's name, age or other personal data.

#### Scenario: Account creation

- **WHEN** a person creates an account
- **THEN** only the adult's email address and, if provided by the sign-in method, name are stored

### Requirement: Passwordless sign-in

The system SHALL offer sign-in by an emailed link and by Google account. It MUST NOT require a password.

#### Scenario: Email link

- **WHEN** a person enters an email address and opens the link sent to it
- **THEN** the person is signed in, and an account is created if none existed

#### Scenario: Google sign-in

- **WHEN** a person completes Google sign-in
- **THEN** the person is signed in to the account for that email address

### Requirement: Single-use, expiring links

A sign-in link SHALL work once and SHALL expire a short time after it is sent.

#### Scenario: Link reused

- **WHEN** a sign-in link is opened a second time
- **THEN** sign-in is refused

#### Scenario: Link expired

- **WHEN** a sign-in link is opened after its expiry time
- **THEN** sign-in is refused and a new link can be requested

### Requirement: Abuse protection

Sign-up and sign-in forms SHALL be protected by a bot challenge, and sign-in endpoints SHALL be rate limited.

#### Scenario: Automated sign-in attempts

- **WHEN** a client submits sign-in requests far above the normal rate
- **THEN** further requests are refused until the rate falls

#### Scenario: Missing challenge

- **WHEN** a sign-in form is submitted without a valid bot-challenge result
- **THEN** no email is sent

### Requirement: Revocable sessions

Sessions SHALL be held on the server so that signing out ends the session immediately.

#### Scenario: Sign out

- **WHEN** a signed-in user signs out
- **THEN** the session can no longer be used to access account features or paid audio

### Requirement: Favorites

A signed-in user SHALL be able to mark and unmark stories as favorites and see the list in the account area.

#### Scenario: Favorite added

- **WHEN** a signed-in user marks a story as a favorite
- **THEN** the story appears in the user's favorites on every device

### Requirement: Opt-in email

The system SHALL send the weekly new-story email only to users who opted in, and every such email SHALL carry an unsubscribe link that works without a session: in one click from mailbox clients, and in the browser only after the recipient confirms on an interstitial page.

#### Scenario: User did not opt in

- **WHEN** the weekly email is sent
- **THEN** users who did not opt in receive nothing

#### Scenario: Browser unsubscribe confirms first

- **WHEN** a recipient follows the unsubscribe link in a browser
- **THEN** a confirmation page is shown and the weekly email preference is turned off only after they confirm

#### Scenario: Mailbox one-click unsubscribe

- **WHEN** a mailbox client performs the RFC 8058 one-click unsubscribe
- **THEN** the weekly email preference is turned off with no confirmation step

#### Scenario: Unknown recipient

- **WHEN** an unsubscribe token is valid but the account no longer exists
- **THEN** nothing is written and the flow answers success

### Requirement: Account deletion

A user SHALL be able to delete the account. Deletion SHALL remove the user's personal data, favorites and listening positions. Deletion SHALL require that the user signed in recently; otherwise the user SHALL be asked to sign in again before deletion proceeds.

#### Scenario: Account deleted

- **WHEN** a user who signed in recently confirms account deletion
- **THEN** the user's personal data, favorites and listening positions are removed and the user is signed out

#### Scenario: Stale session

- **WHEN** a user whose sign-in is not recent confirms account deletion
- **THEN** nothing is deleted and the user is asked to sign in again

#### Scenario: Deletion with an active subscription

- **WHEN** a user with an active subscription asks to delete the account
- **THEN** the user is told to cancel the subscription first or that deletion will cancel it

### Requirement: Account area

The system SHALL provide an account area for each enabled language at a stable address under that language prefix, where a signed-in user sees their favorites and can sign out and delete the account, and where a signed-out visitor is asked to sign in.

#### Scenario: Signed-in user opens the account area

- **WHEN** a signed-in user opens the account area
- **THEN** their favorites are listed and sign-out and account deletion are reachable

#### Scenario: Signed-out visitor opens the account area

- **WHEN** a visitor without a session opens the account area
- **THEN** they are asked to sign in, with no account data shown

### Requirement: Weekly digest

The system SHALL send each opted-in user at most one digest email per weekly run, featuring the stories newly published since that user's last digest (or since they opted in), and SHALL send no digest to a user with no new stories since then.

#### Scenario: New stories this week

- **WHEN** the weekly run finds stories published since a user's last digest
- **THEN** the user receives one email featuring up to three of them, each linking to its public page

#### Scenario: Nothing new

- **WHEN** no story has been published since a user's last digest
- **THEN** the user receives no email, and the next digest they receive covers everything published since their last one
