import { melodyFromNames } from "./notes.js";

export const SAMPLE_PIECE = {
  id: "sample-ode-to-joy",
  title: "Ode to Joy",
  source: "sample",
  tempoBpm: 108,
  notes: melodyFromNames([
    "E4",
    "E4",
    "F4",
    "G4",
    "G4",
    "F4",
    "E4",
    "D4",
    "C4",
    "C4",
    "D4",
    "E4",
    "E4",
    "D4",
    "D4",
  ]),
};
