---
'@rocket.chat/meteor': patch
---

Fixes Omnichannel chats transferred to a queue (department transfer to an offline department, MAC-limit queue, or waiting queue) never auto-closing via "Maximum waiting time in queue" (`Livechat_max_queue_wait_time`) when an auto-assignment routing method (the default `Auto_Selection`, or `External`) is configured. The `afterInquiryQueued` hook is now invoked directly when `RoutingManager.unassignAgent` queues the inquiry at the model level, so the queue-inactivity Agenda job is scheduled regardless of the routing method.
