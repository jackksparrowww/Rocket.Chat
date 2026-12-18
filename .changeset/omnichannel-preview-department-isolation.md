---
'@rocket.chat/meteor': patch
---

Stops department-less livechat agents from previewing the queued conversations of other departments under Manual Selection routing. The preview-room inquiry filter produced an empty `$or` element when an agent had no enabled department assignments, which MongoDB treats as a match-all clause and let the agent read any department's queued visitor conversations.
