import { useEffect, useMemo, useRef, useState } from "react";
import { impactText, type ImpactRequest } from "./impactStages";
import { impactFlight, flightSample } from "./impactFlight";
import { usePreference } from "./preferences";

export function ImpactReplay({ replay, radius, anchorFor, drawFlight, subscribeToView, onClose }: { replay: ImpactRequest; radius: number; anchorFor: (depth: number) => [number, number]; drawFlight: (depth: number, color: string) => void; subscribeToView: (update: () => void) => () => void; onClose: () => void }) {
  const [scale, setScale] = usePreference("impactTimeScale", 0);
  const flight = useMemo(() => impactFlight(replay, radius, scale), [replay, radius, scale]);
  const [seconds, setSeconds] = useState(0), [paused, setPaused] = useState(false);
  const clock = useRef(0), floating = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), wake = useRef<HTMLDivElement>(null), leader = useRef<SVGLineElement>(null);
  const callbacks = useRef({ anchorFor, drawFlight }); callbacks.current = { anchorFor, drawFlight };
  const sample = flightSample(flight, seconds), current = flight.stops[sample.index]?.stage;
  const finished = seconds >= flight.duration;
  const paint = (time: number) => {
    const frame = flightSample(flight, time), stage = flight.stops[frame.index]?.stage;
    callbacks.current.drawFlight(frame.depth, stage?.color ?? "#ffc28a");
    const [x, y] = callbacks.current.anchorFor(frame.depth);
    const box = floating.current, container = root.current;
    if (wake.current) { wake.current.style.left = `${x}%`; wake.current.style.top = `${y}%`; }
    if (box && container) {
      const width = container.clientWidth, height = container.clientHeight;
      const px = x * width / 100, py = y * height / 100, bw = box.offsetWidth, bh = box.offsetHeight;
      let left = px >= bw + 48 ? px - bw - 36 : px + 36;
      left = Math.max(12, Math.min(width - bw - 12, left));
      let top = Math.max(12, Math.min(height - bh - 12, py - bh / 2));
      const controls = container.querySelector<HTMLElement>(".impact-replay-card");
      if (controls) {
        const cx = controls.offsetLeft, cy = controls.offsetTop;
        if (left + bw > cx - 12 && left < cx + controls.offsetWidth && top + bh > cy - 12 && top < cy + controls.offsetHeight) {
          if (cx >= bw + 24) left = cx - bw - 12;
          else top = Math.max(12, cy - bh - 12);
        }
      }
      box.style.left = `${left}px`; box.style.top = `${top}px`;
      const endX = px < left ? left : left + bw, endY = Math.max(top + 10, Math.min(top + bh - 10, py));
      if (leader.current) { leader.current.setAttribute("x1", String(px)); leader.current.setAttribute("y1", String(py)); leader.current.setAttribute("x2", String(endX)); leader.current.setAttribute("y2", String(endY)); }
    }
  };
  const paintRef = useRef(paint); paintRef.current = paint;
  useEffect(() => { clock.current = 0; setSeconds(0); setPaused(false); }, [flight]);
  useEffect(() => {
    paintRef.current(clock.current);
    return subscribeToView(() => paintRef.current(clock.current));
  }, [replay.id, subscribeToView]);
  useEffect(() => {
    if (paused || finished) { paintRef.current(clock.current); return; }
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      clock.current = Math.min(flight.duration, clock.current + (now - last) / 1000); last = now;
      paintRef.current(clock.current); setSeconds(clock.current);
      if (clock.current < flight.duration) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, finished, flight]);
  // A newly mounted number block needs its projected position after React commits it.
  useEffect(() => paintRef.current(clock.current), [sample.index, sample.hit]);
  const seek = (index: number) => { const time = flight.stops[index].arrival; clock.current = time; setSeconds(time); setPaused(true); paintRef.current(time); };
  return <div ref={root} className={`impact-replay${paused || finished ? " paused" : ""}`} aria-label={`Impact replay shot ${replay.shot.shot}`}>
    {current && sample.hit && <>
      <svg className="impact-leader" aria-hidden="true" style={{ color: current.color }}><line ref={leader} stroke="currentColor" strokeWidth="1.25" /></svg>
      <div className="impact-point" ref={wake} style={{ color: current.color }}><div className="impact-wake" key={`wake-${sample.index}`} /></div>
      <div className="impact-floating impact-values-window" ref={floating} style={{ color: current.color }} role="status" aria-label={`${current.label} impact values`}>
        <div className="impact-hit-values" key={sample.index}><b>{current.label.toUpperCase()}</b>{current.values.map(field => <div key={field.label} className="impact-hit-number"><span>{field.label}</span><strong>{impactText(field.value)}{field.value != null && field.unit ? ` ${field.unit}` : ""}</strong></div>)}</div>
      </div>
    </>}
    <section className="impact-replay-card" aria-label="Recorded shot values">
      <div className="impact-replay-title"><strong>SHOT {replay.shot.shot} · {impactText(replay.shot.time)} s</strong><button aria-label="Close impact replay" onClick={onClose}>×</button></div>
      <small>{replay.source}{!replay.solution ? " · Schematic; no measured shot path" : " · Measured hull/component path; illustrated shield offset"}</small>
      <label className="impact-speed">Playback speed <select aria-label="Impact playback speed" value={scale} onChange={e => setScale(Number(e.target.value))}><option value={0}>Auto slow motion</option>{[1, .1, .01, .001, .0001].map(n => <option key={n} value={n}>{n}×</option>)}</select></label>
      <small>{flight.speed ? `${impactText(flight.speed)} m/s · ${scale === 0 ? "auto readable slow motion" : `${impactText(flight.scale)}× local flight`}` : "No projectile speed available · illustrative travel"} · damage pauses 1.6 s</small>
      <div className="impact-stage-tabs">{flight.stops.map((s, i) => <button key={s.stage.kind} aria-pressed={i === sample.index && sample.hit} style={{ color: s.stage.color, borderColor: i === sample.index && sample.hit ? s.stage.color : undefined }} onClick={() => seek(i)}>{i + 1}</button>)}</div>
      <h3 style={{ color: current?.color }}>{!current ? "No damage recorded" : !sample.hit ? `Travelling → ${current.label}` : current.label}</h3>
      {current && sample.hit && <dl>{current.values.map(field => <div key={field.label}><dt>{field.label}</dt><dd style={{ color: current.color }}>{impactText(field.value)}{field.value != null && field.unit ? ` ${field.unit}` : ""}</dd></div>)}</dl>}
      <div className="impact-replay-controls"><button disabled={!sample.index} aria-label="Previous impact stage" onClick={() => seek(sample.index - 1)}>‹</button><button onClick={() => { if (finished) { clock.current = 0; setSeconds(0); setPaused(false); } else setPaused(p => !p); }}>{finished ? "Replay" : paused ? "Play" : "Pause"}</button><button disabled={sample.index >= flight.stops.length - 1} aria-label="Next impact stage" onClick={() => seek(sample.index + 1)}>›</button></div>
    </section>
  </div>;
}
