/-!
# Spreading tasks over the week

A model of `spreadOver` in `src/domain/week.ts`, the placing part of `fitTasks` and `spreadTasks`: what moves a day's
leftovers, a slammed day or a shutdown's "Spread over the week" onto real days in Todoist.

* Each day has the minutes you can plan on it (`cap`, from `dayCapacity`), the minutes already on it (`load`), how
  many deep tasks are already on it (`deep`) and how many it takes (`deepMax`: 1 on a work day, 2 on a day off).
* Tasks go in willpower order, deep first (a stable sort, so equal ones keep their order).
* A deep task only looks at days still under their deep limit (`ok`). Of those, a task goes to the earliest day that
  stays at most 80% full with it (`roomy`), else the earliest that stays at most full (`room`).
* No such day: without `force` the task is homeless (you decide). With `force` (`spreadTasks`) it goes to the
  lightest day anyway (the lightest `ok` day if there is one, else the lightest day), the first of equally light days.

The 80% test is `5 * (load + dur) ≤ 4 * cap`, and "lighter" compares `load / max 1 cap` by cross-multiplying, so the
model has whole numbers only; `tests/lean-vectors.test.ts` checks the TypeScript gives the same answers.
-/
namespace Praxis.Spread

structure Day where
  cap : Nat
  load : Nat
  deep : Nat
  deepMax : Nat
  deriving Repr, DecidableEq

structure Task where
  id : Nat
  dur : Nat
  wp : Nat
  deriving Repr, DecidableEq

def Task.isDeep (t : Task) : Bool := t.wp == 3

/-- A deep task only goes to a day still under its deep limit. -/
def ok (t : Task) (d : Day) : Bool := !t.isDeep || decide (d.deep < d.deepMax)
/-- The day stays at most 80% full with the task. -/
def roomy (t : Task) (d : Day) : Bool := ok t d && decide (5 * (d.load + t.dur) ≤ 4 * d.cap)
/-- The day stays at most full with the task. -/
def room (t : Task) (d : Day) : Bool := ok t d && decide (d.load + t.dur ≤ d.cap)

/-- `d` is less full than `e` (`d.load / max 1 d.cap < e.load / max 1 e.cap`). -/
def lighter (d e : Day) : Bool := decide (d.load * max 1 e.cap < e.load * max 1 d.cap)

/-- The first of the lightest days, by index. -/
def lightestFrom (best : Nat) (bd : Day) : List (Nat × Day) → Nat
  | [] => best
  | (j, e) :: rest => if lighter e bd then lightestFrom j e rest else lightestFrom best bd rest

def lightest : List (Nat × Day) → Option Nat
  | [] => none
  | (i, d) :: rest => some (lightestFrom i d rest)

/-- Which day a task goes to, by index, or none. -/
def pick (force : Bool) (days : List Day) (t : Task) : Option Nat :=
  match days.findIdx? (roomy t) with
  | some i => some i
  | none =>
    match days.findIdx? (room t) with
    | some i => some i
    | none =>
      if force then lightest (if days.any (ok t) then days.enum.filter (fun p => ok t p.2) else days.enum)
      else none

def Day.add (t : Task) (d : Day) : Day :=
  { d with load := d.load + t.dur, deep := if t.isDeep then d.deep + 1 else d.deep }

structure State where
  days : List Day
  placed : List (Task × Nat)
  homeless : List Task

def step (force : Bool) (st : State) (t : Task) : State :=
  match pick force st.days t with
  | none => { st with homeless := st.homeless ++ [t] }
  | some i => { st with days := st.days.modify (Day.add t) i, placed := st.placed ++ [(t, i)] }

/-- Highest willpower first, keeping the given order among equals. -/
def order (tasks : List Task) : List Task := tasks.mergeSort fun a b => b.wp ≤ a.wp

def spread (force : Bool) (days : List Day) (tasks : List Task) : State :=
  (order tasks).foldl (step force) ⟨days, [], []⟩

