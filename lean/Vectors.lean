/-
Prints worked examples from the Lean models as JSON, for `tests/lean-vectors.test.ts` to check the TypeScript
against: `lake exe vectors > ../tests/lean-vectors.json`.
-/
import Praxis
open Praxis.Free Praxis.Place Praxis.Reschedule

/-- Every list of `n` items drawn from `xs`. -/
def lists {α} (xs : List α) : Nat → List (List α)
  | 0 => [[]]
  | n + 1 => (lists xs n).flatMap fun l => xs.map (· :: l)

/-- Every list of at most `n` items drawn from `xs`. -/
def upTo {α} (xs : List α) (n : Nat) : List (List α) := (List.range (n + 1)).flatMap (lists xs)

def arr (xs : List String) : String := "[" ++ ",".intercalate xs ++ "]"
def ivStr (f : Iv) : String := arr [toString f.1, toString f.2]
def ivsStr (l : List Iv) : String := arr (l.map ivStr)
def natsStr (l : List Nat) : String := arr (l.map toString)
def fitStr (x : Fit) : String := arr [toString x.slot, toString x.a, toString x.z]

-- Busy blocks with awkward edges: touching, inside one another, empty, back to front, off 5-minute marks.
def blocks : List Iv := [(0, 30), (13, 47), (50, 50), (60, 40), (100, 200), (195, 233), (470, 500), (590, 700), (1000, 1400)]
def windows : List Iv := [(0, 0), (7, 1440), (60, 60), (121, 600), (480, 1290), (600, 121)]

def freeRow (w : Iv) (busy : List Iv) : String :=
  arr [toString w.1, toString w.2, ivsStr busy, ivsStr (subtractBusy w.1 w.2 busy)]

-- Free time shaped like the planner's: a few pieces, some short, some off 5-minute marks.
def frees : List (List Iv) := [[], [(420, 1290)], [(420, 540), (603, 700), (990, 1290)], [(0, 20), (22, 37), (41, 200)],
  [(480, 495), (500, 560), (1000, 1013)]]
def alloweds : List (Option (List Iv)) := [none, some [(420, 1290)], some [(480, 720)], some [(500, 530), (600, 1100)],
  some [(1100, 600)]]

def fitsRow (free : List Iv) (dur : Nat) (allowed : Option (List Iv)) : String :=
  arr [ivsStr free, toString dur, (match allowed with | none => "null" | some rs => ivsStr rs),
    arr ((fitsIn free dur allowed).map fitStr)]

def carveRows (free : List Iv) : List String :=
  (List.range (free.length + 1)).flatMap fun slot =>
  [15, 50].flatMap fun dur => [0, 10].flatMap fun gap =>
  let f := free.getD slot (0, 0)
  let starts := [f.1, f.1 + 7, f.1 + 25, f.1 + 40, f.2 - dur, f.2 - dur - 20].eraseDups.filter
    fun s => f.1 ≤ s ∧ s + dur ≤ f.2
  -- A slot past the end leaves the free time as it is.
  (if slot < free.length then starts else [0]).map fun start =>
    arr [ivsStr free, toString slot, toString start, toString dur, toString gap, ivsStr (carve free slot start dur gap)]

/-- The planner's plain case: a day from `lo` to `hi`, an optional busy block for work, and tasks of `durs` minutes in
rank order, placed at the earliest place with `fill` percent of the free time as the budget. -/
def planRow (lo hi : Nat) (work : Option Iv) (gap fill : Nat) (durs : List Nat) : String :=
  let free := subtractBusy lo hi work.toList
  let budget := (free.map fun f => f.2 - f.1).sum * fill / 100
  let tasks := (List.range durs.length).zip durs |>.map fun (i, d) => ({ id := i, dur := d } : Task)
  let st := plan lo hi budget gap free tasks
  let items := st.placed.map fun b => arr [toString b.id, toString b.start, toString b.dur]
  arr [toString lo, toString hi, (match work with | none => "null" | some w => ivStr w), toString gap, toString fill,
    natsStr durs, arr items, natsStr st.unplaced]
where plan lo hi budget gap free tasks := run (firstFit lo hi) budget gap free tasks

/-! Spreading over the week. -/

-- Days with awkward edges: no room, empty, at its deep limit, a day off, nearly full, already over (load and deep).
def spreadDays : List Praxis.Spread.Day := [⟨0, 0, 0, 1⟩, ⟨300, 0, 0, 1⟩, ⟨300, 200, 1, 1⟩, ⟨480, 100, 0, 2⟩, ⟨100, 90, 0, 2⟩,
  ⟨240, 300, 3, 2⟩, ⟨125, 40, 0, 1⟩]
