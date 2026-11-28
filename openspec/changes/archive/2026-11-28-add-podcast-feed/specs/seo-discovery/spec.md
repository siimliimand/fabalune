## ADDED Requirements

### Requirement: Feed addresses

Each enabled language SHALL expose its podcast feed at a stable address derived from that language prefix, and the feed SHALL be readable without authentication. A language that is not enabled SHALL have no feed address.

#### Scenario: Directory fetch

- **WHEN** a podcast directory fetches the English feed address
- **THEN** it receives the English feed without authentication

#### Scenario: Disabled language

- **WHEN** any client requests the feed address of a language that is not enabled
- **THEN** the response is 404
