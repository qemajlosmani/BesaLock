# 2. X-Wing for sharing from the first release

**Status:** proposed

Vault keys are wrapped with X-Wing, which combines X25519 with ML-KEM-768. Data copied today would stay protected if X25519 is broken later. Adding it afterwards would mean wrapping every vault key again.

**Against it:** the standard is still a draft, `@noble/post-quantum` has no independent audit, and each wrapped key takes 1226 bytes. If the final standard differs, we need a second format number.
