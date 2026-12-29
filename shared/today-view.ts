/**
 * What the Today screen gets beyond the plan and the run (`GET /api/today`), shared by the Worker and the dashboard.
 * The Worker decides the phase, the order of the rows and which actions are allowed; the screen only words them.
 */

/** `undecided`: no event yet today; `planned`: decided, not playing yet; `live`: playback verified and running. */
export type EventPhase = "undecided" | "planned" | "live" | "ended" | "stopped";

/** One row of the day's plan: the decision, each step, the end of the video, then the clean-up steps. */
export type TodayRow = {
  /** `decide`, `end`, or a step id. */
  key: string;
  /** When it is due or happened; null while unknown (the end of the video, the clean-up before it). */
  at: string | null;
  done: boolean;
  /** For the play step after a failed attempt. */
  attempt?: number;
};

export type TodayExtras = {
  phase: EventPhase;
  rows: TodayRow[];
  actions: { skip: boolean; startOver: boolean };
  /** The length of today's video in seconds, when the video library knows it. */
  videoSeconds: number | null;
};
