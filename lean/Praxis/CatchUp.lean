import Praxis.Spread

/-!
# Catching up after falling behind

A model of `nextTurn` and `catchUpPlan` in `src/domain/catchup.ts`, and of what catching up does with them
(`catchUpMoves` there, run by `src/data/catchup.ts`): the first time Praxis opens on a day, whatever was left on past
days is sorted by one rule.

* A repeat that comes round often (every `n ≤ 7` days, or on set weekdays) is recorded missed and **waits for its next
  turn**: the first day of its own rhythm that is today or later, after the day it was due, and not a turn earlier
  today whose time has already gone (`nextTurn`). Its usual time of day is kept, so the model only needs the day.
* A repeat that comes round rarely (monthly, every few weeks, a phrase Praxis doesn't read), a bill or anything else
  dated on purpose (`dateBound`) stays on **today**.
* A one-off task is **spread** over the next days where there's room (`Spread.spread` without `force`, onto the days
  after today), or waits for you when no day has room.
* A task due today or later, one already done, one tied to its day (@cook-day) or set aside for someday is left alone.

Days are whole numbers counted from a Sunday, so a day's weekday is `d % 7`; a time is minutes after midnight. The
TypeScript works on dates; `tests/lean-vectors.test.ts` checks it gives the same answers on generated examples, around
both of Los Angeles's clock changes.
-/

namespace Praxis.CatchUp

/-- How a repeat comes round: every `n` days, on set weekdays (0 = Sunday), or some other way. -/
inductive Rhythm where
  | days (n : Nat)
  | weekdays (ds : List Nat)
  | other
  deriving Repr, DecidableEq

/-- A repeat that comes round at least this often (in days) waits for its next turn (`OFTEN_DAYS`). -/
def often : Nat := 7

/-- Day numbers count from a Sunday. -/
def weekday (d : Nat) : Nat := d % 7

/-- The moment catching up runs: today's day number and the minute of the day. -/
structure Now where
  today : Nat
  min : Nat
  deriving Repr

/-- A turn today at a time that has already gone (to the minute). A repeat with no time of day never has. -/
def gone (now : Now) (time : Option Nat) (x : Nat) : Bool :=
  x == now.today && (match time with | some m => decide (m ≤ now.min) | none => false)

/-- A day a missed repeat may take as its next turn: today or later, after the day it was due, not a time gone. -/
def «open» (now : Now) (first : Nat) (time : Option Nat) (x : Nat) : Bool :=
  decide (now.today ≤ x) && decide (first < x) && !gone now time x

/-- The first day from `x` on, in steps of `step`, that passes `p`, looking at no more than `fuel` days, as the
TypeScript's loops do. -/
def search (p : Nat → Bool) (step : Nat) : Nat → Nat → Option Nat
  | _, 0 => none
  | x, fuel + 1 => if p x then some x else search p step (x + step) fuel

/-- A missed repeat's next turn, by day: `first` is the day it was due, `time` its time of day if it has one. -/
def nextTurn (now : Now) (first : Nat) (time : Option Nat) : Rhythm → Option Nat
  | .days n => if n ≤ often then search («open» now first time) n (first + n) 400 else none
  | .weekdays ds => search (fun x => ds.contains (weekday x) && «open» now first time x) 1 (first + 1) 800
  | .other => none

/-! ### Searching -/

theorem am (k s : Nat) : (k + 1) * s = k * s + s := Nat.succ_mul k s

theorem search_spec {p : Nat → Bool} {s : Nat} : ∀ {x f r : Nat}, search p s x f = some r →
    p r = true ∧ ∃ k, k < f ∧ r = x + k * s
  | _, 0, _, h => by simp [search] at h
  | x, f + 1, r, h => by
    unfold search at h
    split at h
    · rename_i hp; cases h; exact ⟨hp, 0, by omega, by simp⟩
    · obtain ⟨hp, k, hk, hr⟩ := search_spec h
      exact ⟨hp, k + 1, by omega, by rw [hr, am]; omega⟩

