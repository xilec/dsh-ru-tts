## MODIFIED Requirements

### Requirement: Route authorization

Every route MUST rely on the WebServer's authentication admission, which
requires a valid browser credential by default, so a request from an
unauthenticated client is refused before the route handler runs.

#### Scenario: Unauthenticated request

- **WHEN** a request reaches a route without a valid browser credential
- **THEN** the WebServer answers with its admission status and the handler never
  touches the engine
