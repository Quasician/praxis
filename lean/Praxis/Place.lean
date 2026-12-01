import Praxis.Free

/-!
# The auto-planner

A model of how `buildPlan` in `src/domain/planner.ts` places tasks in free time.

* `fitsIn` (the same name in the TypeScript): for each free piece, and each allowed range (a time window, or the
  normal day), the earliest start there (rounded up to 5 minutes) and the latest end, when the task fits. Sorted by
  start, keeping the free pieces' order for equal starts.
* `carve` (the same name in the TypeScript): once a task is placed at `start`, its free piece is replaced by what
  is left before it and after it, each kept only if it is at least 15 minutes once the gap is taken off.
* `run`: tasks in rank order. A task goes unplaced if it would take the planned time over the budget, or if the
  chooser finds no place; otherwise it is placed and its piece carved.

The real planner chooses a place in several ways (a time window, near your peak hours, keeping room for windows still
waiting, a seam between contexts). The proofs below hold for **any** chooser that only ever picks a start inside a
current free piece with room for the whole task (`Good`), so they cover every one of those ways. `firstFit`, the
earliest place inside the day, is the plain case; `tests/lean-vectors.test.ts` checks `buildPlan` against it.
-/

namespace Praxis.Place
open Praxis.Free

/-! ## Where a task fits -/

/-- A place a task fits: the free piece's index, and the earliest start and latest end there. -/
structure Fit where
  slot : Nat
  a : Nat
  z : Nat
  deriving Repr, DecidableEq

def fitsSlot (dur : Nat) (allowed : Option (List Iv)) (slot : Nat) (f : Iv) : List Fit :=
  (allowed.getD [f]).filterMap fun r =>
    let a := ceil5 (max f.1 r.1)
    let z := min f.2 r.2
    if a + dur ≤ z then some ⟨slot, a, z⟩ else none

def fitsFrom (dur : Nat) (allowed : Option (List Iv)) : Nat → List Iv → List Fit
  | _, [] => []
  | i, f :: fs => fitsSlot dur allowed i f ++ fitsFrom dur allowed (i + 1) fs

/-- Inserts after every fit that starts no later (so equal starts keep their order, as a stable sort does). -/
def insertFit (x : Fit) : List Fit → List Fit
  | [] => [x]
  | y :: ys => if x.a < y.a then x :: y :: ys else y :: insertFit x ys

def sortFits (l : List Fit) : List Fit := l.foldl (fun acc x => insertFit x acc) []

/-- Where `dur` minutes fit in the free time, inside `allowed` (`none`: anywhere). -/
def fitsIn (free : List Iv) (dur : Nat) (allowed : Option (List Iv)) : List Fit :=
  sortFits (fitsFrom dur allowed 0 free)

/-! ## Carving out a placed task -/

/-- What is left of free piece `f` around a task placed at `start`, with `gap` minutes kept clear each side. -/
def pieces (f : Iv) (start dur gap : Nat) : List Iv :=
  (if f.1 + gap + 15 ≤ start then [(f.1, start - gap)] else []) ++
  (if start + dur + gap + 15 ≤ f.2 then [(ceil5 (start + dur + gap), f.2)] else [])

def carve (free : List Iv) (slot start dur gap : Nat) : List Iv :=
  match free[slot]? with
  | none => free
  | some f => free.take slot ++ pieces f start dur gap ++ free.drop (slot + 1)

/-! ## Planning -/

structure Task where
  id : Nat
  dur : Nat

structure Block where
  id : Nat
  start : Nat
  dur : Nat

def Block.iv (b : Block) : Iv := (b.start, b.start + b.dur)

structure State where
  free : List Iv
  placed : List Block
  unplaced : List Nat
  used : Nat

/-- Picks where a task of `dur` minutes goes in the free time: a piece's index and a start, or nowhere. -/
abbrev Chooser := List Iv → Nat → Option (Nat × Nat)

/-- A chooser only picks a start inside a current free piece, with room there for the whole task. -/
def Good (choose : Chooser) : Prop :=
  ∀ free dur slot start, choose free dur = some (slot, start) →
    ∃ f, free[slot]? = some f ∧ f.1 ≤ start ∧ start + dur ≤ f.2

def step (choose : Chooser) (budget gap : Nat) (st : State) (t : Task) : State :=
  if budget < st.used + t.dur then { st with unplaced := st.unplaced ++ [t.id] } else
  match choose st.free t.dur with
  | none => { st with unplaced := st.unplaced ++ [t.id] }
  | some (slot, start) =>
    { free := carve st.free slot start t.dur gap
      placed := st.placed ++ [⟨t.id, start, t.dur⟩]
      unplaced := st.unplaced
      used := st.used + t.dur }