/-- Nothing before what the search finds passes. -/
theorem search_first {p : Nat → Bool} {s : Nat} : ∀ {x f r : Nat}, search p s x f = some r →
    ∀ k, x + k * s < r → p (x + k * s) = false
  | _, 0, _, h => by simp [search] at h
  | x, f + 1, r, h => by
    intro k hk
    unfold search at h
    split at h
    · cases h; omega
    · rename_i hp
      cases k with
      | zero => simpa using hp
      | succ k =>
        have := search_first h k (by rw [am] at hk; omega)
        have e : x + (k + 1) * s = x + s + k * s := by rw [am]; omega
        rw [e]; exact this

/-- The search finds something when there's a passing day within its reach. -/
theorem search_found {p : Nat → Bool} {s : Nat} : ∀ {x f k : Nat}, p (x + k * s) = true → k < f →
    ∃ r, search p s x f = some r
  | _, 0, _, _, hk => absurd hk (Nat.not_lt_zero _)
  | x, f + 1, k, hp, hk => by
    unfold search
    split
    · exact ⟨x, rfl⟩
    · rename_i hx
      cases k with
      | zero => simp at hp; exact absurd hp (by simpa using hx)
      | succ k =>
        apply search_found (k := k) _ (by omega)
        rw [am] at hp; rwa [Nat.add_assoc, Nat.add_comm s]

/-! ### What a next turn promises -/

/-- It's today or later, after the day it was due, and never a time already gone today. -/
theorem turn_ahead {now : Now} {first : Nat} {time : Option Nat} {rh : Rhythm} {r : Nat}
    (h : nextTurn now first time rh = some r) :
    now.today ≤ r ∧ first < r ∧ gone now time r = false := by
  have ho : «open» now first time r = true := by
    cases rh with
    | days n =>
      simp only [nextTurn] at h; split at h
      · exact (search_spec h).1
      · cases h
    | weekdays ds =>
      have := (search_spec h).1
      simp only [Bool.and_eq_true] at this; exact this.2
    | other => cases h
  simp only [«open», Bool.and_eq_true, decide_eq_true_eq, Bool.not_eq_true'] at ho
  exact ⟨ho.1.1, ho.1.2, ho.2⟩

/-- An every-`n`-days repeat waits for a day of its own rhythm, so it adds no turn it wouldn't have had anyway (and
`n` is between 1 and 7). -/
theorem turn_on_rhythm_days {now : Now} {first time n r} (h : nextTurn now first time (.days n) = some r) :
    0 < n ∧ n ≤ often ∧ ∃ k, r = first + (k + 1) * n := by
  have ha := (turn_ahead h).2.1
  simp only [nextTurn] at h; split at h
  · obtain ⟨-, k, -, hr⟩ := search_spec h
    refine ⟨?_, by assumption, k, by rw [hr, am]; omega⟩
    rcases Nat.eq_zero_or_pos n with hn | hn
    · subst hn; simp at hr; omega
    · exact hn
  · cases h

/-- A set-weekdays repeat waits for one of its weekdays. -/
theorem turn_on_rhythm_weekdays {now : Now} {first time ds r} (h : nextTurn now first time (.weekdays ds) = some r) :
    weekday r ∈ ds := by
  have := (search_spec h).1
  simp only [Bool.and_eq_true, List.contains_iff_mem] at this
  exact this.1

/-- It takes the first such day: no earlier day of its rhythm was open to it. -/
theorem turn_first_days {now : Now} {first time n r} (h : nextTurn now first time (.days n) = some r) :
    ∀ k, first + (k + 1) * n < r → «open» now first time (first + (k + 1) * n) = false := by
  simp only [nextTurn] at h; split at h
  · intro k hk
    have := search_first h k (by rw [am] at hk; omega)
    rwa [am, Nat.add_comm (k * n), ← Nat.add_assoc]
  · cases h

theorem turn_first_weekdays {now : Now} {first time ds r} (h : nextTurn now first time (.weekdays ds) = some r) :
    ∀ y, first < y → y < r → weekday y ∈ ds → «open» now first time y = false := by
  intro y hy hyr hw
  have := search_first h (y - (first + 1)) (by simp; omega)
  have e : first + 1 + (y - (first + 1)) * 1 = y := by simp; omega
  rw [e] at this
  have hc : ds.contains (weekday y) = true := by simpa using hw
  simp only [hc, Bool.true_and] at this; exact this

