# platform-foundation Specification

## Purpose

The platform contract every other capability builds on: the site runs as a single Cloudflare Worker generated from the Next.js application, in isolated staging and production environments, with indexing blocked until the launch decision; pages are generated on request with caching and on-demand revalidation; the database evolves through versioned additive migrations; the deployable bundle fits a size budget enforced by automated checks that gate every deploy; a health endpoint reports liveness; and, until launch, sign-in is restricted to an allowlist.

## Requirements

### Requirement: Workers runtime

The application SHALL be deployed as one Cloudflare Worker built from the Next.js application using the Node.js runtime. Correct behaviour MUST NOT depend on the edge runtime or on request middleware.

#### Scenario: Deployed application responds

- **WHEN** the application is built and deployed to an environment
- **THEN** its pages and endpoints are served by a single Worker

#### Scenario: Edge runtime declared

- **WHEN** a source file declares the edge runtime
- **THEN** the automated checks fail

### Requirement: Isolated environments

Staging and production SHALL each have their own databases, storage buckets and secrets. An action in one environment MUST NOT read or change data in the other.

#### Scenario: Staging write

- **WHEN** a subscription row is written in staging
- **THEN** the production database is unchanged

#### Scenario: Staging secrets

- **WHEN** staging processes a payment webhook
- **THEN** it verifies it with the staging secret and only sandbox events are accepted

### Requirement: Indexing blocked until launch

Every response from a non-production environment SHALL instruct search engines not to index it. Production SHALL do the same until indexing is explicitly enabled by configuration.

#### Scenario: Staging page

- **WHEN** any page is requested from staging
- **THEN** the response carries a noindex directive and the robots policy disallows all crawling

#### Scenario: Production before launch

- **WHEN** a page is requested from production while indexing is not enabled
- **THEN** the response carries a noindex directive

### Requirement: On-request page generation with caching

Public content pages SHALL be generated from the database on their first request and served from cache afterwards. Content added to the database SHALL become reachable without a new deployment.

#### Scenario: First and second request

- **WHEN** a story page is requested twice
- **THEN** the first response is generated from the database and the second is served from cache

#### Scenario: Story added after deployment

- **WHEN** a published story is added to the database after the application was deployed
- **THEN** its page is served on first request without redeploying

#### Scenario: Unknown story

- **WHEN** a page is requested for a story that does not exist or is not published
- **THEN** the response is 404

### Requirement: On-demand revalidation

The system SHALL provide an authenticated endpoint that marks cached pages as stale by tag or path, so that the next request receives current content.

#### Scenario: Content changed and revalidated

- **WHEN** a story's text is changed in the database and revalidation is requested for it with a valid token
- **THEN** a subsequent request to the story page returns the changed text

#### Scenario: Missing or wrong token

- **WHEN** revalidation is requested without a valid token
- **THEN** the response is 401 and no cached page is affected

### Requirement: Versioned migrations

Database schema changes SHALL be made only through migration files committed to the repository, and SHALL be applied to an environment before the code that needs them is deployed there.

#### Scenario: Deploy with a pending migration

- **WHEN** a deployment to an environment is started while a committed migration has not been applied there
- **THEN** the migration is applied first, and the deployment stops if it fails

#### Scenario: Fresh environment

- **WHEN** all committed migrations are applied to an empty database
- **THEN** the resulting schema matches the schema the application expects

### Requirement: Bundle size budget

The build SHALL measure the compressed size of the Worker and SHALL fail when it exceeds 7 MiB.

#### Scenario: Within budget

- **WHEN** the compressed Worker is smaller than the budget
- **THEN** the size is reported and the check passes

#### Scenario: Over budget

- **WHEN** the compressed Worker exceeds the budget
- **THEN** the check fails and reports the size and the budget

### Requirement: Automated checks

Every pushed commit SHALL be checked automatically for type errors, lint errors, failing unit tests, a failing build and the bundle budget. A commit that fails any check MUST NOT be deployed by the automated pipeline.

#### Scenario: Failing unit test

- **WHEN** a commit with a failing unit test is pushed
- **THEN** the checks fail and no deployment is started

#### Scenario: Passing commit on the main branch

- **WHEN** a commit that passes all checks reaches the main branch
- **THEN** it is deployed to staging

### Requirement: Health endpoint

The system SHALL expose an endpoint that reports the deployed version and whether the database is reachable. It MUST NOT reveal secrets or configuration values.

#### Scenario: Healthy

- **WHEN** the health endpoint is requested and the database answers
- **THEN** the response is 200 with the version and a healthy status

#### Scenario: Database unreachable

- **WHEN** the health endpoint is requested and the database does not answer
- **THEN** the response is 503

### Requirement: Sign-in allowlist before launch

Until bot protection and rate limiting are in place, sign-in emails SHALL be sent only to addresses on a configured allowlist, and sign-in by other addresses SHALL be refused by every sign-in method.

#### Scenario: Address not on the allowlist

- **WHEN** a sign-in link is requested for an address that is not on the allowlist
- **THEN** no email is sent and the response does not reveal whether the address is allowed

#### Scenario: Allowlisted address

- **WHEN** a sign-in link is requested for an allowlisted address
- **THEN** the email is sent

#### Scenario: Google account not on the allowlist

- **WHEN** Google sign-in completes for an address that is not on the allowlist
- **THEN** no session is created
