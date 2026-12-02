## MODIFIED Requirements

### Requirement: Indexing blocked until launch

Every response from a non-production environment SHALL instruct search engines not to index it. Production SHALL do the same until indexing is explicitly enabled by configuration. Once production has been launched, every deployment path to production SHALL keep indexing enabled, and a deployment that would serve a launched production with indexing disabled SHALL fail.

#### Scenario: Staging page

- **WHEN** any page is requested from staging
- **THEN** the response carries a noindex directive and the robots policy disallows all crawling

#### Scenario: Production before launch

- **WHEN** a page is requested from production while indexing is not enabled
- **THEN** the response carries a noindex directive

#### Scenario: Automated deploy after launch

- **WHEN** production has been launched and is deployed through the automated workflow
- **THEN** the deployed robots policy allows crawling, or the workflow fails

### Requirement: On-demand revalidation

The system SHALL provide an authenticated endpoint that marks cached pages as stale by tag or path, so that the next request receives current content. The request SHALL be able to ask for immediate expiry, in which case no later request receives the previously cached page.

#### Scenario: Content changed and revalidated

- **WHEN** a story's text is changed in the database and revalidation is requested for it with a valid token
- **THEN** a subsequent request to the story page returns the changed text

#### Scenario: Takedown with immediate expiry

- **WHEN** a story is unpublished and revalidation with immediate expiry is requested for it with a valid token
- **THEN** the very next request to the story page does not receive the previously cached page

#### Scenario: Missing or wrong token

- **WHEN** revalidation is requested without a valid token
- **THEN** the response is 401 and no cached page is affected

### Requirement: Health endpoint

The system SHALL expose an endpoint that reports the deployed version, whether the database is reachable and whether each scheduled job has completed within its expected interval. It MUST NOT reveal secrets or configuration values, and its responses MUST NOT be cached.

#### Scenario: Healthy

- **WHEN** the health endpoint is requested and the database answers and every scheduled job ran within its interval
- **THEN** the response is 200 with the version and a healthy status and is marked not cacheable

#### Scenario: Database unreachable

- **WHEN** the health endpoint is requested and the database does not answer
- **THEN** the response is 503

#### Scenario: Stale scheduled job

- **WHEN** a scheduled job has not completed within its expected interval
- **THEN** the response is 503 and names the stale job