/-- A missed repeat waits at most its own gap: `n` days for every `n` days, a week for set weekdays. -/
theorem turn_soon_days {now : Now} {first time n r} (hb : first < now.today)
    (h : nextTurn now first time (.days n) = some r) : r ≤ now.today + n := by
  obtain ⟨hn, -, k, hr⟩ := turn_on_rhythm_days h
  cases k with
  | zero => omega
  | succ k =>
    have hlt : first + (k + 1) * n < r := by rw [hr, am (k + 1)]; omega
    have hc := turn_first_days h k hlt
    simp only [«open», gone, Bool.and_eq_false_iff, decide_eq_false_iff_not, Bool.not_eq_false',
      Bool.and_eq_true, beq_iff_eq] at hc
    rw [hr, am (k + 1)]
    have : 0 < (k + 1) * n := Nat.mul_pos (by omega) hn
    rcases hc with (hc | hc) | hc <;> omega

theorem turn_soon_weekdays {now : Now} {first time ds r} (hb : first < now.today)
    (h : nextTurn now first time (.weekdays ds) = some r) : r ≤ now.today + 7 := by
  have hw := turn_on_rhythm_weekdays h
  have ha := turn_ahead h
  -- The day after today that falls on the same weekday as `r` is open; the turn can't be later than it.
  let y := now.today + 1 + (weekday r + 7 - (now.today + 1) % 7) % 7
  have hy : weekday y = weekday r := by simp only [y, weekday]; omega
  apply Nat.le_of_not_lt; intro hc
  have := turn_first_weekdays h y (by simp only [y]; omega) (by simp only [y]; omega) (by rw [hy]; exact hw)
  simp [«open», gone, y] at this
  omega

