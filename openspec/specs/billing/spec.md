# billing Specification

## Purpose

Defines how subscriptions are sold and kept in sync with the payment provider. The provider acts as merchant of record and is the source of truth for payment state; the application's job is to mirror that state correctly and safely. The provider and the price points are not fixed by this specification.

## Requirements

### Requirement: Merchant of record

Subscriptions SHALL be sold through a merchant-of-record provider that collects tax and issues invoices. The application MUST NOT handle card data.

#### Scenario: Checkout

- **WHEN** a user starts a subscription purchase
- **THEN** payment details are entered in the provider's checkout and never reach the application

### Requirement: Server-decided prices

The price and plan of a checkout SHALL be determined by the server from a plan identifier. The client MUST NOT be able to set or alter an amount.

#### Scenario: Tampered request

- **WHEN** a checkout request contains an amount or a plan identifier the server does not recognize
- **THEN** the request is refused

### Requirement: Authentic webhooks

The system SHALL verify the provider's signature on every webhook against the unmodified request body, and SHALL reject requests that fail verification without changing any state.

#### Scenario: Valid signature

- **WHEN** a webhook arrives with a valid signature
- **THEN** it is accepted for processing

#### Scenario: Invalid signature

- **WHEN** a webhook arrives with a missing or invalid signature
- **THEN** it is rejected and no subscription is changed

### Requirement: Idempotent processing

The system SHALL record the provider's identifier for every processed event and SHALL process each event at most once.

#### Scenario: Duplicate delivery

- **WHEN** an event that was already processed is delivered again
- **THEN** the system acknowledges it and changes nothing

### Requirement: Out-of-order events

The system SHALL apply a subscription event only if it occurred later than the last event applied to that subscription.

#### Scenario: Older event arrives late

- **WHEN** an event arrives whose occurrence time is earlier than the subscription's last applied event
- **THEN** the event is recorded and the subscription state is not changed

### Requirement: Entitlement from subscription state

A user SHALL be entitled to paid audio while the user's subscription is active and its paid period has not ended. One function SHALL decide entitlement for every feature that depends on it.

#### Scenario: Active subscription

- **WHEN** a user's subscription is active and within its paid period
- **THEN** the user is entitled

#### Scenario: Cancelled before period end

- **WHEN** a user cancels and the paid period has not ended
- **THEN** the user remains entitled until the period ends

#### Scenario: Refund

- **WHEN** the provider reports that a subscription payment was fully refunded
- **THEN** entitlement ends

### Requirement: Failed renewals

A failed renewal payment MUST NOT end entitlement while the provider is still retrying. Entitlement SHALL end when the provider reports the subscription as cancelled or paused.

#### Scenario: Retry in progress

- **WHEN** a renewal payment fails and the provider schedules a retry
- **THEN** the user remains entitled

#### Scenario: Retries exhausted

- **WHEN** the provider reports the subscription as cancelled after failed retries
- **THEN** entitlement ends

### Requirement: Self-service management

A subscriber SHALL be able to cancel the subscription and update the payment method from the account area without contacting support.

#### Scenario: Cancel from the account area

- **WHEN** a subscriber chooses to cancel in the account area
- **THEN** the subscription is set to end at the close of the paid period and the account area shows that date

### Requirement: Event record

The system SHALL keep every received payment event with its time of receipt so that subscription history can be reconstructed.

#### Scenario: Dispute investigation

- **WHEN** the owner reviews a subscription
- **THEN** the sequence of received events for it is available
