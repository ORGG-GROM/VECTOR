import { useEffect, useMemo, useRef, useState } from "react";
import { impactText, type ImpactRequest } from "./impactStages";
import { impactFlight, flightSample } from "./impactFlight";
import { usePreference } from "./preferences";

export function ImpactReplay({ replay, radius, anchorFor, drawFlight, subscribeToView, onClose }: { replay: ImpactRequest; radius: number; anchorFor: (depth: number) => [number, number]; drawFlight: (depth: number, color: string, areaProgress: number) => void; subscribeToView: (update: () => void) => () => void; onClose: () => void }) {
  const [scale, setScale] = usePreference("impactTimeScale", 0);
  const [collapsed, setCollapsed] = usePreference("impactWindowCollapsed", false);
  const [savedPosition, setSavedPosition] = usePreference("impactWindowPosition", { x: -1, y: -1 });
  const manual = useRef(savedPosition.x >= 0 ? savedPosition : null);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const trail = useRef<SVGLineElement>(null), trailOutline = useRef<SVGLineElement>(null), projectile = useRef<SVGCircleElement>(null);
  const flight = useMemo(() => impactFlight(replay, radius, scale), [replay, radius, scale]);
  const [seconds, setSeconds] = useState(0), [paused, setPaused] = useState(false);
  const clock = useRef(0), floating = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), wake = useRef<HTMLDivElement>(null), leader = useRef<SVGLineElement>(null);
  const callbacks = useRef({ anchorFor, drawFlight }); callbacks.current = { anchorFor, drawFlight };
  const sample = flightSample(flight, seconds), current = flight.stops[sample.index]?.stage;
  const finished = seconds >= flight.duration;
  const paint = (time: number) => {
    const frame = flightSample(flight, time), stage = flight.stops[frame.index]?.stage;
    callbacks.current.drawFlight(frame.depth, stage?.color ?? "#ffc28a", frame.areaProgress);
    const [tx, ty] = callbacks.current.anchorFor(frame.depth);
    const [x, y] = callbacks.current.anchorFor(frame.anchorDepth ?? frame.depth);
    const box = floating.current, container = root.current;
    if (container) {
      const [sx, sy] = callbacks.current.anchorFor(flight.start);
      for (const line of [trail.current, trailOutline.current]) if (line) { line.setAttribute("x1", String(sx * container.clientWidth / 100)); line.setAttribute("y1", String(sy * container.clientHeight / 100)); line.setAttribute("x2", String(tx * container.clientWidth / 100)); line.setAttribute("y2", String(ty * container.clientHeight / 100)); }
      if (projectile.current) { projectile.current.setAttribute("cx", String(tx * container.clientWidth / 100)); projectile.current.setAttribute("cy", String(ty * container.clientHeight / 100)); }
    }
    if (wake.current) { wake.current.style.left = `${x}%`; wake.current.style.top = `${y}%`; }
    if (box && container) {
      const width = container.clientWidth, height = container.clientHeight;
      const px = x * width / 100, py = y * height / 100, bw = box.offsetWidth, bh = box.offsetHeight;
      let left = px >= bw + 36 ? px - bw - 120 : px + 120;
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
      if (manual.current) { left = manual.current.x * width; top = manual.current.y * height; }
      left = Math.max(12, Math.min(width - bw - 12, left)); top = Math.max(12, Math.min(height - bh - 12, top));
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
  useEffect(() => paintRef.current(clock.current), [sample.index, sample.hit, collapsed]);
  const seek = (index: number) => { const time = flight.stops[index].arrival; clock.current = time; setSeconds(time); setPaused(true); paintRef.current(time); };
  const savePosition = () => {
    if (floating.current && root.current) {
      const next = { x: floating.current.offsetLeft / root.current.clientWidth, y: floating.current.offsetTop / root.current.clientHeight };
      manual.current = next; setSavedPosition(next);
    }
  };
  const moveWindow = (dx: number, dy: number) => {
    const box = floating.current, container = root.current;
    if (!box || !container) return;
    manual.current = { x: (box.offsetLeft + dx) / container.clientWidth, y: (box.offsetTop + dy) / container.clientHeight };
    paintRef.current(clock.current);
  };
  return <div ref={root} className={`impact-replay${paused || finished ? " paused" : ""}`} aria-label={`Impact replay shot ${replay.shot.shot}`}>
    {replay.area?.kind !== "emp" && <svg className="impact-trajectory-front" aria-hidden="true" style={{ color: current?.color ?? "#ffc28a" }}><line ref={trailOutline} stroke="#06080b" strokeWidth="4" /><line ref={trail} stroke="currentColor" strokeWidth="1.8" /><circle ref={projectile} r="3" fill="white" /></svg>}
    {current && sample.hit && <>
      <svg className="impact-leader" aria-hidden="true" style={{ color: current.color }}><line ref={leader} stroke="currentColor" strokeWidth="1.25" /></svg>
      <div className="impact-point" ref={wake} style={{ color: current.color }}><div className="impact-wake" key={`wake-${sample.index}`} /></div>
      <div className={`impact-floating impact-values-window${collapsed ? " collapsed" : ""}`} ref={floating} style={{ color: current.color }} role="status" aria-label={`${current.label} impact values`}>
        <div className="impact-window-title" tabIndex={0} title="Drag to move; arrow keys to nudge" onPointerDown={event => {
          if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
          const box = floating.current; if (!box) return;
          event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setPaused(true);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.offsetLeft, top: box.offsetTop };
        }} onPointerMove={event => {
          const start = drag.current, container = root.current;
          if (!start || !container || start.id !== event.pointerId) return;
          manual.current = { x: (start.left + event.clientX - start.x) / container.clientWidth, y: (start.top + event.clientY - start.y) / container.clientHeight };
          paintRef.current(clock.current);
        }} onPointerUp={event => { if (drag.current?.id === event.pointerId) { drag.current = null; savePosition(); } }} onPointerCancel={() => { drag.current = null; savePosition(); }} onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          const delta: Record<string, [number, number]> = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] };
          if (delta[event.key]) { event.preventDefault(); setPaused(true); moveWindow(...delta[event.key]); savePosition(); }
        }}><b>{current.label.toUpperCase()}</b><div><button aria-label="Reset impact window position" title="Reset position" onClick={() => { manual.current = null; setSavedPosition({ x: -1, y: -1 }); paintRef.current(clock.current); }}>↺</button><button aria-label={collapsed ? "Expand impact values" : "Collapse impact values"} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>{collapsed ? "+" : "−"}</button></div></div>
        {!collapsed && <div className="impact-hit-values" key={sample.index}>{current.values.map(field => <div key={field.label} className="impact-hit-number"><span>{field.label}</span><strong>{impactText(field.value)}{field.value != null && field.unit ? ` ${field.unit}` : ""}</strong></div>)}</div>}

      </div>
    </>}
    <section className="impact-replay-card" aria-label="Recorded shot values">
      <div className="impact-replay-title"><strong>SHOT {replay.shot.shot} · {impactText(replay.shot.time)} s</strong><button aria-label="Close impact replay" onClick={onClose}>×</button></div>
      <small>{replay.source}{!replay.solution ? " · Schematic; no measured shot path" : " · Measured hull/component path; illustrated shield offset"}</small>
      <label className="impact-speed">Playback speed <select aria-label="Impact playback speed" value={scale} onChange={e => setScale(Number(e.target.value))}><option value={0}>Auto slow motion</option>{[1, .1, .01, .001, .0001].map(n => <option key={n} value={n}>{n}×</option>)}</select></label>
      <small>{replay.area?.kind === "emp" ? `EMP pulse centered at ${impactText(replay.area.engagement)} m engagement distance` : flight.speed ? `${impactText(flight.speed)} m/s · ${scale === 0 ? "auto readable slow motion" : `${impactText(flight.scale)}× local flight`}` : "No projectile speed available · illustrative travel"} · damage pauses 1.6 s</small>
      <div className="impact-stage-tabs">{flight.stops.map((s, i) => <button key={s.stage.kind} aria-pressed={i === sample.index && sample.hit} style={{ color: s.stage.color, borderColor: i === sample.index && sample.hit ? s.stage.color : undefined }} onClick={() => seek(i)}>{i + 1}</button>)}</div>
      <h3 style={{ color: current?.color }}>{!current ? "No damage recorded" : !sample.hit ? `Travelling → ${current.label}` : current.label}</h3>
      {current && sample.hit && <dl>{current.values.map(field => <div key={field.label}><dt>{field.label}</dt><dd style={{ color: current.color }}>{impactText(field.value)}{field.value != null && field.unit ? ` ${field.unit}` : ""}</dd></div>)}</dl>}
      <div className="impact-replay-controls"><button disabled={!sample.index} aria-label="Previous impact stage" onClick={() => seek(sample.index - 1)}>‹</button><button onClick={() => { if (finished) { clock.current = 0; setSeconds(0); setPaused(false); } else setPaused(p => !p); }}>{finished ? "Replay" : paused ? "Play" : "Pause"}</button><button disabled={sample.index >= flight.stops.length - 1} aria-label="Next impact stage" onClick={() => seek(sample.index + 1)}>›</button></div>
    </section>
  </div>;
}
