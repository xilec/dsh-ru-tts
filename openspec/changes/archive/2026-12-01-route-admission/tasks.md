## 1. Record the delta

- [x] 1.1 Write the current route-authorization wording into the change delta.
- [x] 1.2 Confirm the migration commit already implements it: the fence hook is
      gone and the Web routes run behind the WebServer admission.
- [x] 1.3 Verify an unauthenticated request is refused by the WebServer while an
      authenticated one reaches the engine.
