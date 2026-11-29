## REMOVED Requirements

### Requirement: Sign-in allowlist before launch

**Removed by `launch-free-mvp`:** the requirement's premise — no bot protection or rate limiting — was satisfied by `add-free-accounts` (server-side Turnstile on the send paths plus the per-IP rate limiting binding). Sign-in behaviour from launch onward is pinned by "Open sign-in at launch" below.

## ADDED Requirements

### Requirement: Open sign-in at launch

Once bot protection and rate limiting are in place, sign-in SHALL be open to every address: the address allowlist SHALL be enforced only while its secret is configured, and the protections SHALL stay in force regardless.

#### Scenario: Open sign-up

- **WHEN** no allowlist secret is configured and a magic link is requested for any address
- **THEN** the email is sent and the response does not reveal account state

#### Scenario: Open Google sign-in

- **WHEN** Google sign-in completes for any address while no allowlist secret is configured
- **THEN** the user and session are created normally

#### Scenario: Allowlist still honoured where configured

- **WHEN** an allowlist secret IS configured, as on staging
- **THEN** only addresses on the list may sign in, by every method, exactly as before

#### Scenario: Protections unchanged

- **WHEN** sign-in is used anywhere
- **THEN** the Turnstile challenge on the send paths and the per-IP rate limit remain in force

### Requirement: Scheduled database export

The system SHALL export the whole application database to the backups bucket on a schedule under an environment-prefixed key, SHALL keep a bounded history of exports, and SHALL treat an export failure as non-fatal to the application.

#### Scenario: Scheduled export lands

- **WHEN** the backup schedule fires
- **THEN** one export containing every application table is written to the backups bucket under that environment's prefix

#### Scenario: Bounded history

- **WHEN** more exports exist for an environment than the retention keeps
- **THEN** the oldest are deleted from the backups bucket and nothing else is touched

#### Scenario: Failed export

- **WHEN** the export fails
- **THEN** the failure is logged, no application data changes, and the next scheduled run proceeds

### Requirement: Launch monitoring

The system SHALL record a heartbeat for every scheduled job run, observable without the Cloudflare dashboard, and SHALL include the cookieless Web Analytics beacon on pages only while its token is configured — with no other client-side tracking.

#### Scenario: Heartbeat per scheduled job

- **WHEN** any scheduled job finishes
- **THEN** the job, the day, the outcome and the finish time are recorded once per job and day

#### Scenario: Analytics token configured

- **WHEN** a page renders while the analytics token is configured
- **THEN** the page includes the cookieless Web Analytics beacon and no other tracking

#### Scenario: Analytics token absent

- **WHEN** the analytics token is not configured
- **THEN** no beacon appears on any page
