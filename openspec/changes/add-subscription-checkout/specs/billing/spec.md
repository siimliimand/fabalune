## ADDED Requirements

### Requirement: Plan selection

The system SHALL offer subscriptions through a server-configured plan catalog with the yearly plan presented as the default, and SHALL refuse to start a checkout for a plan whose provider price is not configured.

#### Scenario: Yearly plan default

- **WHEN** the plans are shown to a visitor
- **THEN** the yearly plan is presented as the default choice, with the monthly plan available alongside it

#### Scenario: Plan price not configured

- **WHEN** a checkout is requested for a plan whose provider price is not configured in the environment
- **THEN** the request is refused, nothing is created at the provider, and the failure is observable

### Requirement: Checkout handoff

A checkout SHALL be started only by a signed-in user, SHALL carry that user's identity attached by the server in a place the client cannot alter, and SHALL NOT grant paid access before the provider's confirmation event arrives.

#### Scenario: Signed-out start

- **WHEN** a visitor without a session requests a checkout
- **THEN** the request is refused and the response does not create anything at the provider

#### Scenario: Identity linked by the server

- **WHEN** the server creates the checkout for a signed-in user
- **THEN** the user's identifier travels to the provider in checkout metadata the client cannot alter, so the provider's events link back to the account

#### Scenario: Return before confirmation

- **WHEN** the user returns from the provider's checkout before the confirmation event has been processed
- **THEN** paid access remains locked and the page states that confirmation is pending rather than showing an error or an unlocked player

## Implementation Notes

- The 9 baseline `billing` requirements are implemented by this change and take no delta: "Merchant of record", "Server-decided prices", "Authentic webhooks" and "Idempotent processing" and "Out-of-order events" and "Event record" are already satisfied by the Stage 0 webhook pipeline (this change completes "Event record" for schema-rejected deliveries via the dead-letter record); "Entitlement from subscription state", "Failed renewals" and "Self-service management" ship with the checkout, refund and portal work here.
