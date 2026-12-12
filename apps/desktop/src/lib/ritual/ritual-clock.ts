/** The time The Ritual's scripted animations follow: the real one on screen, a stepped one when filmed. */
export type RitualClock = {
  /** True while the story is being filmed frame by frame. */
  filming: boolean;
  now: () => number;
  frame: (tick: (now: number) => void) => number;
  cancelFrame: (id: number) => void;
  after: (ms: number, run: () => void) => number;
  cancelAfter: (id: number) => void;
};

export const liveClock: RitualClock = {
  filming: false,
  now: () => performance.now(),
  frame: (tick) => window.requestAnimationFrame(tick),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
  after: (ms, run) => window.setTimeout(run, ms),
  cancelAfter: (id) => window.clearTimeout(id),
};

export type FilmClock = RitualClock & {
  /** Moves time to `to` and runs whatever was waiting for it. */
  advance: (to: number) => void;
  /** True while something still waits on a later frame or a timer. */
  pending: () => boolean;
};

export const createFilmClock = (): FilmClock => {
  let time = 0;
  let nextId = 1;
  const frames = new Map<number, (now: number) => void>();
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    filming: true,
    now: () => time,
    frame: (tick) => {
      const id = nextId++;
      frames.set(id, tick);
      return id;
    },
    cancelFrame: (id) => frames.delete(id),
    after: (ms, run) => {
      const id = nextId++;
      timers.set(id, { at: time + ms, run });
      return id;
    },
    cancelAfter: (id) => timers.delete(id),
    pending: () => frames.size > 0 || timers.size > 0,
    advance: (to) => {
      time = to;
      for (const [id, timer] of timers) {
        if (timer.at > time) continue;
        timers.delete(id);
        timer.run();
      }
      const due = [...frames.values()];
      frames.clear();
      for (const tick of due) tick(time);
    },
  };
};