/-! ## What is proved -/

/-! ### Choosing a day -/

theorem roomy_room {t : Task} {d : Day} (h : roomy t d = true) : room t d = true := by
  unfold roomy room at *; simp only [Bool.and_eq_true, decide_eq_true_eq] at *; exact ⟨h.1, by omega⟩

theorem lightestFrom_mem (l : List (Nat × Day)) : ∀ i d, (∃ e, (lightestFrom i d l, e) ∈ (i, d) :: l) := by
  induction l with
  | nil => intro i d; exact ⟨d, by simp [lightestFrom]⟩
  | cons p rest ih =>
    intro i d
    obtain ⟨j, e⟩ := p
    unfold lightestFrom
    split
    · obtain ⟨x, hx⟩ := ih j e; exact ⟨x, List.mem_cons_of_mem _ hx⟩
    · obtain ⟨x, hx⟩ := ih i d
      rcases List.mem_cons.1 hx with hx | hx
      · exact ⟨x, List.mem_cons.2 (Or.inl hx)⟩
      · exact ⟨x, List.mem_cons_of_mem _ (List.mem_cons_of_mem _ hx)⟩

theorem lightest_mem {l : List (Nat × Day)} {i : Nat} (h : lightest l = some i) : ∃ e, (i, e) ∈ l := by
  cases l with
  | nil => simp [lightest] at h
  | cons p rest =>
    obtain ⟨j, d⟩ := p
    simp only [lightest, Option.some.injEq] at h; subst h
    exact lightestFrom_mem rest j d

/-- The day picked is one of the days. -/
theorem pick_lt {force : Bool} {days : List Day} {t : Task} {i : Nat} (h : pick force days t = some i) :
    i < days.length := by
  unfold pick at h
  split at h
  · rename_i h1; simp at h; subst h; exact (List.findIdx?_eq_some_iff_findIdx_eq.1 h1).1
  · split at h
    · rename_i h2; simp at h; subst h; exact (List.findIdx?_eq_some_iff_findIdx_eq.1 h2).1
    · split at h
      · obtain ⟨e, he⟩ := lightest_mem h
        split at he
        · exact (List.mem_enum (List.mem_filter.1 he).1).1
        · exact (List.mem_enum he).1
      · simp at h

/-- When some day has room, the day picked has room (with `force` too): `force` only matters when none has. -/
theorem pick_room {force : Bool} {days : List Day} {t : Task} {i : Nat} (h : pick force days t = some i)
    (has : force = false ∨ ∃ d ∈ days, room t d = true) : ∃ d, days[i]? = some d ∧ room t d = true := by
  unfold pick at h
  split at h
  · rename_i h1; simp at h; subst h
    obtain ⟨hl, hp, -⟩ := List.findIdx?_eq_some_iff_getElem.1 h1
    exact ⟨_, List.getElem?_eq_getElem hl, roomy_room hp⟩
  · split at h
    · rename_i h2; simp at h; subst h
      obtain ⟨hl, hp, -⟩ := List.findIdx?_eq_some_iff_getElem.1 h2
      exact ⟨_, List.getElem?_eq_getElem hl, hp⟩
    · rename_i h2
      split at h
      · rcases has with hf | ⟨d, hd, hr⟩
        · simp_all
        · have := List.findIdx?_eq_none_iff.1 h2 d hd; simp_all
      · simp at h

/-- The earliest day that stays at most 80% full wins, whenever there is one. -/
theorem pick_roomy_first {force : Bool} {days : List Day} {t : Task} {i : Nat}
    (h : days.findIdx? (roomy t) = some i) : pick force days t = some i := by
  unfold pick; rw [h]