def run (choose : Chooser) (budget gap : Nat) (free : List Iv) (tasks : List Task) : State :=
  tasks.foldl (step choose budget gap) ⟨free, [], [], 0⟩

/-- The earliest place inside the day `(lo, hi)`. -/
def firstFit (lo hi : Nat) : Chooser := fun free dur =>
  match fitsIn free dur (some [(lo, hi)]) with
  | [] => none
  | x :: _ => some (x.slot, x.a)

/-! ## What is proved: where a task fits -/

theorem mem_insertFit {x y : Fit} : ∀ {l : List Fit}, x ∈ insertFit y l → x = y ∨ x ∈ l
  | [], h => by simp [insertFit] at h; exact Or.inl h
  | z :: zs, h => by
    unfold insertFit at h
    split at h
    · simpa using h
    · rcases List.mem_cons.1 h with h | h
      · exact Or.inr (h ▸ List.mem_cons_self _ _)
      · rcases mem_insertFit h with h | h
        · exact Or.inl h
        · exact Or.inr (List.mem_cons_of_mem _ h)

theorem mem_foldl_insertFit {x : Fit} : ∀ (l acc : List Fit),
    x ∈ l.foldl (fun acc x => insertFit x acc) acc → x ∈ acc ∨ x ∈ l
  | [], acc, h => Or.inl h
  | y :: ys, acc, h => by
    rcases mem_foldl_insertFit ys _ h with h | h
    · rcases mem_insertFit h with h | h
      · exact Or.inr (h ▸ List.mem_cons_self _ _)
      · exact Or.inl h
    · exact Or.inr (List.mem_cons_of_mem _ h)

theorem mem_sortFits {x : Fit} (l : List Fit) (h : x ∈ sortFits l) : x ∈ l := by
  rcases mem_foldl_insertFit l [] h with h | h
  · simp at h
  · exact h

/-- What a fit promises: a real free piece, starting on a 5-minute mark inside it, room for the whole task, and
inside an allowed range when there are some. -/
def FitOk (free : List Iv) (dur : Nat) (allowed : Option (List Iv)) (x : Fit) : Prop :=
  ∃ f, free[x.slot]? = some f ∧ f.1 ≤ x.a ∧ x.a + dur ≤ x.z ∧ x.z ≤ f.2 ∧ x.a % 5 = 0 ∧
    ∀ rs, allowed = some rs → ∃ r ∈ rs, r.1 ≤ x.a ∧ x.z ≤ r.2

theorem fitsFrom_ok (dur : Nat) (allowed : Option (List Iv)) :
    ∀ (fs : List Iv) (i : Nat) (x : Fit), x ∈ fitsFrom dur allowed i fs →
      i ≤ x.slot ∧ FitOk fs dur allowed { x with slot := x.slot - i } := by
  intro fs
  induction fs with
  | nil => intro i x h; simp [fitsFrom] at h
  | cons f fs ih =>
    intro i x h
    simp only [fitsFrom, List.mem_append] at h
    rcases h with h | h
    · unfold fitsSlot at h
      obtain ⟨r, hr, hx⟩ := List.mem_filterMap.1 h
      simp only at hx
      split at hx
      · rename_i hle
        cases hx
        refine ⟨Nat.le_refl _, f, by simp, ?_, hle, Nat.min_le_left _ _, ceil5_mod _, ?_⟩
        · exact Nat.le_trans (Nat.le_max_left _ _) (le_ceil5 _)
        · intro rs hrs
          subst hrs
          exact ⟨r, by simpa using hr, Nat.le_trans (Nat.le_max_right _ _) (le_ceil5 _), Nat.min_le_right _ _⟩
      · cases hx
    · obtain ⟨hi, g, hg, rest⟩ := ih (i + 1) x h
      refine ⟨by omega, g, ?_, rest⟩
      have : x.slot - i = (x.slot - (i + 1)) + 1 := by omega
      simp only at hg ⊢
      rw [this]; simpa using hg

/-- Every place `fitsIn` offers is inside a free piece (and the allowed ranges), with room for the whole task. -/
theorem fitsIn_ok (free : List Iv) (dur : Nat) (allowed : Option (List Iv)) :
    ∀ x ∈ fitsIn free dur allowed, FitOk free dur allowed x := by
  intro x hx
  have := (fitsFrom_ok dur allowed free 0 x (mem_sortFits _ hx)).2
  simpa using this

