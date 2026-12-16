---
trigger: always_on
description: Enforces reading and following the master project rule book (AGENTS.md) and documentation system before any analysis, code edit, database operation, or deployment.
---

# Always-On Project Governance Rule

Before performing any analysis, code modification, feature implementation, bug fix, dependency update, database operation, or deployment in this workspace:

1. Read `AGENTS.md` at the repository root (`n:\PMS\AGENTS.md`) and all relevant guides in `docs/`.
2. Follow the mandatory workflow: `READ → UNDERSTAND → ANALYZE → PLAN → BACKUP → IMPLEMENT → TEST → VERIFY → DOCUMENT`.
3. Never expose secrets, weaken security rules, bypass authentication/organization isolation, introduce fake OTP/mock production fallbacks, or claim untested features as `PASSED`.
4. After any code change, run backend/frontend builds and relevant tests, and update `CHANGELOG.md` and affected `docs/*.md` files.
