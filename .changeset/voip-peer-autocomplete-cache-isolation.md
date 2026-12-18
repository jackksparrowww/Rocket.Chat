---
'@rocket.chat/ui-voip': patch
---

VoIP: scope the peer autocomplete query key by the current call's identity so option sets computed for a previous call's peer are never served stale when the NewCall or Transfer dialog is reopened for a different call on the same session, preventing self-transfers that silently drop the active call.
