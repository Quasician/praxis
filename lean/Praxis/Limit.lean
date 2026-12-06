/-!
# The day limit

A model of `overload` in `src/domain/load.ts`: when everything on today (repeating tasks included) adds up to more
than your daily limit, which tasks Praxis offers to move off the day.

* The day's load is every task's minutes added up. A limit of 0 switches it off; at or under the limit there is
  nothing to say.
* Some tasks stay (`keep`): a repeating task (its date is its rhythm), one due by a deadline today, one whose time
  today has already come, one tied to its day (a @cook-day task). A p1 (priority 4 in Todoist's numbers) stays too. The rest can move.
* The tasks that can move are ranked lowest priority first (no priority counts as 1), the longest first within a
  priority, keeping their order otherwise (a stable sort). Praxis takes them in that order until the day fits.

Which tasks count as `keep` is worked out from dates in the TypeScript; `tests/lean-vectors.test.ts` checks each
reason separately against this model.
-/
namespace Praxis.Limit

structure Task where
  id : Nat
  dur : Nat
  pri : Nat
  keep : Bool
  deriving Repr, DecidableEq

def Task.movable (t : Task) : Bool := !t.keep && t.pri != 4

def Task.rank (t : Task) : Nat := if t.pri = 0 then 1 else t.pri

/-- `a` may come before `b`: a lower priority, or the same and at least as long. -/
def first (a b : Task) : Bool := decide (a.rank < b.rank ∨ (a.rank = b.rank ∧ b.dur ≤ a.dur))

def load (ts : List Task) : Nat := (ts.map (·.dur)).sum

/-- The tasks that can move, in the order Praxis would move them. -/
def order (today : List Task) : List Task := (today.filter Task.movable).mergeSort first

/-- Takes tasks in order while the day is still over the limit. -/
def takeOver (limit : Nat) : Nat → List Task → List Task
  | _, [] => []
  | left, t :: ts => if left ≤ limit then [] else t :: takeOver limit (left - t.dur) ts

structure Over where
  load : Nat
  limit : Nat
  move : List Task

def overload (today : List Task) (limit : Nat) : Option Over :=
  if limit = 0 then none
  else if load today ≤ limit then none
  else some ⟨load today, limit, takeOver limit (load today) (order today)⟩

/-! ## What is proved -/

theorem load_cons (t : Task) (ts : List Task) : load (t :: ts) = t.dur + load ts := by
  simp [load]

theorem takeOver_prefix (limit : Nat) : ∀ (left : Nat) (l : List Task), takeOver limit left l <+: l
  | _, [] => by simp [takeOver]
  | left, t :: ts => by
    unfold takeOver
    split
    · exact List.nil_prefix
    · exact (List.prefix_cons_inj t).2 (takeOver_prefix limit _ ts)

/-- Either what is left fits, or every task was taken. -/
theorem takeOver_fits (limit : Nat) : ∀ (left : Nat) (l : List Task),
    left - load (takeOver limit left l) ≤ limit ∨ takeOver limit left l = l
  | _, [] => by simp [takeOver]
  | left, t :: ts => by
    unfold takeOver
    split
    · left; simp [load]; omega
    · rcases takeOver_fits limit (left - t.dur) ts with h | h
      · left; rw [load_cons]; omega
      · right; rw [h]

/-- Each task taken was needed: before the last one went, the day was still over. -/
theorem takeOver_needed (limit : Nat) : ∀ (left : Nat) (l : List Task), takeOver limit left l ≠ [] →
    limit < left - load (takeOver limit left l).dropLast
  | _, [] => by simp [takeOver]
  | left, t :: ts => by
    unfold takeOver
    split
    · simp
    · rename_i h
      intro _
      cases hr : takeOver limit (left - t.dur) ts with
      | nil => simp [load]; omega
      | cons u us =>
        have := takeOver_needed limit (left - t.dur) ts (by simp [hr])
        rw [hr] at this
        rw [List.dropLast_cons₂, load_cons]; omega

/-- Nothing is said with the limit off, or at or under it. -/
theorem quiet_under_limit (today : List Task) (limit : Nat) (h : limit = 0 ∨ load today ≤ limit) :
    overload today limit = none := by
  unfold overload; rcases h with h | h <;> simp [h]

/-- Over the limit, Praxis always says so (even when nothing can move). -/
theorem speaks_over_limit (today : List Task) (limit : Nat) (h0 : limit ≠ 0) (h : limit < load today) :
    ∃ o, overload today limit = some o ∧ o.load = load today ∧ o.limit = limit := by
  unfold overload; simp [h0, Nat.not_le.2 h]

/-- The tasks to move are the start of the movable ones, ranked as described: never a repeating task, a p1, one due
by a deadline today or one whose time has come, and each task at most once. -/
theorem moves_lowest_first {today : List Task} {limit : Nat} {o : Over} (h : overload today limit = some o) :
    o.move <+: order today ∧ (order today).Perm (today.filter Task.movable) := by
  unfold overload at h
  split at h; · simp at h
  split at h; · simp at h
  simp only [Option.some.injEq] at h; subst h
  exact ⟨takeOver_prefix _ _ _, List.mergeSort_perm _ _⟩

theorem moves_only_movable {today : List Task} {limit : Nat} {o : Over} (h : overload today limit = some o) :
    ∀ t ∈ o.move, t ∈ today ∧ t.movable = true := by
  intro t ht
  obtain ⟨hp, hperm⟩ := moves_lowest_first h
  have := hperm.mem_iff.1 (hp.sublist.subset ht)
  exact List.mem_filter.1 this

/-- The ranking: lowest priority first, the longest first within a priority. -/
theorem order_ranked (today : List Task) : (order today).Pairwise (fun a b => first a b = true) := by
  apply List.sorted_mergeSort
  · intro a b c; unfold first; simp only [decide_eq_true_eq]; omega
  · intro a b; unfold first; simp only [Bool.or_eq_true, decide_eq_true_eq]; omega

/-- After moving them the day fits, unless even moving everything that can move wouldn't make it fit. -/
theorem fits_after_moving {today : List Task} {limit : Nat} {o : Over} (h : overload today limit = some o) :
    o.load - load o.move ≤ limit ∨ o.move = order today := by
  unfold overload at h
  split at h; · simp at h
  split at h; · simp at h
  simp only [Option.some.injEq] at h; subst h
  exact takeOver_fits _ _ _

/-- No more is moved than needed: without the last task moved, the day would still be over. -/
theorem moves_no_more_than_needed {today : List Task} {limit : Nat} {o : Over} (h : overload today limit = some o)
    (hm : o.move ≠ []) : limit < o.load - load o.move.dropLast := by
  unfold overload at h
  split at h; · simp at h
  split at h; · simp at h
  simp only [Option.some.injEq] at h; subst h
  exact takeOver_needed _ _ _ hm

end Praxis.Limit