theorem firstFit_good (lo hi : Nat) : Good (firstFit lo hi) := by
  intro free dur slot start h
  unfold firstFit at h
  split at h
  · cases h
  · rename_i x xs hfit
    cases h
    obtain ⟨f, hf, h1, h2, h3, -⟩ := fitsIn_ok free dur _ x (by rw [hfit]; exact List.mem_cons_self _ _)
    exact ⟨f, hf, h1, by omega⟩

/-- The earliest place it finds is inside the day. -/
theorem firstFit_in_day (lo hi : Nat) (free : List Iv) (dur slot start : Nat)
    (h : firstFit lo hi free dur = some (slot, start)) : lo ≤ start ∧ start + dur ≤ hi := by
  unfold firstFit at h
  split at h
  · cases h
  · rename_i x xs hfit
    cases h
    obtain ⟨f, -, -, h2, -, -, hr⟩ := fitsIn_ok free dur _ x (by rw [hfit]; exact List.mem_cons_self _ _)
    obtain ⟨r, hr, h4, h5⟩ := hr _ rfl
    simp at hr; subst hr; simp only at *; omega

/-! ## What is proved: no task is dropped -/

theorem run_perm (choose : Chooser) (budget gap : Nat) (tasks : List Task) :
    ∀ st : State, ((tasks.foldl (step choose budget gap) st).placed.map Block.id ++
      (tasks.foldl (step choose budget gap) st).unplaced).Perm
      (st.placed.map Block.id ++ st.unplaced ++ tasks.map Task.id) := by
  induction tasks with
  | nil => intro st; simp
  | cons t ts ih =>
    intro st
    rw [List.foldl_cons]
    refine (ih _).trans ?_
    unfold step
    split
    · simp
    · split
      · simp
      · simp only [List.map_append, List.map_cons, List.map_nil, List.append_assoc, List.cons_append,
          List.nil_append, List.map]
        apply List.Perm.append_left
        exact List.perm_middle.symm

/-- Every task ends up either placed or unplaced, exactly once: none is dropped, none is planned twice. -/
theorem every_task_kept (choose : Chooser) (budget gap : Nat) (free : List Iv) (tasks : List Task) :
    let st := run choose budget gap free tasks
    (st.placed.map Block.id ++ st.unplaced).Perm (tasks.map Task.id) := by
  simpa [run] using run_perm choose budget gap tasks ⟨free, [], [], 0⟩

theorem nat_sum_append : ∀ (l m : List Nat), (l ++ m).sum = l.sum + m.sum
  | [], m => by simp
  | x :: xs, m => by simp [nat_sum_append xs m]; omega

