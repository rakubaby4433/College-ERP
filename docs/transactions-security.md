# Transactions, concurrency and security

## ACID in this project
- **Atomicity** - `withTransaction()` (`src/server/db.js`) wraps recording a payment (payment + receipt number + allocations + audit row), reversing, approving and correcting adjustments. Any error triggers `ROLLBACK`; nothing is half-saved. Test: a failing manual allocation leaves no payment row.
- **Consistency** - PK/FK/UNIQUE/CHECK constraints plus service validation (no over-allocation, no advance payment, one reversal per payment).
- **Isolation** - each operation first locks all installment rows of the student (`SELECT ... FOR UPDATE`) in id order, then recalculates balances under `READ COMMITTED`. Concurrent payments to the same installment queue up; a test fires 6 at once and exactly 1 succeeds.
- **Durability** - InnoDB redo log; success is returned only after `COMMIT`.

## Security controls
| Control | Where |
|---|---|
| bcrypt password hashing (cost 12) | `routes/users.js`, `routes/students.js`, `routes/auth.js` |
| Hashing vs encryption | Passwords are hashed (one-way, only verified). Phone/address are encrypted (AES-256-GCM, reversible with the key because the app must display them) - `services/crypto.js` |
| Role-based access control | `authorize(...roles)` on every route; students restricted to their own records |
| Input validation | Zod schemas in `validators.js` |
| SQL injection | Only parameterized queries (`?` placeholders) |
| Sessions | HS256 JWT, 8 h, user re-checked in DB on each request (deactivation takes effect immediately), login lockout after 5 failures |
| Secrets | `.env` (git-ignored); DB credentials only in the backend process, never sent to the renderer |
| XSS / CSP | Frontend escapes all dynamic values; CSP forbids inline scripts/styles |
| Network | API bound to `127.0.0.1` only |
| Audit | `audit_logs` rows written in the same transaction as the financial change |

Not yet done (honest limitations): TLS for future LAN mode, key rotation for `ENCRYPTION_KEY`, token revocation list, rate limiting beyond login. Do not call this production-ready without a security review.
