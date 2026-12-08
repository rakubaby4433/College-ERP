# Entity Relationship Diagram

```mermaid
erDiagram
  courses ||--o{ students : "enrolls"
  courses ||--o{ course_fee_structures : "has"
  students ||--o| users : "may have login"
  students ||--o{ fee_assignments : "owes"
  course_fee_structures ||--o{ fee_assignments : "template for"
  fee_assignments ||--|{ installments : "split into 12"
  fee_assignments ||--o{ fee_adjustments : "reduced by"
  students ||--o{ payments : "makes"
  payments ||--|{ payment_allocations : "covers"
  installments ||--o{ payment_allocations : "paid by"
  fee_adjustments ||--|{ adjustment_allocations : "applied as"
  installments ||--o{ adjustment_allocations : "reduced by"
  payments ||--o| payment_reversals : "reversed by"
  users ||--o{ payments : "records"
  users ||--o{ audit_logs : "performs"

  courses { int id PK  varchar name UK  smallint duration_months  bool is_active }
  students { int id PK  varchar registration_no UK  varchar phone_enc  varchar address_enc  varchar guardian_phone_enc  int course_id FK  bool is_active }
  users { int id PK  varchar username UK  varchar password_hash  enum role  int student_id FK_UK }
  course_fee_structures { int id PK  int course_id FK  varchar academic_year  decimal total_fee }
  fee_assignments { int id PK  int student_id FK  int structure_id FK  decimal total_fee  date first_due_date }
  installments { int id PK  int fee_assignment_id FK  tinyint installment_no  date due_date  decimal amount_due }
  payments { int id PK  int student_id FK  decimal amount  date payment_date  enum method  varchar receipt_no UK  int recorded_by FK }
  payment_allocations { int id PK  int payment_id FK  int installment_id FK  decimal amount }
  fee_adjustments { int id PK  int fee_assignment_id FK  enum type  decimal amount  varchar reason  int approved_by FK }
  adjustment_allocations { int id PK  int adjustment_id FK  int installment_id FK  decimal amount }
  payment_reversals { int id PK  int payment_id FK_UK  varchar reason  int reversed_by FK }
  audit_logs { bigint id PK  int user_id FK  varchar action  varchar entity_type  json details }
```

## Why each table exists
| Table | Purpose |
|---|---|
| courses | Programs a student can enroll in |
| students | Student master data (phone, address, guardian phone are AES-256-GCM encrypted). Never deleted, only `is_active = 0` |
| users | Logins. `student_id` is UNIQUE (one login per student) and a CHECK ties it to the `student` role |
| course_fee_structures | Standard fee per course per academic year (UNIQUE course+year) |
| fee_assignments | The actual obligation of one student; `total_fee` is a snapshot so later structure edits cannot change history |
| installments | 12 rows per assignment; amounts sum exactly to the total; no stored status |
| payments | A money receipt (unique `receipt_no`), never deleted |
| payment_allocations | Which installments a payment covers (UNIQUE payment+installment) |
| fee_adjustments | Scholarships/deductions kept apart from the original assignment |
| adjustment_allocations | Which installments an adjustment reduces (oldest first) |
| payment_reversals | One reversal per payment (UNIQUE `payment_id`) with reason, user, time |
| audit_logs | Immutable history of important actions (JSON details, e.g. old/new adjustment allocations) |

## Derived values (not stored)
`remaining = amount_due - SUM(non-reversed payment_allocations) - SUM(adjustment_allocations)`.
Payment status (Unpaid / Partially Paid / Fully Paid) and due status (Upcoming / Due Today / Overdue) are computed from `remaining` and `due_date` at read time.
Notifications are also computed on demand, so no `notifications` table is needed.