/-- The planned time never goes over the budget. -/
theorem within_budget (choose : Chooser) (budget gap : Nat) (free : List Iv) (tasks : List Task) :
    ((run choose budget gap free tasks).placed.map Block.dur).sum ≤ budget := by
  suffices ∀ st : State, (st.placed.map Block.dur).sum = st.used → st.used ≤ budget →
      let st' := tasks.foldl (step choose budget gap) st
      (st'.placed.map Block.dur).sum = st'.used ∧ st'.used ≤ budget by
    have := this ⟨free, [], [], 0⟩ rfl (Nat.zero_le _)
    simp only [run] at *; omega
  induction tasks with
  | nil => intro st h1 h2; exact ⟨h1, h2⟩
  | cons t ts ih =>
    intro st h1 h2
    apply ih
    · unfold step; split
      · exact h1
      · split
        · exact h1
        · simp only [List.map_append, nat_sum_append, List.map_cons, List.map_nil, List.sum_cons, List.sum_nil, h1]; omega
    · unfold step; split
      · exact h2
      · split
        · exact h2
        · simp only; omega

/-! ## What is proved: nothing is double-booked -/

theorem apart_symm {p q : Iv} (h : Apart p q) : Apart q p := by unfold Apart at *; omega

theorem apart_of_within {p q f : Iv} (h : Apart p f) (hw : Within q f) : Apart p q := by
  unfold Apart Within at *; omega

theorem split_at {α} : ∀ (l : List α) (i : Nat) (x : α), l[i]? = some x → l = l.take i ++ x :: l.drop (i + 1)
  | [], _, _, h => by simp at h
  | y :: ys, 0, x, h => by simp at h; simp [h]
  | y :: ys, i + 1, x, h => by
    simp at h
    simp only [List.take_succ_cons, List.drop_succ_cons, List.cons_append]
    exact congrArg _ (split_at ys i x h)

theorem pieces_spec {f : Iv} {start dur gap : Nat} (h1 : f.1 ≤ start) (h2 : start + dur ≤ f.2) :
    (∀ p ∈ pieces f start dur gap, Within p f ∧ Apart p (start, start + dur)) ∧
    (pieces f start dur gap).Pairwise Before := by
  have := le_ceil5 (start + dur + gap)
  unfold pieces Within Apart Before
  constructor
  · intro p hp
    simp only [List.mem_append] at hp
    rcases hp with hp | hp <;> (split at hp <;> simp at hp) <;> subst hp <;> simp only <;> omega
  · rw [List.pairwise_append]
    refine ⟨by split <;> simp, by split <;> simp, ?_⟩
    intro p hp q hq
    split at hp <;> split at hq <;> simp at hp hq <;> subst hp hq <;> simp only <;> omega

/-- What stays true while planning, for the free time the plan started from (`free0`). -/
structure Inv (free0 : List Iv) (st : State) : Prop where
  ordered : st.free.Pairwise Before
  freeWithin : ∀ f ∈ st.free, ∃ g ∈ free0, Within f g
  placedApartFree : ∀ p ∈ st.placed, ∀ f ∈ st.free, Apart p.iv f
  placedApart : st.placed.Pairwise fun p q => Apart p.iv q.iv
  placedWithin : ∀ p ∈ st.placed, ∃ g ∈ free0, Within p.iv g

theorem inv_step (choose : Chooser) (hc : Good choose) (budget gap : Nat) (free0 : List Iv) (st : State)
    (t : Task) (h : Inv free0 st) : Inv free0 (step choose budget gap st t) := by
  unfold step
  split
  · exact ⟨h.ordered, h.freeWithin, h.placedApartFree, h.placedApart, h.placedWithin⟩
  split
  · exact ⟨h.ordered, h.freeWithin, h.placedApartFree, h.placedApart, h.placedWithin⟩
  rename_i _ slot start hch
  obtain ⟨f0, hf0, hs1, hs2⟩ := hc _ _ _ _ hch
  have hsplit := split_at _ _ _ hf0
  have hcarve : carve st.free slot start t.dur gap =
      st.free.take slot ++ pieces f0 start t.dur gap ++ st.free.drop (slot + 1) := by
    unfold carve; rw [hf0]
  obtain ⟨hpw, hpo⟩ := pieces_spec (gap := gap) hs1 hs2
  -- The free time, split around the piece the task goes in.
  have hord := h.ordered
  rw [hsplit, List.pairwise_append, List.pairwise_cons] at hord
  obtain ⟨hL, ⟨hf0R, hR⟩, hLf⟩ := hord
  have hmem : ∀ x, x ∈ st.free.take slot ∨ x ∈ st.free.drop (slot + 1) → x ∈ st.free := by
    intro x hx; rw [hsplit]; simp only [List.mem_append, List.mem_cons]; rcases hx with hx | hx <;> simp [hx]
  have hf0mem : f0 ∈ st.free := by rw [hsplit]; simp
  let b : Block := ⟨t.id, start, t.dur⟩
  have hbW : Within b.iv f0 := by unfold Within Block.iv; simp only; omega
  -- The new block is apart from every piece of free time left.
  have hbFree : ∀ f ∈ carve st.free slot start t.dur gap, Apart b.iv f := by
    rw [hcarve]; intro f hf
    simp only [List.mem_append] at hf
    rcases hf with (hf | hf) | hf
    · have := hLf f hf f0 (List.mem_cons_self _ _)
      unfold Apart Before Within Block.iv at *; simp only at *; omega
    · exact apart_symm (hpw f hf).2
    · have := hf0R f hf
      unfold Apart Before Within Block.iv at *; simp only at *; omega
  refine ⟨?_, ?_, ?_, ?_, ?_⟩
  · -- still in order
    show (carve st.free slot start t.dur gap).Pairwise Before
    rw [hcarve, List.pairwise_append, List.pairwise_append]
    refine ⟨⟨hL, hpo, ?_⟩, hR, ?_⟩
    · intro x hx y hy
      have := hLf x hx f0 (List.mem_cons_self _ _)
      have := (hpw y hy).1
      unfold Before Within at *; omega
    · intro x hx y hy
      simp only [List.mem_append] at hx
      rcases hx with hx | hx
      · exact hLf x hx y (List.mem_cons_of_mem _ hy)
      · have := (hpw x hx).1
        have := hf0R y hy
        unfold Before Within at *; omega
  · -- still within the free time the plan started from
    show ∀ f ∈ carve st.free slot start t.dur gap, ∃ g ∈ free0, Within f g
    rw [hcarve]; intro f hf
    simp only [List.mem_append] at hf
    rcases hf with (hf | hf) | hf
    · exact h.freeWithin f (hmem f (Or.inl hf))
    · obtain ⟨g, hg, hw⟩ := h.freeWithin f0 hf0mem
      have := (hpw f hf).1
      exact ⟨g, hg, by unfold Within at *; omega⟩
    · exact h.freeWithin f (hmem f (Or.inr hf))
  · -- every block is apart from the free time left
    show ∀ p ∈ st.placed ++ [b], ∀ f ∈ carve st.free slot start t.dur gap, Apart p.iv f
    intro p hp f hf
    rcases List.mem_append.1 hp with hp | hp
    · have hpf := h.placedApartFree p hp
      rw [hcarve] at hf
      simp only [List.mem_append] at hf
      rcases hf with (hf | hf) | hf
      · exact hpf f (hmem f (Or.inl hf))
      · exact apart_of_within (hpf f0 hf0mem) (hpw f hf).1
      · exact hpf f (hmem f (Or.inr hf))
    · simp at hp; subst hp; exact hbFree f hf
  · -- no two blocks overlap
    show (st.placed ++ [b]).Pairwise fun p q => Apart p.iv q.iv
    rw [List.pairwise_append]
    refine ⟨h.placedApart, by simp, ?_⟩
    intro p hp q hq
    simp at hq; subst hq
    exact apart_of_within (h.placedApartFree p hp f0 hf0mem) hbW
  · -- every block is inside the free time the plan started from
    show ∀ p ∈ st.placed ++ [b], ∃ g ∈ free0, Within p.iv g
    intro p hp
    rcases List.mem_append.1 hp with hp | hp
    · exact h.placedWithin p hp
    · simp at hp; subst hp
      obtain ⟨g, hg, hw⟩ := h.freeWithin f0 hf0mem
      exact ⟨g, hg, by unfold Within at *; omega⟩

theorem inv_run (choose : Chooser) (hc : Good choose) (budget gap : Nat) (free0 : List Iv)
    (h0 : free0.Pairwise Before) (tasks : List Task) : Inv free0 (run choose budget gap free0 tasks) := by
  unfold run
  suffices ∀ st, Inv free0 st → Inv free0 (tasks.foldl (step choose budget gap) st) from
    this _ ⟨h0, fun f hf => ⟨f, hf, Nat.le_refl _, Nat.le_refl _⟩, by simp, by simp, by simp⟩
  induction tasks with
  | nil => intro st h; exact h
  | cons t ts ih => intro st h; exact ih _ (inv_step choose hc budget gap free0 st t h)

/-- For any good chooser: no two planned tasks overlap, and each is inside the free time it started from. -/
theorem no_double_booking (choose : Chooser) (hc : Good choose) (budget gap : Nat) (free : List Iv)
    (h0 : free.Pairwise Before) (tasks : List Task) :
    let st := run choose budget gap free tasks
    st.placed.Pairwise (fun p q => Apart p.iv q.iv) ∧ ∀ p ∈ st.placed, ∃ g ∈ free, Within p.iv g :=
  let h := inv_run choose hc budget gap free h0 tasks
  ⟨h.placedApart, h.placedWithin⟩

/-- The whole day, put together: planning into the free time `subtractBusy` leaves, with any good chooser, no two
tasks overlap, none overlaps a busy block, and each stays inside the planning window. -/
theorem plan_respects_busy (choose : Chooser) (hc : Good choose) (budget gap lo hi : Nat) (busy : List Iv)
    (hb : ∀ b ∈ busy, b.1 ≤ b.2) (tasks : List Task) :
    let st := run choose budget gap (subtractBusy lo hi busy) tasks
    st.placed.Pairwise (fun p q => Apart p.iv q.iv) ∧
    ∀ p ∈ st.placed, (∀ b ∈ busy, Apart p.iv b) ∧ lo ≤ p.start ∧ p.start + p.dur ≤ hi := by
  obtain ⟨h1, h2⟩ := no_double_booking choose hc budget gap _ (free_ordered lo hi busy hb) tasks
  refine ⟨h1, fun p hp => ?_⟩
  obtain ⟨g, hg, hw⟩ := h2 p hp
  have hin := free_inside_window lo hi busy g hg
  refine ⟨fun b hbm => ?_, ?_, ?_⟩
  · have := free_apart_from_busy lo hi busy g hg b hbm
    exact apart_symm (apart_of_within (apart_symm this) hw)
  · unfold Within Block.iv at hw; simp only at hw; omega
  · unfold Within Block.iv at hw; simp only at hw; omega

end Praxis.Place
