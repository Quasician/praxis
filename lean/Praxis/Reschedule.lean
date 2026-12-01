/-!
# Quick reschedule dates

A model of `nextDate` in `src/domain/triage.ts`, as the number of days to move forward from today, given today's
weekday (0 = Sunday … 6 = Saturday, as JavaScript's `getDay`).

* Tomorrow: 1 day.
* This weekend: the coming Saturday on a weekday; tomorrow (Sunday) on a Saturday; today on a Sunday.
* Next week: the coming Monday, never today.

Turning days into a calendar date (and across clock changes) is `addDays`'s job, which fast-check tests in
`tests/properties.test.ts`; `tests/lean-vectors.test.ts` checks the TypeScript against this model on every weekday.
-/
namespace Praxis.Reschedule

inductive Choice | tomorrow | weekend | nextweek
  deriving Repr, DecidableEq

def offset (c : Choice) (dow : Nat) : Nat :=
  match c with
  | .tomorrow => 1
  | .weekend => if dow = 0 then 0 else if dow = 6 then 1 else 6 - dow
  | .nextweek => if (8 - dow) % 7 = 0 then 7 else (8 - dow) % 7

/-- The weekday it lands on. -/
def lands (c : Choice) (dow : Nat) : Nat := (dow + offset c dow) % 7

/-! ## What is proved, for every weekday -/

/-- "This weekend" is a Saturday or a Sunday, at most 6 days away, and never skips past the weekend you're in. -/
theorem weekend_is_weekend : ∀ dow < 7, (lands .weekend dow = 6 ∨ lands .weekend dow = 0) ∧ offset .weekend dow ≤ 6 := by
  decide

/-- On a weekday, "this weekend" is the coming Saturday. -/
theorem weekend_from_weekday : ∀ dow < 7, 1 ≤ dow → dow ≤ 5 → lands .weekend dow = 6 := by decide

/-- On a weekend day, it stays this weekend: Saturday moves to Sunday, Sunday stays today. -/
theorem weekend_stays : offset .weekend 6 = 1 ∧ offset .weekend 0 = 0 := by decide

/-- "Next week" is a Monday, 1 to 7 days away, never today. -/
theorem nextweek_is_monday : ∀ dow < 7, lands .nextweek dow = 1 ∧ 1 ≤ offset .nextweek dow ∧ offset .nextweek dow ≤ 7 := by
  decide

/-- "Tomorrow" is the next weekday round. -/
theorem tomorrow_is_next_day : ∀ dow < 7, lands .tomorrow dow = (dow + 1) % 7 := by decide

/-- No choice moves a task more than a week ahead. -/
theorem within_a_week : ∀ c : Choice, ∀ dow < 7, offset c dow ≤ 7 := by
  intro c; cases c <;> decide

end Praxis.Reschedule
