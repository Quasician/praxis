// The starting chart of the atlas: eight hobbies people commonly keep, each broken into lines of small skills, easiest
// first. These are starting points, the same for everyone; what you have proven is kept in your settings, never here.
import type { Chart, Hobby, Line } from "./atlas";

const GRADES = ["Start", "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6", "Grade 7", "Grade 8"] as const;
/** A line of a graded syllabus: one place per grade. */
const graded = (name: string): Line => ({ name, form: "played", places: GRADES.map((g, i) => (i === 0 ? `First ${name.toLowerCase()}` : `${g} ${name.toLowerCase()}`)) });

const HOBBIES: readonly Hobby[] = [
  {
    id: "drawing", name: "Drawing", region: "Sketcher’s Heights", wonder: "The Graphite Spire",
    proof: "A drawing that shows the skill: a study, a page of exercises, a finished piece.",
    gatePiece: "One finished drawing that uses everything up to here",
    lines: [
      { name: "Foundations", form: "made", places: ["Confident lines", "Boxes and forms", "Perspective", "Value", "Texture", "Complex scenes"] },
      { name: "Figure", form: "made", places: ["Gesture", "Proportion", "Head and face", "Hands and feet", "Anatomy", "Clothed figure"] },
      { name: "Picture making", form: "made", places: ["Composition", "Light on form", "Colour basics", "Colour harmony", "Painting light", "Finished illustration"] },
    ],
  },
  {
    id: "photo", name: "Photography", region: "Lookout Coast", wonder: "The Great Lens",
    proof: "A photo you exported that shows the skill.",
    gatePiece: "A set of five photos you would hang on a wall",
    lines: [
      { name: "Seeing", form: "made", places: ["Composition", "Natural light", "Portraits", "Street and candid", "A photo series"] },
      { name: "Camera", form: "made", places: ["Exposure", "Lenses and focus", "Manual mode", "Low light", "Flash and filters"] },
      { name: "Editing", form: "made", places: ["Crop and straighten", "Colour correction", "Local adjustments", "A consistent look", "Printing"] },
    ],
  },
  {
    id: "cooking", name: "Cooking", region: "Kitchen Gardens", wonder: "The Great Glasshouse",
    proof: "A dish you cooked and ate that leans on the skill.",
    gatePiece: "A whole dinner, cooked for someone else",
    lines: [
      { name: "Technique", form: "made", places: ["Knife work", "Heat control", "Roasting and searing", "Braising", "Frying"] },
      { name: "Flavour", form: "made", places: ["Seasoning", "Stocks and sauces", "Acid and fat", "Spice blends", "Your own recipe"] },
      { name: "Baking", form: "made", places: ["Quick breads", "Yeasted dough", "Pastry", "Laminated dough", "Sourdough"] },
    ],
  },
  {
    id: "gaming", name: "Gaming", region: "The Arcade", wonder: "The Last Keep",
    proof: "A clip, a screenshot or a result that shows it.",
    gatePiece: "One game finished, from the start to the credits",
    lines: [
      { name: "Mechanics", form: "played", places: ["Movement", "Aim and execution", "Combos and tech", "Speed under pressure"] },
      { name: "Game sense", form: "played", places: ["Reading the map", "Decision making", "Reviewing your replays", "Adapting mid-game"] },
      { name: "Finishing", form: "measured", places: ["Finish one game", "Finish it on hard", "A full series", "A challenge run"] },
    ],
  },
  {
    id: "reading", name: "Reading", region: "Library Woods", wonder: "The Elder Tree",
    proof: "A book finished, with a passage you kept from it.",
    gatePiece: "One page, in your own words, on a book from this level",
    lines: [
      { name: "Novels", form: "measured", places: ["A short novel", "A long novel", "A classic", "A translated work", "A whole series"] },
      { name: "Nonfiction", form: "measured", places: ["Popular science", "A history", "A biography", "A book on a craft", "A hard one"] },
      { name: "Keeping it", form: "measured", places: ["Saving passages", "Notes in your words", "Linking two books", "Rereading", "Explaining it"] },
    ],
  },
  {
    id: "piano", name: "Piano", region: "The Terraces", wonder: "The Summit Hall", levels: GRADES,
    proof: "A short recording, played through without stopping.",
    gatePiece: "A whole piece, recorded from start to finish in one take",
    lines: [graded("Pieces"), graded("Sight-reading"), graded("Scales and arpeggios"), graded("Ear")],
  },
  {
    id: "music", name: "Music creation", region: "Echo Valley", wonder: "The Great Organ",
    proof: "Audio you exported: a loop, a sketch, a mix.",
    gatePiece: "One finished track, mixed and exported",
    lines: [
      { name: "Rhythm", form: "played", places: ["Drum patterns", "Groove and swing", "Fills and variation", "Odd meters", "Rhythm as the hook"] },
      { name: "Harmony and melody", form: "played", places: ["Chord progressions", "Melody writing", "Bass lines", "Voice leading", "Changing key"] },
      { name: "Production", form: "made", places: ["Choosing sounds", "Arrangement", "Mixing levels", "EQ and compression", "A finished track"] },
    ],
  },
  {
    id: "rowing", name: "Rowing and exercise", region: "The Water", wonder: "The Sea Gate", water: true,
    proof: "Nothing to type: the numbers arrive from your workouts.",
    gatePiece: "A test day: one all-out piece, logged",
    lines: [
      { name: "Rowing", form: "measured", places: ["Clean strokes at low rate", "2,000 m under 8:30", "2,000 m under 8:00", "5,000 m under 21:00", "2,000 m under 7:30"] },
      { name: "Strength", form: "measured", places: ["Learn the lifts", "Squat your bodyweight", "Bench your bodyweight", "Deadlift 1.5 times bodyweight", "Squat 1.5 times bodyweight"] },
      { name: "Endurance", form: "measured", places: ["30 minutes steady", "10 km steady", "A row every week for a month", "60 minutes steady", "A half marathon row"] },
    ],
  },
];

export const STARTER_CHART: Chart = {
  hobbies: HOBBIES,
  spans: [
    { a: "drawing-2-0", b: "photo-0-0", label: "Composition" },
    { a: "drawing-2-1", b: "photo-0-1", label: "Light" },
    { a: "piano-3-2", b: "music-0-1", label: "Ear and rhythm" },
  ],
};
