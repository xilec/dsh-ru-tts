# Audio cache

## MODIFIED Requirements

### Requirement: Cache key

A take's key MUST hash the raw request text and the settings that change the
spoken audio: engine identity, effective voice, model id, the declared markup
form and budget (`format`, `budget`), the reply clamp (`maxChars`), the
reading modes, the dictionary and the bundle identity. A change to any of them
MUST yield a different key, and the fingerprint schema version MUST be bumped
when a field is added.
