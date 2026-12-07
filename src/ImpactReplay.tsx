import { useEffect, useRef, useState } from "react";
import { impactStages, impactText, type ImpactRequest } from "./impactStages";

export function ImpactReplay({ replay, anchorFor, subscribeToView, onClose }: { replay: ImpactRequest; anchorFor: (anchor: "impact" | "component") => [number, number]; subscribeToView: (update: () => void) => () => void; onClose: () => void }) {
  const [index, setIndex] = useState(0), [paused, setPaused] = useState(false);
  const stages = impactStages(replay.shot, replay.path), current = stages[index];
  const floating = useRef<HTMLDivElement>(null);
  const project = useRef(anchorFor); project.current = anchorFor;
  const subscribe = useRef(subscribeToView); subscribe.current = subscribeToView;
  useEffect(() => {
    if (paused || index >= stages.length - 1) return;
    const timer = setTimeout(() => setIndex(i => i + 1), 1100);
    return () => clearTimeout(timer);
  }, [index, paused, stages.length]);
  useEffect(() => {
    const position = () => {
      const [x, y] = project.current(current.anchor);
      if (floating.current) { floating.current.style.left = `${x}%`; floating.current.style.top = `${y}%`; }
    };
    position();
    return subscribe.current(position);
  }, [current.anchor]);
  return <div className={`impact-replay${paused ? " paused" : ""}`} aria-label={`Impact replay shot ${replay.shot.shot}`}>
    <div className="impact-floating" ref={floating} style={{ color: current.color }}>
      <div className="impact-wake" key={`wake-${index}`} />
      <div className="impact-hit-values" key={index}><b>{current.label.toUpperCase()}</b>{current.values.map((field, i) => <div key={field.label} className="impact-hit-number" style={{ animationDelay: `${i * 45}ms` }}><strong>{impactText(field.value)}{field.value != null && field.unit ? ` ${field.unit}` : ""}</strong><span>{field.label}</span></div>)}</div>
    </div>
    <section className="impact-replay-card" aria-label="Recorded shot values">
      <div className="impact-replay-title"><strong>SHOT {replay.shot.shot} · {impactText(replay.shot.time)} s</strong><button aria-label="Close impact replay" onClick={onClose}>×</button></div>
      <small>{replay.source}{!replay.solution ? " · Schematic placement; no measured shot path" : " · Recorded path"}</small>
      <div className="impact-stage-tabs">{stages.map((s, i) => <button key={s.label} aria-pressed={i === index} style={{ color: s.color, borderColor: i === index ? s.color : undefined }} onClick={() => { setIndex(i); setPaused(true); }}>{i + 1}</button>)}</div>
      <h3 style={{ color: current.color }}>{index + 1}. {current.label}</h3>
      <dl>{current.values.map(field => <div key={field.label}><dt>{field.label}</dt><dd style={{ color: current.color }}>{impactText(field.value)}{field.value != null && field.unit ? ` ${field.unit}` : ""}</dd></div>)}</dl>
      <div className="impact-replay-controls"><button disabled={!index} aria-label="Previous impact stage" onClick={() => { setIndex(i => i - 1); setPaused(true); }}>‹</button><button onClick={() => { if (index === stages.length - 1) setIndex(0); setPaused(p => index === stages.length - 1 ? false : !p); }}>{index === stages.length - 1 ? "Replay" : paused ? "Play" : "Pause"}</button><button disabled={index === stages.length - 1} aria-label="Next impact stage" onClick={() => { setIndex(i => i + 1); setPaused(true); }}>›</button></div>
    </section>
  </div>;
}
