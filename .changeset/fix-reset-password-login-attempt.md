---
'@rocket.chat/meteor': patch
---

Fixes password reset and enrollment failing with `error-invalid-login-attempt` after the password was already changed, which left users in an inconsistent state (password changed, email verified, all sessions cleared) while showing a login error
