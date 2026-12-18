---
'@rocket.chat/meteor': patch
---

Fixes duplicate default Omnichannel priorities appearing on workspaces where multiple server instances booted concurrently against a not-yet-seeded database, and removes duplicates that already exist on affected workspaces.
