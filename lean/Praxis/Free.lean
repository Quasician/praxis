/-!
# Free time

A model of `subtractBusy` in `src/domain/planner.ts`. Times are whole minutes of the day, and an interval `(a, z)`
covers the minutes from `a` up to (not including) `z`.

* Start with the window `(from, to)`, or nothing if it is empty.
* Each busy block `(bs, be)` cuts every free piece it touches into the part before it and the part after it. A piece
  it doesn't touch (`be ≤ a` or `bs ≥ z`) stays as it is.
* At the end each piece's start is rounded up to the next 5 minutes, and pieces shorter than 15 minutes are dropped.

`tests/lean-vectors.test.ts` checks that the TypeScript gives the same answers on generated examples.
-/
namespace Praxis.Free

/-- An interval of minutes `[start, end)`. -/
abbrev Iv := Nat × Nat

/-- Rounds up to the next multiple of 5 (`ceilTo(m, 5)`). -/
def ceil5 (m : Nat) : Nat := (m + 4) / 5 * 5

/-- Two intervals don't overlap: one ends before (or as) the other starts. -/
def Apart (p q : Iv) : Prop := p.2 ≤ q.1 ∨ q.2 ≤ p.1

/-- `p` lies within `q`. -/
def Within (p q : Iv) : Prop := q.1 ≤ p.1 ∧ p.2 ≤ q.2

/-- `p` comes before `q` (it ends before or as `q` starts). -/
def Before (p q : Iv) : Prop := p.2 ≤ q.1

/-- One busy block cuts one free piece. -/
def cut (b f : Iv) : List Iv :=
  if b.2 ≤ f.1 ∨ f.2 ≤ b.1 then [f] else [(f.1, b.1), (b.2, f.2)]

/-- Every busy block, in turn, cuts every free piece. -/
def cutAll (start : List Iv) (busy : List Iv) : List Iv :=
  busy.foldl (fun free b => free.flatMap (cut b)) start

def tidy (free : List Iv) : List Iv :=
  (free.map fun f => (ceil5 f.1, f.2)).filter fun f => f.1 + 15 ≤ f.2

def subtractBusy (lo hi : Nat) (busy : List Iv) : List Iv :=
  tidy (cutAll (if lo < hi then [(lo, hi)] else []) busy)

/-! ## What is proved -/

theorem le_ceil5 (m : Nat) : m ≤ ceil5 m := by
  unfold ceil5; have := Nat.div_add_mod (m + 4) 5; have := Nat.mod_lt (m + 4) (show 5 > 0 by decide); omega

theorem ceil5_mod (m : Nat) : ceil5 m % 5 = 0 := by unfold ceil5; exact Nat.mul_mod_left _ _

/-- Each piece a cut leaves is within the piece it was cut from, and apart from the block that cut it. -/
theorem cut_within {b f p : Iv} (h : p ∈ cut b f) : Within p f ∧ Apart p b := by
  unfold cut at h; unfold Within Apart
  split at h
  · simp at h; subst h; omega
  · simp at h; rcases h with h | h <;> subst h <;> simp <;> omega

/-- What the cuts leave is apart from every busy block and within the pieces it started from. -/
theorem cutAll_spec (busy : List Iv) : ∀ (start : List Iv) (p : Iv), p ∈ cutAll start busy →
    (∃ s ∈ start, Within p s) ∧ ∀ b ∈ busy, Apart p b := by
  induction busy with
  | nil => intro start p h; exact ⟨⟨p, h, Nat.le_refl _, Nat.le_refl _⟩, by simp⟩
  | cons b bs ih =>
    intro start p h
    obtain ⟨⟨s, hs, hw⟩, hap⟩ := ih _ p h
    obtain ⟨f, hf, hsf⟩ := List.mem_flatMap.1 hs
    have ⟨hw2, hb⟩ := cut_within hsf
    refine ⟨⟨f, hf, ?_⟩, ?_⟩
    · unfold Within at *; omega
    · intro c hc
      rcases List.mem_cons.1 hc with rfl | hc
      · unfold Apart Within at *; omega
      · exact hap c hc