def spreadWeeks : List (List Praxis.Spread.Day) :=
  upTo (spreadDays.take 6) 2 ++ [[⟨300, 0, 0, 1⟩, ⟨480, 100, 0, 2⟩, ⟨100, 90, 0, 2⟩],
    [⟨125, 40, 0, 1⟩, ⟨300, 200, 1, 1⟩, ⟨240, 300, 3, 2⟩], [⟨240, 300, 3, 2⟩, ⟨240, 300, 3, 2⟩, ⟨0, 0, 0, 1⟩],
    spreadDays]
-- Tasks as (minutes, willpower): 3 is deep, 1 light.
def spreadTasks : List (List (Nat × Nat)) :=
  upTo [(30, 2), (60, 3), (90, 1), (120, 3), (15, 2)] 2 ++
  [[(30, 1), (60, 3), (60, 3), (45, 2), (60, 3)], [(120, 2), (120, 2), (120, 2), (120, 2)],
   [(15, 1), (240, 3), (20, 2), (5, 3), (90, 1), (30, 3)]]

def spreadRow (days : List Praxis.Spread.Day) (ts : List (Nat × Nat)) (force : Bool) : String :=
  let tasks := (List.range ts.length).zip ts |>.map fun (i, d, w) => ({ id := i, dur := d, wp := w } : Praxis.Spread.Task)
  let r := Praxis.Spread.spread force days tasks
  arr [arr (days.map fun d => natsStr [d.cap, d.load, d.deep, d.deepMax]), arr (ts.map fun (d, w) => natsStr [d, w]),
    toString force, arr (r.placed.map fun (t, i) => natsStr [t.id, i]), natsStr (r.homeless.map (·.id))]

/-! The day limit. -/

-- Tasks as (minutes, priority, stays): priority 4 is p1, 0 is none.
def limitShapes : List (Nat × Nat × Bool) :=
  [(30, 1, false), (120, 1, false), (60, 3, false), (30, 4, false), (90, 2, true), (45, 0, false), (60, 1, true)]

def limitRow (limit : Nat) (ts : List (Nat × Nat × Bool)) : String :=
  let tasks := (List.range ts.length).zip ts |>.map fun (i, d, p, k) => ({ id := i, dur := d, pri := p, keep := k } : Praxis.Limit.Task)
  let out := match Praxis.Limit.overload tasks limit with
    | none => "null"
    | some o => arr [toString o.load, natsStr (o.move.map (·.id))]
  arr [toString limit, arr (ts.map fun (d, p, k) => arr [toString d, toString p, toString k]), out]

def choiceStr : Choice → String
  | .tomorrow => "tomorrow" | .weekend => "weekend" | .nextweek => "nextweek"

def main : IO Unit := do
  let free := (windows.flatMap fun w => (upTo blocks 2).map (freeRow w)) ++
    ([(420, 1290), (0, 1440)].flatMap fun w => (lists [(13, 47), (100, 200), (195, 233), (590, 700), (60, 40)] 3).map (freeRow w))
  let fits := frees.flatMap fun f => [5, 15, 30, 61, 120].flatMap fun d => alloweds.map (fitsRow f d)
  let carves := frees.flatMap carveRows
  let plans := [(420, 1290), (480, 900)].flatMap fun (lo, hi) => [none, some (540, 1020)].flatMap fun work =>
    [0, 10].flatMap fun gap => [60, 100].flatMap fun fill => (upTo [15, 45, 90, 240] 3).map (planRow lo hi work gap fill)
  let resched := [Choice.tomorrow, .weekend, .nextweek].flatMap fun c => (List.range 7).map fun dow =>
    arr [s!"\"{choiceStr c}\"", toString dow, toString (offset c dow)]
  let spreads := spreadWeeks.flatMap fun days => spreadTasks.flatMap fun ts => [false, true].map (spreadRow days ts)
  let limits := [0, 60, 120, 180, 400].flatMap fun limit =>
    (upTo limitShapes 3 ++ [limitShapes, limitShapes.reverse, [(30, 2, false), (30, 2, false), (60, 2, false), (60, 2, false)]]).map
      (limitRow limit)
  let part (name : String) (rows : List String) := s!"\"{name}\":[\n{",\n".intercalate rows}\n]"
  IO.println ("{" ++ ",".intercalate [part "subtractBusy" free, part "fitsIn" fits, part "carve" carves,
    part "plan" plans, part "nextDate" resched, part "spread" spreads, part "overload" limits] ++ "}")
