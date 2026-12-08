# College ERP - Student Fee Accounting

Offline desktop app: **Electron** shell + **Express** REST API + **MySQL** (InnoDB). Roles: Admin, Accountant, Student.
Features: students & courses, course fee structures, 12-installment fee assignment, partial payments with automatic/manual allocation, payment reversals, scholarships/adjustments with audited corrections, PDF invoices/receipts, Excel/PDF reports, in-app notifications, audit log.

## Setup (Ubuntu)
```bash
npm install
# MySQL: create DB and user once (as MySQL root)
#   CREATE DATABASE college_erp;
#   CREATE USER 'erp_dev'@'127.0.0.1' IDENTIFIED BY 'your_password';
#   GRANT ALL ON college_erp.* TO 'erp_dev'@'127.0.0.1';
cp .env.example .env          # put your DB_PASSWORD in .env
npm run db:setup              # generates secrets, creates tables, creates the admin (password printed once)
npm run db:seed               # OPTIONAL demo data (accountant / CS-001, password Passw0rd!123)
npm start                     # launches the Electron desktop app
npm run server                # or: backend only at http://127.0.0.1:3000 (open in a browser)
```
Back up `.env`: losing `ENCRYPTION_KEY` makes encrypted student data unreadable.

## Tests
Integration tests use a separate database:
```sql
CREATE DATABASE college_erp_test;  GRANT ALL ON college_erp_test.* TO 'erp_dev'@'127.0.0.1';
```
```bash
npm test      # drops and recreates tables in college_erp_test only
```

## Layout
```
database/schema.sql        tables, constraints, indexes
src/server/                Express app: routes/, services/ (accounting, pdf, excel, reports), middleware/
src/electron/main.js       desktop shell
public/                    frontend (HTML/CSS/vanilla JS)
scripts/                   setup-db.js, seed.js
tests/                     node:test suites
docs/                      erd.md, normalization.md, wireframes.md, transactions-security.md
```

## REST API (all under `/api`, Bearer token except login)
| Method & path | Roles |
|---|---|
| POST `/auth/login`, GET `/auth/me`, POST `/auth/change-password` | all |
| GET/POST `/students`, GET/PUT `/students/:id`, PATCH `/students/:id/status` | admin (GET list: +accountant; GET one: student own) |
| GET `/students/:id/fees`, `/students/:id/payments` | staff, student own |
| GET/POST/PUT `/courses`, GET/POST `/fee-structures` | admin (GET: +accountant) |
| POST `/fee-assignments`, GET `/fee-assignments/:id/invoice.pdf` | admin; invoice: staff + owner |
| POST `/adjustments`, PUT `/adjustments/:id/correct` | admin |
| GET `/payments`, POST `/payments` | GET admin/accountant; POST accountant |
| POST `/payments/:id/reverse` | admin, accountant |
| GET `/payments/:id/receipt.pdf` | staff, owner |
| GET `/reports/{student-fees,collection,outstanding,transactions}?format=json\|xlsx\|pdf&from&to` | admin, accountant |
| GET/POST `/users`, PATCH `/users/:id` | admin |
| GET `/audit-logs` | admin |
| GET `/dashboard/{admin,accountant,student,student/notifications}` | matching role |

## Business rules implemented
- 12 equal whole-rupee installments; the last absorbs the rounding (100,000 -> 11 x 8,333 + 8,337).
- Payment/installment status is calculated, never stored. Reversed payments are excluded from balances.
- Payments auto-allocate to the oldest due/overdue installments; the accountant may override. No advance payments.
- Adjustments never touch the original installments; corrections need a reason and are audited with the previous allocations.
- Students are deactivated, never deleted.

See `docs/` for ERD, normalization, wireframes and the transaction/security notes.