/-- Free time never overlaps a busy block. -/
theorem free_apart_from_busy (lo hi : Nat) (busy : List Iv) :
    ∀ p ∈ subtractBusy lo hi busy, ∀ b ∈ busy, Apart p b := by
  intro p hp b hb
  unfold subtractBusy tidy at hp
  obtain ⟨hp, -⟩ := List.mem_filter.1 hp
  obtain ⟨q, hq, rfl⟩ := List.mem_map.1 hp
  have := (cutAll_spec busy _ q hq).2 b hb
  have := le_ceil5 q.1
  unfold Apart at *; simp only at *; omega

/-- Free time stays inside the window, starts on a 5-minute mark and is at least 15 minutes long. -/
theorem free_inside_window (lo hi : Nat) (busy : List Iv) :
    ∀ p ∈ subtractBusy lo hi busy, lo ≤ p.1 ∧ p.2 ≤ hi ∧ p.1 % 5 = 0 ∧ p.1 + 15 ≤ p.2 := by
  intro p hp
  unfold subtractBusy tidy at hp
  obtain ⟨hp, hlen⟩ := List.mem_filter.1 hp
  obtain ⟨q, hq, rfl⟩ := List.mem_map.1 hp
  obtain ⟨⟨s, hs, hw⟩, -⟩ := cutAll_spec busy _ q hq
  have : s = (lo, hi) := by split at hs <;> simp_all
  subst this
  have := le_ceil5 q.1
  have := ceil5_mod q.1
  simp at hlen
  unfold Within at hw; simp only at *; omega

/-- Cutting keeps free time in order, as long as no busy block ends before it starts. -/
theorem cut_ordered {b f : Iv} (hb : b.1 ≤ b.2) : (cut b f).Pairwise Before := by
  unfold cut Before; split <;> simp <;> omega

theorem flatMap_ordered (b : Iv) (hb : b.1 ≤ b.2) :
    ∀ l : List Iv, l.Pairwise Before → (l.flatMap (cut b)).Pairwise Before := by
  intro l
  induction l with
  | nil => simp
  | cons f fs ih =>
    intro h
    rw [List.pairwise_cons] at h
    rw [List.flatMap_cons, List.pairwise_append]
    refine ⟨cut_ordered hb, ih h.2, ?_⟩
    intro p hp q hq
    obtain ⟨g, hg, hqg⟩ := List.mem_flatMap.1 hq
    have h1 := (cut_within hp).1
    have h2 := (cut_within hqg).1
    have h3 := h.1 g hg
    unfold Within Before at *; omega

theorem cutAll_ordered (busy : List Iv) (hb : ∀ b ∈ busy, b.1 ≤ b.2) :
    ∀ start : List Iv, start.Pairwise Before → (cutAll start busy).Pairwise Before := by
  induction busy with
  | nil => intro start h; exact h
  | cons b bs ih =>
    intro start h
    exact ih (fun c hc => hb c (List.mem_cons_of_mem _ hc)) _
      (flatMap_ordered b (hb b (List.mem_cons_self _ _)) _ h)

/-- Free time comes in order, each piece ending before the next starts (so no two pieces overlap). -/
theorem free_ordered (lo hi : Nat) (busy : List Iv) (hb : ∀ b ∈ busy, b.1 ≤ b.2) :
    (subtractBusy lo hi busy).Pairwise Before := by
  unfold subtractBusy tidy
  apply List.Pairwise.filter
  rw [List.pairwise_map]
  apply (cutAll_ordered busy hb _ (by split <;> simp)).imp
  intro p q h
  have := le_ceil5 q.1
  unfold Before at *; simp only; omega

end Praxis.Free
