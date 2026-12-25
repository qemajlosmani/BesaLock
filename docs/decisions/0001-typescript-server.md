# 1. TypeScript on the server

**Status:** accepted by Qema, 24 December 2026

The server checks the same signatures, membership rules and formats as the clients. With TypeScript these are written once, in `packages/core` and `packages/crypto`. With .NET they would exist twice and have to agree byte for byte.

**Consequence:** the whole project uses one language. TypeScript stays on 6.0 for as long as Angular requires it.
