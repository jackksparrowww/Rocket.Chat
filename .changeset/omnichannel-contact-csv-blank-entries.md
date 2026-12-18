---
'@rocket.chat/meteor': patch
---

Fixes omnichannel contact CSV import creating blank `emails: [{ address: '' }]` / `phones: [{ phoneNumber: '' }]` entries from empty or whitespace-only CSV cells. Identifiers are now trimmed and empty tokens dropped at import time, with the same guard applied to `createContact` and `updateContact` so no caller can persist blank entries.
