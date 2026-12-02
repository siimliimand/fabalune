## MODIFIED Requirements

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
