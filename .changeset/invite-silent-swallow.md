---
'@rocket.chat/meteor': patch
---

Fixes `/invite` silently swallowing non-`ClientSafeError` failures (e.g. plain `Error`s thrown by federation or app hooks): the command now logs the error and shows the user a generic `Error_something_went_wrong` ephemeral, matching `/invite-all-to` and the existing `ClientSafeError` branch, instead of returning success with no feedback
