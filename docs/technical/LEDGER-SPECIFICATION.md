# Ledger Specification

Status: implemented. Code: `src/domain/ledger/`, `src/domain/core/money.ts`. Tests: `ledger.test.ts`, `processor.test.ts`, `money.test.ts`.

Implements the ledger requirements in `docs/finance-sandbox/04-Simulation-Engine-and-Data.md` §3 and §5.

## 1. Money

- Amounts are integer **cents** (`Cents = number`, always a safe integer). `assertCents` rejects fractions, `NaN` and values beyond `Number.MAX_SAFE_INTEGER`.
- Rates are integer **basis points** (1 bp = 0.01%). APR 24.99% is `2499`.
- Division uses `divideRoundHalfEven` (banker's rounding, computed with `BigInt`) so repeated interest calculations do not drift upward.
- `simpleInterest(principal, bps, days)` = principal × bps × days ÷ (10,000 × 365), round-half-even (actual/365).
- `allocate(total, weights)` splits cents with the largest-remainder method; parts always sum to the total.
- Parsing user input (`parseMoney`) accepts `1234.5`, `$1,234.50`; it rejects more than two decimals, negatives and text, returning `null` instead of guessing.
- Share quantities use fixed-point units: `SHARE_SCALE = 10,000` units per share.

## 2. Accounts

| Field | Meaning |
|---|---|
| `class` | `asset`, `liability`, `equity`, `income`, `expense` (derived from `kind`) |
| `kind` | `checking`, `savings`, `cash`, `brokerage_cash`, `retirement_cash`, `securities`, `credit_card`, `loan`, `funding`, `opening_equity`, `income`, `expense` |
| `scope` | `profile`, `challenge` (with `challengeId`) or `system` |
| `status` | `open` or `closed`; closed accounts reject postings |
| `terms` | `deposit` (APY), `credit_card` (APR, limit, minimum), `loan` (APR, original principal, term, scheduled payment, `interestPaidThrough`) |

System accounts (`sys:*`) are the other side of every learner-facing movement: virtual funding, opening equity, salary/interest/dividend/gain income, and expense categories (housing, utilities, groceries, …). Custom budget categories create `cat:custom-*` expense accounts.

**Balances are reported in natural sign**: asset and expense accounts are debit-normal; liability, equity and income accounts are credit-normal. A credit card with $180.82 owed reports `posted = 18082`.

## 3. Transactions and entries

A `LedgerTransaction` has an id (`txn_000001`), a monotonic `sequence`, a `type`, `status`, `effectiveDate` (simulation date), `recordedAt` (wall-clock ISO time), a required `idempotencyKey`, a `source` (context such as `banking`, `challenge`, `system`, `seed`), optional `details` and two or more `entries` (`{ accountId, direction: 'debit' | 'credit', amount }`).

Transaction types: `opening_balance`, `deposit`, `withdrawal`, `transfer`, `income`, `expense`, `bill_payment`, `credit_card_payment`, `loan_payment`, `interest_earned`, `interest_charged`, `dividend`, `fee`, `investment_buy`, `investment_sell`, `reversal`.

### Invariants (checked by `validateDraft` before posting)

1. At least two entries; every amount is a positive integer.
2. Total debits = total credits (`UNBALANCED_TRANSACTION`).
3. Every account exists and is open.
4. Scope isolation: a transaction may combine `system` accounts with **either** profile accounts **or** accounts of a single challenge — never both, never two challenges (`SCOPE_VIOLATION`). Challenge transactions must carry `source.challengeId` matching their accounts.
5. Idempotency (below).

Posting is **atomic by construction**: `recordTransaction` returns a new `LedgerState` or an error; the previous state is never mutated, so a failed post leaves nothing behind.

### Business rules (`processor.ts`)

| Command | Entries | Extra rules |
|---|---|---|
| deposit | Dr account / Cr `sys:funding` | Into checking/savings/cash only |
| transfer | Dr destination / Cr source | Different accounts; transferable kinds; no overdraft |
| withdrawal | Dr wallet (cash) / Cr bank account | No overdraft |
| income | Dr account / Cr income account | |
| expense | Dr category / Cr payer (cash, bank or card) | Card purchases cannot exceed the credit limit |
| bill_payment | Dr category / Cr bank account | Future date ⇒ `pending`; checks available balance |
| credit_card_payment | Dr card / Cr bank account | Cannot exceed amount owed (`OVERPAYMENT`) |
| loan_payment | Dr loan (principal) + Dr `sys:expense:interest` / Cr bank account | Interest accrues simple daily since `interestPaidThrough`; payment must cover accrued interest; remainder reduces principal; `interestPaidThrough` advances; payoff cap |
| interest_earned / charged, fee, dividend | income/expense vs. account | Issuer interest and fees on a card are charged even past the credit limit, as real issuers do; refusing them would let a maxed-out card escape its charges. A fee on a cash account cannot overdraw it. |
| investment_buy / sell | cash vs. securities at cost; realized gain/loss to `sys:income:gains` / `sys:expense:losses` | Average-cost basis; cannot sell more than held |

No overdrafts: outflows from asset accounts are checked against the **available** balance (`INSUFFICIENT_FUNDS`). Because scheduling a payment reserves the money (it lowers the available balance), nothing can spend it first; the property tests confirm that a scheduled payment is never returned at settlement while this rule holds.

## 4. Pending vs. posted

- `posted` balance: sum of posted entries (from the projection).
- `pending`: net effect of pending transactions.
- `available` (assets): posted − pending outflows. Pending inflows are not spendable until they post.
- `settlePending` moves a pending transaction to `posted` on its date. When the simulation clock reaches a scheduled payment and funds are insufficient, `settleDuePending` marks it `voided` with "Returned: insufficient funds on the scheduled date".
- `voidPending` cancels a scheduled payment (learner action "Cancel scheduled payment").

## 5. Reversals

Posted transactions are never edited or deleted. `reverse` posts a new `reversal` transaction whose entries mirror the original, linked by `reversalOf`. A transaction can be reversed at most once. Types that cannot be reversed this way (`opening_balance`, `loan_payment`, `investment_buy`, `investment_sell`, `reversal`) are rejected with an explanation, because unwinding them would need to restore side state (loan interest date, cost basis) that a mirror posting cannot express. Charges posted by the simulated issuer or bank (`interest_charged`, `interest_earned`, `fee`) are also not reversible: they are part of the statement record, and a learner undoing a late fee would make the statement disagree with what was charged.

A reversal passes the same funds rules as new activity: it cannot overdraw a cash account (`INSUFFICIENT_FUNDS`, "Reversal would overdraw the account") or put a card past its limit (`CREDIT_LIMIT_EXCEEDED`, "Reversal would take the card past its credit limit"). The second case only arises when issuer charges hold a card over its limit and the learner undoes a payment (KNOWN-ISSUES #21).

## 6. Idempotency

- Every command carries an `idempotencyKey`. The UI creates one per form session (`crypto.randomUUID()`) and renews it only after success, so double-clicks and retries cannot double-post.
- The ledger stores `key → { transactionId, fingerprint }`, where the fingerprint is FNV-1a over a stable JSON serialisation of the command.
- Same key + same fingerprint ⇒ the original transaction is returned with `duplicate: true` and nothing is posted.
- Same key + different request ⇒ `IDEMPOTENCY_CONFLICT`.
- Automatic postings use deterministic keys (`recurring:<rule>:<date>`, `interest:<account>:<month>`), so advancing the clock twice over the same days cannot duplicate them.

## 7. Projection and reconciliation

`projection.postedNet` holds each account's debit-minus-credit total over posted entries and is updated incrementally on every post. `reconcile` independently:

1. re-sums every posted transaction and checks each balances;
2. rebuilds the projection from entries and compares account by account;
3. checks the trial balance (sum of all debit-normal balances = sum of credit-normal balances);
4. checks every entry has a positive integer amount and a known account, and every transaction has its idempotency record.

On load, a projection mismatch is repaired from the entries (entries are the source of truth) and the learner is told; any other failure is surfaced in Settings.
