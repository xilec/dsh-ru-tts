## REMOVED Requirements

### Requirement: Speech history page

**Reason**: Replay moved to the session dock and the audio cache. A separate
page that listed and re-synthesized stored WAV versions duplicated the chat
transcript and the cache while adding an uncapped durable store.

**Migration**: Use the speaker action on an assistant message to replay it;
the answer remains in the transcript. Operators may delete an existing
`ru-tts-recordings` directory manually.
