# privacy-security Specification

## Purpose

Defines the privacy and security rules that apply across the whole product. The audience is families with young children, so the site collects the minimum, shares nothing with advertisers, and protects paid content, accounts and administration.

## Requirements

### Requirement: No third-party tracking or advertising

Pages MUST NOT load third-party advertising, tracking or social-media scripts.

#### Scenario: Story page network requests

- **WHEN** a story page is loaded
- **THEN** no request is made to an advertising or third-party tracking service

### Requirement: No persistent identifiers without consent

The system MUST NOT store a persistent identifier for a visitor without an account unless the visitor has consented. Storing the listening position on the device, as a function the visitor asked for, is permitted.

#### Scenario: First visit

- **WHEN** a visitor without an account browses and listens
- **THEN** no cookie or stored value identifies the visitor to the server on a later visit

### Requirement: No child data

The system MUST NOT collect, request or store personal data about children.

#### Scenario: Forms

- **WHEN** any form on the site is reviewed
- **THEN** none asks for a child's name, age, photo or voice

### Requirement: Security headers

Every response SHALL carry transport-security, content-type, referrer and framing protections and a content security policy. On cacheable public pages the content security policy MUST NOT rely on per-request nonces.

#### Scenario: Public page headers

- **WHEN** a public story page is served
- **THEN** the response includes the security headers and a content security policy without a nonce

#### Scenario: Framing attempt

- **WHEN** another site tries to embed a Fabaluna page in a frame
- **THEN** the browser refuses to display it

### Requirement: Doubly protected administration

Administrative pages and actions SHALL require both an access gate in front of the application and a role check inside it.

#### Scenario: Signed-in user without an admin role

- **WHEN** a user who passes the access gate but has no admin role requests an administrative page
- **THEN** access is refused

#### Scenario: Request bypassing the gate

- **WHEN** a request reaches an administrative action without having passed the access gate
- **THEN** access is refused

### Requirement: Secret handling

Secrets MUST NOT be committed to the repository or included in code sent to browsers.

#### Scenario: Repository scan

- **WHEN** the repository and the client bundles are scanned
- **THEN** no provider key, signing secret or token is found

### Requirement: Audit log

The system SHALL record administrative actions with the acting user, the action, the affected item and the time.

#### Scenario: Story published by an editor

- **WHEN** an editor publishes a language version
- **THEN** the audit log shows who published what and when

### Requirement: Personal data location

Personal data SHALL be stored in the European Union where the platform offers that choice.

#### Scenario: Account data

- **WHEN** an account is created
- **THEN** its data is stored in a database restricted to the European Union
