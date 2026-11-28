## ADDED Requirements

### Requirement: Account area

The system SHALL provide an account area for each enabled language at a stable address under that language prefix, where a signed-in user sees their favorites and can sign out and delete the account, and where a signed-out visitor is asked to sign in.

#### Scenario: Signed-in user opens the account area

- **WHEN** a signed-in user opens the account area
- **THEN** their favorites are listed and sign-out and account deletion are reachable

#### Scenario: Signed-out visitor opens the account area

- **WHEN** a visitor without a session opens the account area
- **THEN** they are asked to sign in, with no account data shown
