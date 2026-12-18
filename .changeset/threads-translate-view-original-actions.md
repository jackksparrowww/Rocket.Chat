---
'@rocket.chat/meteor': patch
---

Fixes the `Translate` and `View original` message toolbar actions being a silent no-op inside thread contextual bars. The actions now toggle the `autoTranslateShowInverse`/`autoTranslateFetching` flags on the React Query caches the thread UI renders (thread replies and thread main message) in addition to the legacy `Messages` store, so clicking them in a thread flips the visible message text as expected.
