/-!
# Habit strength

A model of `habitStatus` in `src/shared/habits.ts`, in whole numbers so that it can be proved about.
Strength is stored in millionths of a millionth (`scale` = 10^12 stands for 100%).

* A kept planned day adds `rate` of what is left: `s + (scale - s) * rate / scale`.
* A missed planned day keeps `(100 - penalty) / 100` of it, where the penalty is 3, 10, then 18 (and stays 18)
  for the 1st, 2nd and 3rd-or-later miss in a row.

`rate` is 1 - 0.05^(1/66) rounded to 12 places, so 66 kept days in a row reach 95%. The TypeScript uses
floating point; `tests/lean-vectors.test.ts` checks the two agree on generated examples.
-/
namespace Arete.Strength

def scale : Nat := 1000000000000
def rate : Nat := 44375172618

/-- Percent lost on a miss, by misses in a row so far (1, 2, 3 or more). -/
def penalty (streak : Nat) : Nat :=
  if streak ≤ 1 then 3 else if streak = 2 then 10 else 18

structure State where
  strength : Nat
  repetitions : Nat
  missStreak : Nat
  deriving Repr

def State.init : State := ⟨0, 0, 0⟩

/-- One planned day: kept (`true`) or missed (`false`). -/
def step (st : State) (kept : Bool) : State :=
  if kept then
    { strength := st.strength + (scale - st.strength) * rate / scale
      repetitions := st.repetitions + 1
      missStreak := 0 }
  else
    { strength := st.strength * (100 - penalty (st.missStreak + 1)) / 100
      repetitions := st.repetitions
      missStreak := st.missStreak + 1 }

def run (days : List Bool) : State := days.foldl step State.init

/-! ## What is proved -/

theorem rate_lt_scale : rate < scale := by decide

theorem div_mono {a b c : Nat} (hc : 0 < c) (h : a ≤ b) : a / c ≤ b / c :=
  (Nat.le_div_iff_mul_le hc).2 (Nat.le_trans (Nat.div_mul_le_self a c) h)

theorem penalty_le (n : Nat) : penalty n ≤ 18 := by
  unfold penalty; split <;> (try split) <;> omega

/-- A kept day never lowers strength. -/
theorem kept_never_lowers (st : State) : st.strength ≤ (step st true).strength := by
  simp [step]

/-- A missed day never raises strength. -/
theorem miss_never_raises (st : State) : (step st false).strength ≤ st.strength := by
  simp only [step, Bool.false_eq_true, ↓reduceIte]
  have h : st.strength * (100 - penalty (st.missStreak + 1)) ≤ st.strength * 100 :=
    Nat.mul_le_mul_left _ (Nat.sub_le _ _)
  calc st.strength * (100 - penalty (st.missStreak + 1)) / 100
      ≤ st.strength * 100 / 100 := div_mono (by decide) h
    _ = st.strength := Nat.mul_div_cancel _ (by decide)

/-- A miss dips strength rather than resetting it: at least 82% of it is kept, whatever the streak. -/
theorem miss_dips_not_resets (st : State) : st.strength * 82 / 100 ≤ (step st false).strength := by
  simp only [step, Bool.false_eq_true, ↓reduceIte]
  apply div_mono (by decide)
  apply Nat.mul_le_mul_left
  have := penalty_le (st.missStreak + 1)
  omega

/-- The first miss after a kept day costs only 3%. -/
theorem first_miss_costs_three_percent (st : State) (h : st.missStreak = 0) :
    (step st false).strength = st.strength * 97 / 100 := by
  simp [step, penalty, h]

/-- Strength stays below 100% (the scale) forever. -/
theorem step_lt_scale (st : State) (b : Bool) (h : st.strength < scale) : (step st b).strength < scale := by
  cases b
  · exact Nat.lt_of_le_of_lt (miss_never_raises st) h
  · simp only [step, ↓reduceIte]
    have hpos : 0 < scale - st.strength := by omega
    have : (scale - st.strength) * rate / scale < scale - st.strength := by
      apply Nat.div_lt_of_lt_mul
      rw [Nat.mul_comm scale]; exact Nat.mul_lt_mul_of_pos_left rate_lt_scale hpos
    omega

theorem run_lt_scale (days : List Bool) : (run days).strength < scale := by
  unfold run
  suffices ∀ st : State, st.strength < scale → (days.foldl step st).strength < scale from
    this _ (by decide)
  induction days with
  | nil => intro st h; exact h
  | cons d ds ih => intro st h; exact ih _ (step_lt_scale st d h)

/-- Repetitions count exactly the kept days. -/
theorem run_repetitions (days : List Bool) : (run days).repetitions = days.count true := by
  unfold run
  suffices ∀ st : State, (days.foldl step st).repetitions = st.repetitions + days.count true from
    by simpa [State.init] using this State.init
  induction days with
  | nil => intro st; simp
  | cons d ds ih =>
    intro st
    rw [List.foldl_cons, ih]
    cases d <;> simp [step, List.count_cons] <;> omega

/-- The miss streak is the number of misses since the last kept day. -/
theorem streak_resets (st : State) : (step st true).missStreak = 0 := by simp [step]
theorem streak_grows (st : State) : (step st false).missStreak = st.missStreak + 1 := by simp [step]

end Arete.Strength
