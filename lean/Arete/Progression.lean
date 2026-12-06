/-!
# Double progression

A model of `progressExercise` in `src/shared/progression.ts` for a loaded lift whose working sets are all planned at
one weight. Weights are counted in steps (one step is the weight increment you set, 2.5 kg or 5 lb by default), so
the model is in whole numbers.

* `planned`: the planned weight, in steps (at least 1).
* `lifted`: the heaviest weight lifted last time, in steps.
* `reps`: reps of each loaded set last time (at least one).
* `sets`: how many working sets are planned.
* `lo`, `hi`: the rep range.
* `triedSince`: last time came after Arete last set this weight (0.28.1).

The result is the new weight (in steps), the new target reps and which rule applied, or `none` to leave it alone.
-/
namespace Arete.Progression

inductive Rule where
  | heavier | lighter | stay | followDown
  deriving Repr, DecidableEq

structure Input where
  planned : Nat
  lifted : Nat
  reps : List Nat
  sets : Nat
  lo : Nat
  hi : Nat
  triedSince : Bool
  deriving Repr

structure Output where
  weight : Nat
  target : Nat
  rule : Rule
  deriving Repr

def fewest (reps : List Nat) : Nat := reps.foldl min (reps.headD 0)
def most (reps : List Nat) : Nat := reps.foldl max 0

def topped (i : Input) : Bool := decide (fewest i.reps ≥ i.hi) && decide (i.reps.length ≥ i.sets)

def next (i : Input) : Option Output :=
  if i.lifted < i.planned && (topped i || !i.triedSince) then none
  else if topped i then some ⟨i.lifted + 1, i.lo, .heavier⟩
  else if most i.reps + 1 < i.lo then some ⟨max 1 (i.lifted - 1), i.lo, .lighter⟩
  else
    some ⟨i.lifted, min i.hi (max i.lo (fewest i.reps + 1)), if i.lifted < i.planned then .followDown else .stay⟩

/-! ## What is proved -/

/-- Every new target is inside the rep range. -/
theorem target_in_range (i : Input) (o : Output) (hr : i.lo ≤ i.hi) (h : next i = some o) :
    i.lo ≤ o.target ∧ o.target ≤ i.hi := by
  unfold next at h
  split at h
  · cases h
  · split at h
    · cases h; simp; omega
    · split at h
      · cases h; simp; omega
      · cases h; simp; omega

/-- The weight never drops to nothing. -/
theorem weight_pos (i : Input) (o : Output) (hl : 1 ≤ i.lifted) (h : next i = some o) : 1 ≤ o.weight := by
  unfold next at h
  split at h
  · cases h
  · split at h
    · cases h; simp
    · split at h
      · cases h; simp; omega
      · cases h; simpa using hl

/-- Heavier only when every set reached the top of the range, and then by exactly one step from what was lifted. -/
theorem heavier_only_from_top (i : Input) (o : Output) (hl : 1 ≤ i.lifted) (h : next i = some o)
    (hw : o.weight > i.lifted) :
    topped i = true ∧ o.weight = i.lifted + 1 := by
  unfold next at h
  split at h
  · cases h
  · split at h
    · cases h; simp_all
    · split at h
      · cases h; simp at hw; omega
      · cases h; simp at hw

/-- Under the planned weight, nothing moves unless that session came after Arete set the weight. -/
theorem untried_weight_is_left (i : Input) (hl : i.lifted < i.planned) (ht : i.triedSince = false) :
    next i = none := by
  simp [next, hl, ht]

/-- Under the planned weight but at the top of the range: the heavier weight is still right, so leave it. -/
theorem topped_under_plan_is_left (i : Input) (hl : i.lifted < i.planned) (ht : topped i = true) :
    next i = none := by
  simp [next, hl, ht]

/-- It only goes below the weight you lifted when you got well under the range (fewer than lo - 1 reps). -/
theorem lighter_only_when_well_short (i : Input) (o : Output) (h : next i = some o) (hw : o.weight < i.lifted) :
    most i.reps + 1 < i.lo ∧ o.rule = .lighter := by
  unfold next at h
  split at h
  · cases h
  · split at h
    · cases h; simp at hw; omega
    · split at h
      · cases h; simp; assumption
      · cases h; simp at hw

/-- Holds: the next target is the best hold plus five seconds. -/
def nextHold (best : Nat) : Nat := best + 5

theorem hold_adds_five (best : Nat) : nextHold best = best + 5 ∧ nextHold best > best := by
  simp [nextHold]

end Arete.Progression
