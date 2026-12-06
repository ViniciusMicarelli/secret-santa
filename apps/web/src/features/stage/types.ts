export type Clue = { id: number; icon: string; body: string };
export type HostState = {
  state: "draft" | "live" | "revealed";
  shown: number;
  clues: Clue[];
  guesses: number;
  maxClues: number;
  clueLength: number;
};
export type Guess = { name: string; pick: string; correct: boolean };
export type View = {
  hostId: number;
  hostName: string;
  phase: "live" | "suspense" | "revealed";
  clues: Clue[];
  total: number;
  mine: boolean;
  myGuess: number | null;
  revealIn?: number;
  target?: { id: number; name: string };
  guesses?: Guess[];
};
