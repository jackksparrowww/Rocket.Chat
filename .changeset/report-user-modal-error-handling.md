---
'@rocket.chat/meteor': patch
---

Fixes the "Report user" modal showing the success toast and closing immediately even when the `POST /v1/moderation.reportUser` request failed. The mutation's `mutationFn` now returns the endpoint promise so `onSuccess`/`onError`/`onSettled` reflect the actual request outcome, surfacing errors instead of silently dropping the report.