/-- Without `force`, a task finds no day only when no day has room for it. -/
theorem pick_none {days : List Day} {t : Task} (h : pick false days t = none) : ∀ d ∈ days, room t d = false := by
  unfold pick at h
  split at h
  · simp at h
  · split at h
    · simp at h
    · rename_i h2; exact List.findIdx?_eq_none_iff.1 h2

/-- With `force`, every task finds a day when there are days. -/
theorem pick_force {days : List Day} {t : Task} (hd : days ≠ []) : pick true days t ≠ none := by
  unfold pick
  split
  · simp
  · split
    · simp
    · simp only [if_true]
      intro h
      split at h
      · rename_i hany
        obtain ⟨d, hd, hok⟩ := List.any_eq_true.1 hany
        obtain ⟨i, hi⟩ := List.getElem_of_mem hd
        have : (i, d) ∈ (days.enum.filter fun p => ok t p.2) := by
          refine List.mem_filter.2 ⟨List.mem_enum_iff_getElem?.2 ?_, hok⟩
          obtain ⟨hl, rfl⟩ := hi; simp
        cases hl : (days.enum.filter fun p => ok t p.2) with
        | nil => simp_all
        | cons p rest => obtain ⟨j, e⟩ := p; simp [hl, lightest] at h
      · cases days with
        | nil => exact hd rfl
        | cons d rest => simp [List.enum, List.enumFrom, lightest] at h

/-! ### Running it -/

/-- What can change about a day while tasks are spread: its load and deep count only go up. Without `force`, a day
only takes a task it has room for, so it ends no fuller than its capacity and no deeper than its limit, unless it
started that way and took nothing. -/
def Kept (force : Bool) (d0 d : Day) : Prop :=
  d.cap = d0.cap ∧ d.deepMax = d0.deepMax ∧ d0.load ≤ d.load ∧ d0.deep ≤ d.deep ∧
  (force = false → (d.load ≤ d.cap ∨ d.load = d0.load) ∧ (d.deep ≤ d.deepMax ∨ d.deep = d0.deep))

theorem kept_refl (force : Bool) (d : Day) : Kept force d d := by
  unfold Kept; omega

