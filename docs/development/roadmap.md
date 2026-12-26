# Production readiness roadmap

## Delivered MVP baseline

The local prototype and the five PoCs establish the core business flows, deterministic safety rules, task recovery, idempotent retry behavior, and shared inventory calculations.

## Next engineering stages

1. Migrate from local SQLite to managed PostgreSQL with backup and restore drills.
2. Add real account isolation, authorization checks, concurrent write tests, and observability.
3. Expand food metadata coverage and verify migration preserves history and retry semantics.
4. Conduct real user trials for intent clarification, correction effort, and interaction burden.
5. Evaluate image recognition on labeled examples and measure cost and latency under representative load.
