# Entity Relationship Design

The normalized extension introduces group memberships and scoped roles while retaining the current `users.role` and `users.group_id` columns as a compatibility bridge during API migration.

```mermaid
erDiagram
  USERS ||--o{ GROUP_MEMBERSHIPS : joins
  VSLA_GROUPS ||--o{ GROUP_MEMBERSHIPS : has
  GROUP_MEMBERSHIPS ||--o{ MEMBERSHIP_ROLES : receives
  ROLES ||--o{ MEMBERSHIP_ROLES : assigns
  USERS ||--o{ USER_GLOBAL_ROLES : receives
  ROLES ||--o{ USER_GLOBAL_ROLES : assigns
  USERS ||--o| USER_PREFERENCES : configures

  VSLA_GROUPS ||--o| GROUP_FINANCIAL_POLICIES : configures
  VSLA_GROUPS ||--o{ FINE_SCHEDULES : defines
  VSLA_GROUPS ||--o{ SAVINGS_CYCLES : runs
  VSLA_GROUPS ||--o{ MEETINGS : holds
  MEETINGS ||--o{ MEETING_ATTENDANCE : records
  GROUP_MEMBERSHIPS ||--o{ MEETING_ATTENDANCE : attends

  VSLA_GROUPS ||--o{ FINANCIAL_ACCOUNTS : owns
  VSLA_GROUPS ||--o{ FINANCIAL_TRANSACTIONS : records
  FINANCIAL_TRANSACTIONS ||--|{ FINANCIAL_TRANSACTION_LINES : contains
  FINANCIAL_ACCOUNTS ||--o{ FINANCIAL_TRANSACTION_LINES : posts_to
  GROUP_MEMBERSHIPS o|--o{ FINANCIAL_TRANSACTION_LINES : attributes
  LOANS ||--o{ LOAN_DISBURSEMENTS : disbursed_as
  FINANCIAL_TRANSACTIONS ||--o| LOAN_DISBURSEMENTS : funds

  USERS ||--o{ NOTIFICATIONS : receives
  VSLA_GROUPS o|--o{ NOTIFICATIONS : scopes
  USERS ||--o{ AUDIT_LOGS : acts
  VSLA_GROUPS ||--o{ SAVINGS : records
  USERS ||--o{ SAVINGS : owns
  VSLA_GROUPS ||--o{ LOANS : issues
  USERS ||--o{ LOANS : requests
  LOANS ||--o{ REPAYMENTS : receives
  VSLA_GROUPS ||--o{ REPAYMENT_REQUESTS : scopes
  LOANS ||--o{ REPAYMENT_REQUESTS : repayment_requested
  USERS ||--o{ REPAYMENT_REQUESTS : borrower
  REPAYMENT_REQUESTS o|--o| REPAYMENTS : records_as
  VSLA_GROUPS ||--o{ FINES : assigns
  USERS ||--o{ FINES : receives
```

Core business amounts use MySQL `DECIMAL`; new journal amounts are stored as whole RWF francs. Every posted journal transaction is represented by debit/credit lines. The application must validate that the sum of debits equals the sum of credits within a transaction.

Group policies intentionally start incomplete for interest method, partial-period treatment, compounding, repayment allocation, and share-out pool. Financial actions requiring those settings must be blocked until an authorized group configuration activates them.
