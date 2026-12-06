/-
Prints worked examples from the Lean models as JSON, for `tests/lean-vectors.test.ts` to check the TypeScript
against: `lake exe arete-vectors > ../arete/tests/lean-vectors.json`.
-/
import Arete
open Arete

/-- Every list of `n` items drawn from `xs`. -/
def lists {α} (xs : List α) : Nat → List (List α)
  | 0 => [[]]
  | n + 1 => (lists xs n).flatMap fun l => xs.map (· :: l)

def boolStr (l : List Bool) : String := String.mk (l.map fun b => if b then '1' else '0')

def strengthRow (days : List Bool) : String :=
  let st := Strength.run days
  s!"[\"{boolStr days}\",{st.strength},{st.repetitions}]"

def ruleStr : Progression.Rule → String
  | .heavier => "heavier" | .lighter => "lighter" | .stay => "stay" | .followDown => "followDown"

def progRow (i : Progression.Input) : String :=
  let reps := ",".intercalate (i.reps.map toString)
  let out := match Progression.next i with
    | none => "null"
    | some o => s!"[{o.weight},{o.target},\"{ruleStr o.rule}\"]"
  s!"[{i.planned},{i.lifted},[{reps}],{i.sets},{i.lo},{i.hi},{i.triedSince},{out}]"

def main : IO Unit := do
  -- Every pattern of kept and missed days up to 9 days, and some long runs.
  let short := (List.range 10).flatMap (lists [true, false])
  let long := [List.replicate 66 true, List.replicate 120 true,
    (List.range 120).map (· % 3 != 0), (List.range 90).map (· % 7 < 5),
    List.replicate 40 true ++ List.replicate 10 false ++ List.replicate 30 true]
  let strength := (short ++ long).map strengthRow
  -- Reps on each side of every boundary in the rules: well short, just short, the bottom, just under the top, the top.
  let inputs : List Progression.Input :=
    [2, 4].flatMap fun planned => [1, 2, 4, 5].flatMap fun lifted =>
    [(6, 10), (8, 12)].flatMap fun (lo, hi) =>
    [1, 2, 3].flatMap fun n => (lists [lo - 2, lo - 1, lo, hi - 1, hi] n).flatMap fun reps =>
    [true, false].map fun tried => { planned, lifted, reps, sets := 2, lo, hi, triedSince := tried }
  let prog := inputs.map progRow
  IO.println s!"\{\"strength\":[\n{",\n".intercalate strength}\n],\"progression\":[\n{",\n".intercalate prog}\n]}"
