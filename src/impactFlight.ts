import { impactStages, type ImpactRequest, type ImpactStage } from "./impactStages";

export type FlightStop = { stage: ImpactStage; depth: number; anchorDepth?: number; arrival: number; departure: number };
export type Flight = { start: number; stop: number; duration: number; scale: number; speed: number | null; stops: FlightStop[] };
/** Local visible flight in metres. Armor and hull share the sourced hull surface;
 * only the shield stand-off is schematic, never used in combat calculations. */
export function impactFlight(replay: ImpactRequest, radius: number, requestedScale = 0): Flight {
  const shot = replay.shot, stages = impactStages(shot, replay.path, replay.area);
  const start = replay.area?.kind === "emp" ? -replay.area.engagement : -Math.max(3, radius * .25), shield = -Math.max(.3, radius * .025);
  const penetration = shot.event_kind === "ORDNANCE" ? 0 : Number.isFinite(shot.penetration) ? Math.max(0, shot.penetration) : 0;
  const reaches = shot.reach === true && replay.path != null;
  const stop = reaches ? Math.min(penetration, Math.max(0, replay.path!)) : penetration;
  const speed = !replay.pulse && replay.speed != null && Number.isFinite(replay.speed) && replay.speed > 0 ? replay.speed : null;
  const travel = (stop - start) / (speed ?? Math.max(1, stop - start));
  const scale = requestedScale > 0 ? requestedScale : Math.min(1, Math.max(.000001, travel / 1.8));
  let time = 0, depth = start;
  const stops = stages.map(stage => {
    const next = stage.kind === "electrical-area" ? (replay.area?.kind === "emp" ? start : 0) : stage.kind === "distortion" && replay.area?.kind === "distortion" ? 0 : stage.kind === "blast" ? (depth < 0 && stages.some(s => s.kind === "shield") ? depth : 0) : stage.kind === "shield" ? shield : stage.kind === "component" || stage.kind === "distortion" ? Math.max(0, replay.path ?? stop) : stage.kind === "penetration" ? stop : 0;
    // Distortion is an area effect, not physical penetration through armor.
    const target = replay.area?.kind === "emp" ? next : Math.max(depth, next);
    const physicalTravel = replay.area?.kind === "emp" ? 0 : (target - depth) / (speed ?? Math.max(1, stop - start)) / scale;
    const arrival = time + (requestedScale === 0 && target > depth && replay.area?.kind !== "emp" ? Math.max(.65, physicalTravel) : physicalTravel);
    time = arrival + 1.6; depth = target;
    return { stage, depth: target, anchorDepth: stage.kind === "distortion" ? replay.path ?? target : target, arrival, departure: time };
  });
  // Still fly to the surface if the recorded event caused no damage anywhere.
  const duration = stops.length ? time : -start / (speed ?? -start) / scale;
  return { start, stop: stops.at(-1)?.depth ?? 0, duration, scale, speed, stops };
}
export function flightSample(flight: Flight, seconds: number) {
  let previousDepth = flight.start, previousTime = 0;
  const area = flight.stops.find(s => s.stage.kind === "blast" || s.stage.kind === "electrical-area");
  const areaProgress = area ? Math.max(0, Math.min(1, (seconds - area.arrival) / (area.departure - area.arrival))) : 0;
  for (let index = 0; index < flight.stops.length; index++) {
    const stop = flight.stops[index];
    if (seconds < stop.departure) {
      const progress = stop.arrival > previousTime ? Math.max(0, Math.min(1, (seconds - previousTime) / (stop.arrival - previousTime))) : 1;
      return { index, areaProgress, anchorDepth: seconds >= stop.arrival ? stop.anchorDepth : undefined, hit: seconds >= stop.arrival, depth: previousDepth + (stop.depth - previousDepth) * progress };
    }
    previousDepth = stop.depth; previousTime = stop.departure;
  }
  return { index: Math.max(0, flight.stops.length - 1), areaProgress, anchorDepth: flight.stops.at(-1)?.anchorDepth, hit: true, depth: flight.stops.length ? flight.stop : flight.start * (1 - Math.min(1, seconds / flight.duration)) };
}
