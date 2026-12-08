# Normalization

**1NF** - every column holds one atomic value; no repeating groups (installments, allocations and payments are rows in their own tables, not columns like `installment1..12`).

**2NF** - every non-key attribute depends on the whole key. All tables use single-column surrogate primary keys, and the natural composite keys (`course_id + academic_year`, `payment_id + installment_id`, `fee_assignment_id + installment_no`) are enforced as UNIQUE keys whose non-key columns depend on all parts.

**3NF** - no transitive dependencies:
- Course name is stored only in `courses` (students reference `course_id`).
- Student name/course is not copied into payments; payments reference `student_id`.
- Installment status and balance are *derived*, not stored, so they can never contradict the allocation rows.
- Roles/credentials live in `users`, not in `students`.

**Deliberate denormalization (documented):** `fee_assignments.total_fee` copies `course_fee_structures.total_fee`. This is an accounting *snapshot*: editing a future fee structure must never change what was already billed. `fee_adjustments.amount` stores the current approved amount; the full change history lives in `audit_logs`.
