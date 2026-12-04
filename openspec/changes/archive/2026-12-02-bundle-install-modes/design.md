## Context

The card already talks to one downloader with one task at a time, exposed as
`POST /api/ru-tts/bundle` with an optional `component` and `variant`. What it
lacks is a control that expresses "install this much" in one place: today the
bundle section and the accent section each own a button, and the accent variant
is a text field that the operator has to know how to fill.

## Goals / Non-Goals

**Goals:**

- One control beside the download action that names the accentuation choice.
- One action that reaches the chosen state, even when it takes two Host tasks.
- Keep the accent section as the place where the installed state is reported.

**Non-Goals:**

- Uninstalling an accent variant, and starting two Host tasks concurrently.
- Persisting the switch as a setting.

## Decisions

### The switch is a local three-position group, not a form field

The options map exactly onto the route vocabulary: `none` starts the bundle
only, `int8`/`fp32` start the accent component with that variant. Keeping it out
of the settings form avoids a saved value that disagrees with what is installed;
the switch mirrors `accent.variant` from the status until the operator touches
it.

Alternative rejected: a select form field bound to `accentVariant`. It would
need a saved write before a download, and an empty string would have to mean
"none", which the Host setting does not express.

### The sequence lives in the card, one task at a time

When the bundle is missing, the download action starts the bundle task and
remembers the chosen variant; a `useEffect` starts the accent task once the
status reports an installed valid bundle and no running task. When the bundle is
already installed, the action starts the accent task directly. This keeps the
one-task rule in the Host untouched and reuses the existing routes.

Alternative rejected: a `component: "both"` route mode. It would need a second
plan and progress model in the downloader, and a failure halfway would report
against one component while the other is fine.

Alternative rejected: starting both requests at once. The Host answers
`bundle-busy`, so the second request would fail by design.

### `accentVariant` stays a Host setting but leaves the form

Scripts and profiles can still set the default variant the routes use when the
body names none; the card no longer edits it. `accentUrl` remains editable.

## Risks / Trade-offs

- [The user cancels the bundle task and expects no accent task] → Cancelling
  clears the remembered variant, so the accent task never starts.
- [The bundle task succeeds but the accent task fails] → The accent section
  shows the failure; the bundle stays installed and the button retries the
  accent alone because the bundle is already valid.
- [The switch shows a variant that is installed but the bundle is missing] →
  The action still downloads the bundle first and then reinstalls the chosen
  variant, which is harmless and reaches a consistent state.

## Open Questions

None.
