/** The app tester: opens an app in a real browser on the server, uses it, and says what broke. */

export const SCREENS = { phone: { width: 390, height: 844 }, computer: { width: 1280, height: 800 } } as const;
export const LIMITS = { presses: 60, shots: 40, ms: 150_000, longest: 200_000, keep: 3, waiting: 3 } as const;

export interface TestStep {
  n: number;
  /** What the tester did, e.g. `Pressed "Lock"`. */
  did: string;
  /** Whether there is a picture of the screen afterwards, at /tests/:id/shots/:n. */
  shot: boolean;
  problem?: string;
}

export interface TestProblem {
  text: string;
  /** It breaks something. The others are only worth a look. */
  serious: boolean;
  /** The step it happened in. */
  step?: number;
}

export interface TestReport {
  steps: TestStep[];
  problems: TestProblem[];
  pressed: number;
  filled: number;
  /** Buttons it saw but didn't get to. */
  left: string[];
  /** One plain sentence. */
  summary: string;
}

export interface AppTest {
  id: string;
  projectId: string;
  status: 'working' | 'done' | 'failed' | 'stopped';
  /** What it is doing, or why it failed. */
  message: string;
  runId: string | null;
  report: TestReport | null;
  /** The app has been changed since this test. */
  outOfDate: boolean;
  createdAt: number;
  endedAt: number | null;
}

export interface TestsResponse {
  tests: AppTest[];
  /** Null when this machine has a browser to test with; otherwise why it can't. */
  unavailable: string | null;
}
