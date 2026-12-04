## Why

The card offers two separate download actions, one for the TeraTTSv2 bundle and
one for the accent component, and the accent variant is a free-text field.
Nothing says which accentuation the operator is about to install, and combining
bundle and accent takes two deliberate clicks. A three-position switch next to
the download action makes the choice explicit: no neural accentuation, the
reduced int8 variant or the full fp32 variant.

## What Changes

- The card replaces the accent download action and the `accentVariant` text
  field with one three-position switch next to the bundle download action:
  `Without NN`, `Reduced (int8)` and `Full (fp32)`.
- The download action installs the bundle first when it is missing, then the
  selected accent variant; the Host still runs one task at a time, so the accent
  task starts once the bundle task settles.
- The accent section becomes status-only: installed variant or absent, plus the
  progress and cancel action while an accent task runs.
- The switch reflects the installed accent variant until the operator changes it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `speech-ui`: the configuration card's accent controls and download sequence.

## Impact

- `src/client/BundleConfigCard.tsx`, `src/client/locales.ts`,
  `src/client/styles.ts`, `src/client/settings-controller.ts` (the
  `accentVariant` form field is gone; the Host setting stays for routes and
  scripted installs).
- `tests/e2e/gui.test.mjs` (the card assertions), `openspec/specs/speech-ui`.

## Non-goals

- No removal of an installed accent component; `Without NN` installs the bundle
  alone and leaves an existing component untouched.
- No change to the download routes or the accent manifest.