/-- A missed every-`n`-days repeat (`n` from 1 to 7) always has a next turn, unless it was missed for over a year. -/
theorem turn_found_days {now : Now} {first time n} (hn : 0 < n) (h7 : n ≤ often) (hb : first < now.today)
    (hy : now.today < first + 400) : ∃ r, nextTurn now first time (.days n) = some r := by
  simp only [nextTurn, h7, if_true]
  have hd := Nat.div_add_mod (now.today - first) n
  have hm := Nat.mod_lt (now.today - first) hn
  have hq := Nat.div_le_self (now.today - first) n
  generalize (now.today - first) / n = q at hd hq
  generalize (now.today - first) % n = m at hd hm
  apply search_found (k := q) _ (by omega)
  have e : first + n + q * n = first + n * q + n := by rw [Nat.mul_comm]; omega
  rw [e]
  simp only [«open», gone, Bool.and_eq_true, decide_eq_true_eq, Bool.not_eq_true', Bool.and_eq_false_iff, beq_eq_false_iff_ne]
  omega

/-- A missed set-weekdays repeat always has a next turn, unless it was missed for over two years. -/
theorem turn_found_weekdays {now : Now} {first time ds} {w : Nat} (hw : w ∈ ds) (h7 : w < 7)
    (hb : first < now.today) (hy : now.today + 7 < first + 801) :
    ∃ r, nextTurn now first time (.weekdays ds) = some r := by
  let y := now.today + 1 + (w + 7 - (now.today + 1) % 7) % 7
  have hyw : weekday y = w := by simp only [y, weekday]; omega
  apply search_found (k := y - (first + 1)) _ (by simp only [y]; omega)
  have e : first + 1 + (y - (first + 1)) * 1 = y := by simp only [y]; omega
  rw [e]
  simp only [hyw, Bool.and_eq_true, List.contains_iff_mem, List.elem_iff.mpr hw, true_and, «open», gone,
    decide_eq_true_eq, Bool.not_eq_true', Bool.and_eq_false_iff, beq_eq_false_iff_ne]
  simp only [y]; omega

/-! ### Sorting what was left behind -/

structure Item where
  id : Nat
  /-- The day it was due. -/
  day : Nat
  time : Option Nat
  recurring : Bool
  rhythm : Rhythm
  /-- A bill, rent, a card…: its date is part of its meaning. -/
  dateBound : Bool
  /-- Done, tied to its day (@cook-day) or set aside for someday: never touched. -/
  stays : Bool
  deriving Repr

/-- Left on a past day, and catching up may touch it. -/
def behind (now : Now) (it : Item) : Bool := decide (it.day < now.today) && !it.stays

/-- Where catching up sends a task. -/
inductive Where where
  | wait (to : Nat)
  | today
  | spread
  deriving Repr, DecidableEq

def turnOf (now : Now) (it : Item) : Option Nat :=
  if it.dateBound then none else nextTurn now it.day it.time it.rhythm

def sort (now : Now) (it : Item) : Option Where :=
  if behind now it then
    if it.recurring then (match turnOf now it with | some r => some (.wait r) | none => some .today)
    else some .spread
  else none

structure Plan where
  wait : List (Item × Nat)
  today : List Item
  oneOff : List Item

def plan (now : Now) (items : List Item) : Plan where
  wait := items.filterMap fun it => match sort now it with | some (.wait r) => some (it, r) | _ => none
  today := items.filter fun it => sort now it == some .today
  oneOff := items.filter fun it => sort now it == some .spread

theorem sort_some {now : Now} {it : Item} : (sort now it).isSome = behind now it := by
  unfold sort; split
  · split
    · split <;> simp_all
    · simp_all
  · simp_all

/-- Every task left behind goes exactly one way (waits, today or spread), and nothing else is touched. -/
theorem plan_partition (now : Now) (items : List Item) :
    let p := plan now items
    (p.wait.map Prod.fst ++ p.today ++ p.oneOff).Perm (items.filter (behind now)) := by
  induction items with
  | nil => simp [plan]
  | cons it rest ih =>
    simp only [plan] at ih ⊢
    have hs := @sort_some now it
    rw [List.filterMap_cons, List.filter_cons, List.filter_cons, List.filter_cons]
    rcases h : sort now it with _ | w
    · rw [h] at hs; simp only [Option.isSome_none] at hs
      simp only [h, ← hs]; simpa using ih
    · rw [h] at hs; simp only [Option.isSome_some] at hs
      simp only [← hs, if_true]
      cases w with
      | wait r => simpa using ih.cons it
      | today =>
        simp only [beq_self_eq_true, if_true, reduceCtorEq, beq_iff_eq, Option.some.injEq, if_false]
        exact ((List.perm_middle (l₁ := rest.filterMap _ |>.map Prod.fst)).append_right _).trans (ih.cons it) |>.trans (by rfl) |> fun x => by simpa using x
      | spread =>
        simp only [beq_self_eq_true, if_true, reduceCtorEq, beq_iff_eq, Option.some.injEq, if_false]
        have := (List.perm_middle (l₁ := (rest.filterMap _ |>.map Prod.fst) ++ rest.filter _)).trans (ih.cons it)
        simpa [List.append_assoc] using this

/-- What stays on today is only what has no next turn soon: a rare repeat, or one whose date is part of its meaning. -/
theorem today_only_rare {now : Now} {items : List Item} {it : Item} (h : it ∈ (plan now items).today) :
    behind now it = true ∧ it.recurring = true ∧ (it.dateBound = true ∨ nextTurn now it.day it.time it.rhythm = none) := by
  simp only [plan, List.mem_filter, beq_iff_eq] at h
  have h := h.2
  unfold sort turnOf at h
  cases hb : behind now it <;> cases hr : it.recurring <;> cases hd : it.dateBound <;>
    cases ht : nextTurn now it.day it.time it.rhythm <;> simp_all

/-- A repeat that waits has its turn from `nextTurn` (so everything proved about turns holds for it). -/
theorem wait_turn {now : Now} {items : List Item} {it : Item} {r : Nat} (h : (it, r) ∈ (plan now items).wait) :
    behind now it = true ∧ it.recurring = true ∧ it.dateBound = false ∧ nextTurn now it.day it.time it.rhythm = some r := by
  simp only [plan, List.mem_filterMap] at h
  obtain ⟨x, -, hx⟩ := h
  have hs : sort now x = some (.wait r) ∧ x = it := by
    revert hx; cases sort now x with
    | none => simp
    | some w => cases w <;> simp_all
  obtain ⟨hs, rfl⟩ := hs
  unfold sort turnOf at hs
  cases hb : behind now x <;> cases hr : x.recurring <;> cases hd : x.dateBound <;>
    cases ht : nextTurn now x.day x.time x.rhythm <;> simp_all

/-! ### Catching up as a whole -/

inductive Kind where
  | missed
  | today
  | spread
  deriving Repr, DecidableEq

/-- A task's new day, and why. -/
structure Move where
  id : Nat
  to : Nat
  kind : Kind
  deriving Repr

/-- The one-offs as tasks to spread: minutes and willpower come from the task. -/
def toSpread (dur wp : Item → Nat) (it : Item) : Spread.Task := ⟨it.id, dur it, wp it⟩

/-- What catching up moves, and the one-offs that fit on no day (they wait for you). `days` are the days after today,
in order, with their room. -/
def catchUp (now : Now) (items : List Item) (days : List Spread.Day) (dur wp : Item → Nat) : List Move × List Nat :=
  let p := plan now items
  let s := Spread.spread false days (p.oneOff.map (toSpread dur wp))
  (p.wait.map (fun (it, r) => ⟨it.id, r, .missed⟩) ++ p.today.map (fun it => ⟨it.id, now.today, .today⟩) ++
    s.placed.map (fun (t, i) => ⟨t.id, now.today + 1 + i, .spread⟩), s.homeless.map (·.id))

/-- Nothing left behind is lost: each task is moved, or (a one-off with no room anywhere) waits for you. -/
theorem catchUp_all (now : Now) (items : List Item) (days : List Spread.Day) (dur wp : Item → Nat) :
    let c := catchUp now items days dur wp
    (c.1.map (·.id) ++ c.2).Perm ((items.filter (behind now)).map (·.id)) := by
  have hs := (Spread.every_task_once false days ((plan now items).oneOff.map (toSpread dur wp))).map (·.id)
  have hp := (plan_partition now items).map (·.id)
  simp only [catchUp, List.map_append, List.map_map, Function.comp_def, List.append_assoc, toSpread] at hs hp ⊢
  exact (List.Perm.append_left _ (List.Perm.append_left _ hs)).trans hp

/-- No task moves twice, so the one undo puts each back where it was. -/
theorem catchUp_once (now : Now) (items : List Item) (days : List Spread.Day) (dur wp : Item → Nat)
    (hn : (items.map (·.id)).Nodup) : ((catchUp now items days dur wp).1.map (·.id)).Nodup := by
  have h1 : ((items.filter (behind now)).map (·.id)).Nodup := hn.sublist ((List.filter_sublist _).map _)
  have h2 := (catchUp_all now items days dur wp).nodup_iff.mpr h1
  exact h2.sublist (List.sublist_append_left _ _)

/-- Today gains only rare repeats (and a repeat whose own turn is today); a waiting repeat lands on its next turn; a
one-off lands on one of the days after today, never today. -/
theorem catchUp_where (now : Now) (items : List Item) (days : List Spread.Day) (dur wp : Item → Nat) :
    ∀ m ∈ (catchUp now items days dur wp).1,
      (m.kind = .today → m.to = now.today ∧ ∃ it ∈ (plan now items).today, it.id = m.id) ∧
      (m.kind = .missed → ∃ it, (it, m.to) ∈ (plan now items).wait ∧ it.id = m.id) ∧
      (m.kind = .spread → now.today < m.to ∧ m.to ≤ now.today + days.length) := by
  intro m hm
  simp only [catchUp, List.mem_append, List.mem_map] at hm
  rcases hm with (⟨⟨it, r⟩, hi, rfl⟩ | ⟨it, hi, rfl⟩) | ⟨⟨t, i⟩, hi, rfl⟩
  · exact ⟨by simp, fun _ => ⟨it, hi, rfl⟩, by simp⟩
  · exact ⟨fun _ => ⟨rfl, it, hi, rfl⟩, by simp, by simp⟩
  · have := Spread.placed_on_a_day false days _ _ hi
    exact ⟨by simp, by simp, fun _ => ⟨by simp; omega, by simp at this ⊢; omega⟩⟩

/-- And spreading the one-offs fills no day past its room or its deep limit (`Spread.no_day_overfilled`). -/
theorem catchUp_no_day_overfilled (now : Now) (items : List Item) (days : List Spread.Day) (dur wp : Item → Nat) :
    ∀ (i : Nat) (d0 : Spread.Day), days[i]? = some d0 → ∃ d,
      (Spread.spread false days ((plan now items).oneOff.map (toSpread dur wp))).days[i]? = some d ∧
      (d.load ≤ d0.cap ∨ d.load = d0.load) ∧ (d.deep ≤ d0.deepMax ∨ d.deep = d0.deep) :=
  Spread.no_day_overfilled days _

end Praxis.CatchUp
