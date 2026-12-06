/** Last changing datum among enabled series, excluding flat post-destruction tails. */
export function lastVisibleTime(
  shots: any[],
  events: any[],
  series: { key: string; initial: number }[],
  distortion: boolean,
) {
  let time = 0;
  for (const { key, initial } of series) {
    if (typeof initial !== "number") continue;
    let previous = initial;
    for (const p of shots) {
      if (p[key] == null) break;
      if (p[key] !== previous) time = Math.max(time, p.time);
      previous = p[key];
    }
  }
  if (distortion) {
    let previous = { charge: 0, shutdown: false };
    for (const e of events) {
      if (e.charge !== previous.charge || e.shutdown !== previous.shutdown)
        time = Math.max(time, e.time);
      previous = e;
    }
  }
  return Math.max(time, shots[0]?.time ?? 0, 0.001);
}
export const plotX = (value: number, max: number) => 30 + (value / max) * 650;
export function stepPath(
  shots: any[],
  key: string,
  initial: number,
  axis: string,
  max: number,
) {
  if (!(initial > 0)) return "";
  let path = "M30 10";
  for (const p of shots) {
    if (axis === "time" && p.time > max) break;
    if (p[key] == null) break; // Unknown state must not be bridged as known health.
    path += ` H${plotX(axis === "time" ? p.time : p.shot, max)} V${10 + 100 * (1 - p[key] / initial)}`;
  }
  return path;
}
export function nearestShot(shots: any[], axis: string, value: number) {
  let best = 0;
  for (let i = 1; i < shots.length; i++)
    if (
      Math.abs((axis === "time" ? shots[i].time : shots[i].shot) - value) <
      Math.abs((axis === "time" ? shots[best].time : shots[best].shot) - value)
    )
      best = i;
  return best;
}
/** Inverse SVG screen transform includes viewBox letterboxing and browser scaling. */
export function cursorX(
  clientX: number,
  clientY: number,
  m: { a: number; b: number; c: number; d: number; e: number; f: number },
) {
  return (
    (m.d * (clientX - m.e) - m.c * (clientY - m.f)) / (m.a * m.d - m.b * m.c)
  );
}

/** Interpolate decay only, preserving instantaneous hits and shutdown transitions. */
export function distortionAt(events: any[], time: number) {
  let previous = events[0] ?? { time: 0, charge: 0, shutdown: false };
  for (const next of events) {
    if (next.time > time) {
      const decay = next.charge < previous.charge && next.time > previous.time;
      return {
        charge: decay
          ? previous.charge +
            ((next.charge - previous.charge) * (time - previous.time)) /
              (next.time - previous.time)
          : previous.charge,
        shutdown: !!previous.shutdown,
      };
    }
    previous = next;
  }
  return { charge: previous.charge, shutdown: !!previous.shutdown };
}
export function distortionPath(events: any[], max: number, threshold: number) {
  if (!(threshold > 0)) return "";
  let previous = events[0] ?? { time: 0, charge: 0 };
  let path = "M30 110";
  for (const next of events.filter((e) => e.time <= max)) {
    const x = plotX(next.time, max),
      y = 110 - 100 * Math.min(1, next.charge / threshold);
    if (next.charge > previous.charge) path += ` H${x} V${y}`;
    else path += ` L${x} ${y}`;
    previous = next;
  }
  return path;
}
