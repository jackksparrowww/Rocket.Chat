---
'@rocket.chat/meteor': patch
---

Fixes call history and video conference records keeping a stale display name after it is cleared, and being corrupted with the literal string `'undefined'` on partial (name-only or username-only) profile saves.
