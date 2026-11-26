# audio-delivery Specification

## Purpose

Defines how audio files reach listeners. Free audio is delivered as cheaply and quickly as possible; paid audio is delivered only by the application after it has confirmed the listener's entitlement, and in a way that works for locked-screen playback on phones.

## Requirements

### Requirement: Public delivery of free audio

Free audio SHALL be served from publicly cacheable addresses that require no authentication and carry long-lived cache headers.

#### Scenario: Free tale requested

- **WHEN** any client requests the audio file of a published tale
- **THEN** the file is served without authentication and may be cached by browsers and the content delivery network

### Requirement: Entitlement-checked delivery of paid audio

Paid audio SHALL be served only by an application endpoint that verifies, on every request, that the requester is signed in and entitled.

#### Scenario: No session

- **WHEN** a request for paid audio carries no valid session
- **THEN** the endpoint responds 401 and sends no audio

#### Scenario: Signed in without a subscription

- **WHEN** a signed-in user without an active subscription requests paid audio
- **THEN** the endpoint responds 403 and sends no audio

#### Scenario: Entitled subscriber

- **WHEN** a signed-in user with an active subscription requests paid audio
- **THEN** the audio is served

#### Scenario: Free chapter requested through the endpoint

- **WHEN** the endpoint is asked for the audio of a free chapter
- **THEN** it redirects to the public address of that file

### Requirement: Private storage

Paid audio, masters, segments and scripts SHALL be stored where no public address can reach them. The only route to paid audio SHALL be the entitlement-checked endpoint.

#### Scenario: Direct storage access

- **WHEN** a client attempts to fetch a paid file by any address other than the entitlement-checked endpoint
- **THEN** no such address exists or the request is denied

### Requirement: Byte-range requests

The paid audio endpoint SHALL support byte-range requests, answering with status 206 and the correct content range, and SHALL answer HEAD requests, so that players can seek and phones can play with the screen locked.

#### Scenario: Seek to the middle

- **WHEN** an entitled client requests a byte range from the middle of a file
- **THEN** the endpoint responds 206 with exactly that range and its content-range header

#### Scenario: Unsatisfiable range

- **WHEN** a client requests a range beyond the end of the file
- **THEN** the endpoint responds 416

### Requirement: Private caching of paid audio

Responses containing paid audio MUST be marked private so that shared caches do not store them.

#### Scenario: Paid response headers

- **WHEN** paid audio is served
- **THEN** the response's cache directive is private

### Requirement: Rate limiting

The paid audio endpoint SHALL limit the request rate per user and respond 429 when the limit is exceeded.

#### Scenario: Excessive requests

- **WHEN** one account requests paid audio far faster than normal listening requires
- **THEN** further requests receive 429 until the rate falls

### Requirement: Portable file format

Published audio SHALL be delivered as MP3 files that podcast applications and consumer audio players accept.

#### Scenario: Episode in a podcast application

- **WHEN** a free tale's audio is fetched by a podcast application
- **THEN** it plays without conversion
