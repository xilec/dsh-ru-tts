# local-engine-synthesis Specification (delta)

## MODIFIED Requirements

### Requirement: Text preparation before synthesis

The Host MUST strip presentation Markdown from reply text by default, MUST clamp
a reply to `maxChars` (speaking the opening rather than refusing), and MUST
reject text that normalizes to nothing with `bad-request` before contacting the
sidecar.

A synthesis request MAY declare its text `format` and its `budget`. `format` MUST
be `markdown` (the default) or `text`: with `text` the Host MUST NOT apply the
Markdown reductions and MUST pass the text through unchanged, so characters such
as `#`, `*` or `|` reach the sidecar as written. `budget` MUST be `reply` (the
default) or `document`: with `document` the Host MUST clamp to
`DOCUMENT_MAX_CHARS`, which is 200 000 characters, instead of `maxChars`, so a
whole document is spoken rather than its opening. Both budgets MUST cut at a
sentence boundary when one lies in the second half of the budget, and both MUST
still reject text that normalizes to nothing.

#### Scenario: Markdown is not spoken

- **WHEN** the text is `# Привет\n\n**мир**`
- **THEN** the sidecar receives `Привет\nмир`

#### Scenario: Empty speech is refused

- **WHEN** the text normalizes to whitespace only
- **THEN** the request fails with `bad-request` and the sidecar is not called

#### Scenario: Plain text is not reduced

- **WHEN** the request carries `{"text":"# Привет","format":"text"}`
- **THEN** the sidecar receives `# Привет` with its characters unchanged

#### Scenario: A document read exceeds the reply budget

- **WHEN** a 100 000-character text is requested with `budget: document` and
  `maxChars` is 4000
- **THEN** the sidecar receives the whole text instead of its first 4000
  characters

#### Scenario: A document read is still clamped at its own budget

- **WHEN** a text longer than 200 000 characters is requested with
  `budget: document`
- **THEN** the sidecar receives a prefix of at most 200 000 characters ending at
  a sentence boundary near the budget

### Requirement: Synthesis route

`POST /api/ru-tts/synthesize` MUST accept a JSON object with a non-empty string
`text`, an optional `voice`, an optional `model` (the LLM model that produced the
answer), an optional `format` (`markdown` or `text`, default `markdown`) and an
optional `budget` (`reply` or `document`, default `reply`), and MUST answer `200`
with `content-type: audio/wav` and a complete WAV. Bad requests MUST answer
`400`; engine configuration failures (`not-configured`, `bundle-missing`,
`service-not-found`) `503`; timeouts `504`; other engine failures `502`. Non-POST
methods MUST answer `405`, bodies over 1 MiB or not JSON objects `400`. The
streaming routes MUST accept the same `model`, `format` and `budget` fields,
while this one-shot route MUST refuse `budget: "document"` with `400`
`bad-request`: a whole document is spoken on the streaming routes.

#### Scenario: Successful synthesis

- **WHEN** the route receives `{"text":"Привет"}` and the engine is ready
- **THEN** it answers `200` with a WAV body starting with `RIFF`

#### Scenario: Missing text

- **WHEN** the body has no non-empty `text`
- **THEN** the answer is `400` with an error code and no synthesis is attempted

#### Scenario: Engine not configured

- **WHEN** the bundle path is invalid
- **THEN** the answer is `503` with code `bundle-missing`

#### Scenario: A document request reaches the streaming routes

- **WHEN** a request carries `format: "text"` and `budget: "document"` on the
  PCM streaming or the encoded streaming route
- **THEN** the route accepts it and speaks the text with the plain-text
  preparation and the document budget

#### Scenario: The one-shot route refuses a whole document

- **WHEN** a request carries `budget: "document"` on the one-shot route
- **THEN** the answer is `400` with `bad-request` and no synthesis is attempted,
  because the document is spoken on the streaming routes