theorem kept_add {force : Bool} {d0 d : Day} {t : Task} (hk : Kept force d0 d)
    (hr : force = false → room t d = true) : Kept force d0 (d.add t) := by
  unfold Kept Day.add at *
  obtain ⟨h1, h2, h3, h4, h5⟩ := hk
  refine ⟨h1, h2, by simp; omega, by simp; split <;> omega, ?_⟩
  intro hf
  have hr := hr hf
  unfold room ok at hr
  simp only [Bool.and_eq_true, Bool.or_eq_true, Bool.not_eq_true', decide_eq_true_eq] at hr
  simp only
  constructor
  · omega
  · split
    · rename_i hd; rcases hr.1 with h | h
      · simp [hd] at h
      · omega
    · rcases (h5 hf).2 with h | h <;> omega

/-- A day that has no room for a task still has none after taking another. -/
theorem room_add {t u : Task} {d : Day} (h : room t d = false) : room t (d.add u) = false := by
  unfold room ok Day.add at *
  simp only [Bool.and_eq_false_iff, Bool.or_eq_false_iff, Bool.not_eq_false', decide_eq_false_iff_not] at *
  rcases h with ⟨h1, h2⟩ | h
  · left; refine ⟨h1, ?_⟩; split <;> omega
  · right; omega

theorem step_len {force : Bool} {st : State} {t : Task} : (step force st t).days.length = st.days.length := by
  unfold step; split <;> simp

theorem step_onDay {force : Bool} {st : State} {t : Task} {n : Nat} (hl : st.days.length = n)
    (h : ∀ p ∈ st.placed, p.2 < n) : ∀ p ∈ (step force st t).placed, p.2 < n := by
  unfold step
  split
  · exact h
  · rename_i i hi
    intro p hp
    simp only [List.mem_append, List.mem_singleton] at hp
    rcases hp with hp | rfl
    · exact h p hp
    · have := pick_lt hi; simp; omega

theorem step_kept {force : Bool} {days0 : List Day} {st : State} {t : Task}
    (h : ∀ (i : Nat) (d0 : Day), days0[i]? = some d0 → ∃ d, st.days[i]? = some d ∧ Kept force d0 d) :
    ∀ (i : Nat) (d0 : Day), days0[i]? = some d0 → ∃ d, (step force st t).days[i]? = some d ∧ Kept force d0 d := by
  intro i d0 h0
  obtain ⟨d, hd, hk⟩ := h i d0 h0
  unfold step
  split
  · exact ⟨d, hd, hk⟩
  · rename_i j hj
    simp only
    by_cases hij : j = i
    · subst hij
      refine ⟨d.add t, by simp [List.getElem?_modify, hd], kept_add hk ?_⟩
      intro hf; subst hf
      obtain ⟨e, he, hr⟩ := pick_room hj (Or.inl rfl)
      rw [hd] at he; cases he; exact hr
    · exact ⟨d, by rw [List.getElem?_modify_ne _ _ hij]; exact hd, hk⟩

theorem mem_modify {f : Day → Day} {i : Nat} {l : List Day} {x : Day} (h : x ∈ l.modify f i) :
    x ∈ l ∨ ∃ y ∈ l, x = f y := by
  obtain ⟨k, hk, rfl⟩ := List.getElem_of_mem h
  have h1 : (l.modify f i)[k]? = some (l.modify f i)[k] := List.getElem?_eq_getElem hk
  rw [List.getElem?_modify] at h1
  have hk' : k < l.length := by simpa using hk
  rw [List.getElem?_eq_getElem hk'] at h1
  simp only [Option.map_eq_map, Option.map_some', Option.some.injEq] at h1
  split at h1
  · right; exact ⟨_, List.getElem_mem hk', h1.symm⟩
  · left; rw [← h1]; exact List.getElem_mem hk'

theorem step_full {st : State} {t : Task} (h : ∀ x ∈ st.homeless, ∀ d ∈ st.days, room x d = false) :
    ∀ x ∈ (step false st t).homeless, ∀ d ∈ (step false st t).days, room x d = false := by
  unfold step
  split
  · rename_i hn
    intro x hx d hd
    simp only [List.mem_append, List.mem_singleton] at hx
    rcases hx with hx | rfl
    · exact h x hx d hd
    · exact pick_none hn d hd
  · intro x hx d hd
    rcases mem_modify hd with hd | ⟨y, hy, rfl⟩
    · exact h x hx d hd
    · exact room_add (h x hx y hy)

theorem run_perm (force : Bool) : ∀ (l : List Task) (st : State),
    ((l.foldl (step force) st).placed.map Prod.fst ++ (l.foldl (step force) st).homeless).Perm
      (st.placed.map Prod.fst ++ st.homeless ++ l)
  | [], st => by simp
  | t :: ts, st => by
    refine (run_perm force ts (step force st t)).trans ?_
    unfold step
    split
    · simp
    · simp only [List.map_append, List.map_cons, List.map_nil, List.append_assoc, List.singleton_append]
      refine List.Perm.append_left _ ?_
      exact List.perm_middle.symm

theorem run_inv (force : Bool) (days0 : List Day) : ∀ (l : List Task) (st : State),
    st.days.length = days0.length →
    (∀ p ∈ st.placed, p.2 < days0.length) →
    (∀ (i : Nat) (d0 : Day), days0[i]? = some d0 → ∃ d, st.days[i]? = some d ∧ Kept force d0 d) →
    (force = false → ∀ x ∈ st.homeless, ∀ d ∈ st.days, room x d = false) →
    let r := l.foldl (step force) st
    r.days.length = days0.length ∧ (∀ p ∈ r.placed, p.2 < days0.length) ∧
    (∀ (i : Nat) (d0 : Day), days0[i]? = some d0 → ∃ d, r.days[i]? = some d ∧ Kept force d0 d) ∧
    (force = false → ∀ x ∈ r.homeless, ∀ d ∈ r.days, room x d = false)
  | [], st, h1, h2, h3, h4 => ⟨h1, h2, h3, h4⟩
  | t :: ts, st, h1, h2, h3, h4 => by
    apply run_inv force days0 ts (step force st t)
    · rw [step_len]; exact h1
    · exact step_onDay h1 h2
    · exact step_kept h3
    · intro hf; subst hf; exact step_full (h4 rfl)

theorem spread_inv (force : Bool) (days : List Day) (tasks : List Task) :
    let r := spread force days tasks
    r.days.length = days.length ∧ (∀ p ∈ r.placed, p.2 < days.length) ∧
    (∀ (i : Nat) (d0 : Day), days[i]? = some d0 → ∃ d, r.days[i]? = some d ∧ Kept force d0 d) ∧
    (force = false → ∀ x ∈ r.homeless, ∀ d ∈ r.days, room x d = false) :=
  run_inv force days _ _ rfl (by simp) (fun i d0 h => ⟨d0, h, kept_refl _ _⟩) (by simp)

/-! ### What spreading promises -/

/-- No task is lost or doubled: every task ends up on exactly one day, or homeless, once. -/
theorem every_task_once (force : Bool) (days : List Day) (tasks : List Task) :
    let r := spread force days tasks
    (r.placed.map Prod.fst ++ r.homeless).Perm tasks := by
  have := run_perm force (order tasks) ⟨days, [], []⟩
  simp only [List.map_nil, List.append_nil, List.nil_append] at this
  exact this.trans (List.mergeSort_perm _ _)

/-- Every task placed goes to one of the days given. -/
theorem placed_on_a_day (force : Bool) (days : List Day) (tasks : List Task) :
    ∀ p ∈ (spread force days tasks).placed, p.2 < days.length :=
  (spread_inv force days tasks).2.1

/-- Without `force`, no day ends over its capacity, or over its deep limit, because of what was spread onto it. -/
theorem no_day_overfilled (days : List Day) (tasks : List Task) :
    ∀ (i : Nat) (d0 : Day), days[i]? = some d0 → ∃ d, (spread false days tasks).days[i]? = some d ∧
      (d.load ≤ d0.cap ∨ d.load = d0.load) ∧ (d.deep ≤ d0.deepMax ∨ d.deep = d0.deep) := by
  intro i d0 h0
  obtain ⟨d, hd, h1, h2, -, -, h5⟩ := (spread_inv false days tasks).2.2.1 i d0 h0
  exact ⟨d, hd, by rw [← h1]; exact (h5 rfl).1, by rw [← h2]; exact (h5 rfl).2⟩

/-- Without `force`, a task is left homeless only when no day has room for it, even now. -/
theorem homeless_only_when_full (days : List Day) (tasks : List Task) :
    let r := spread false days tasks
    ∀ x ∈ r.homeless, ∀ d ∈ r.days, room x d = false :=
  (spread_inv false days tasks).2.2.2 rfl

/-- With `force` (`spreadTasks`), nothing is left homeless when there are days. -/
theorem force_places_all (days : List Day) (tasks : List Task) (hd : days ≠ []) :
    (spread true days tasks).homeless = [] := by
  suffices ∀ (l : List Task) (st : State), st.days ≠ [] → st.homeless = [] →
      (l.foldl (step true) st).homeless = [] from this _ _ hd rfl
  intro l
  induction l with
  | nil => intro st _ h; exact h
  | cons t ts ih =>
    intro st hd h
    apply ih
    · unfold step; split
      · exact hd
      · simp only [ne_eq, List.modify_eq_nil_iff]; exact hd
    · unfold step; split
      · rename_i hn; exact absurd hn (pick_force hd)
      · exact h

end Praxis.Spread
