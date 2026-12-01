## MODIFIED Requirements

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
