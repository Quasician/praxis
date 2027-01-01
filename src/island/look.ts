// How each hobby's region is drawn: its colour, where it sits round the lake (degrees, clockwise from north), and the
// colours of its hill and its wall. The hobbies themselves (their lines and places) are the chart's, in src/domain.
export interface RegionLook {
  col: string;
  /** Where the region sits round the lake; the water has none. */
  angle?: number;
  phase: number;
  /** What the walls of its hill are built from. */
  motif: string;
  top: [string, string];
  wall: [string, string];
}

export const LINE_COLS = ["#23263a", "#0b7f8c", "#b0306a", "#d9801a"] as const;

export const LOOKS: Record<string, RegionLook> = {
  drawing: { col: "#c8433e", angle: 2, phase: 0.4, motif: "chalk", top: ["#cdbb86", "#e6d6a6"], wall: ["#f3e6c6", "#cfae7c"] },
  photo: { col: "#2f6fb0", angle: 53, phase: 1.7, motif: "rock", top: ["#8fb7a2", "#b9d6c2"], wall: ["#d9e2da", "#8ea79b"] },
  cooking: { col: "#d9801a", angle: 103, phase: 2.9, motif: "rows", top: ["#a8c458", "#d6dc7c"], wall: ["#efe2b8", "#b99d62"] },
  gaming: { col: "#b83280", angle: 147, phase: 0.9, motif: "pixels", top: ["#c9a696", "#e6cdbb"], wall: ["#3a3350", "#23263a"] },
  reading: { col: "#7a4a21", angle: 213, phase: 2.2, motif: "spines", top: ["#4f8650", "#86b06f"], wall: ["#6b4a2e", "#3f2a19"] },
  piano: { col: "#23263a", angle: 258, phase: 1.2, motif: "keys", top: ["#9dba74", "#c4d48c"], wall: ["#fbf6e6", "#d9d0b4"] },
  music: { col: "#6d3fc4", angle: 309, phase: 3.4, motif: "bars", top: ["#a493d6", "#cdbff0"], wall: ["#4a3a86", "#2c2356"] },
  rowing: { col: "#0b7f8c", phase: 0, motif: "waves", top: ["#7cc4d4", "#a9dde8"], wall: ["#2f7f95", "#1b5a70"] },
};
const PLAIN: RegionLook = { col: "#23263a", phase: 0, motif: "chalk", top: ["#cdbb86", "#e6d6a6"], wall: ["#f3e6c6", "#cfae7c"] };
export const lookOf = (hobby: string): RegionLook => LOOKS[hobby] ?? PLAIN;
/** The angle of a region of land. */
export const angleOf = (hobby: string): number => lookOf(hobby).angle ?? 0;
/** The regions of land, by where they sit round the lake. */
export const LAND_ANGLES: number[] = Object.values(LOOKS).flatMap((l) => (l.angle === undefined ? [] : [l.angle])).sort((a, b) => a - b);
