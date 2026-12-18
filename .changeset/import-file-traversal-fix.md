---
'@rocket.chat/meteor': patch
---

Fixes a path traversal vulnerability in the import file upload API. The `fileName` field on `POST /v1/uploadImportFile` is now validated against `^[a-zA-Z0-9._-]+$` and limited to 255 characters, and the stored import file name is sanitized through `sanitizeFileName` before it is persisted or used to locate the file on disk, preventing an attacker with the `run-import` permission from reading arbitrary local files via a poisoned import record.
