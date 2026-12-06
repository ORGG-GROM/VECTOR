import { PreferenceDetails } from "./PreferenceDetails";
import {
  SHIELD_FACES,
  allocations,
  reallocate,
  quadrantLayout,
  type ShieldFace,
} from "./shields";
import type { Scenario, RecordData } from "./types";
export function ShieldControls({
  ship,
  scenario,
  change,
  result,
  totalHp,
}: {
  ship: RecordData | undefined;
  scenario: Scenario;
  change: (p: Partial<Scenario>) => void;
  result?: any;
  totalHp?: number;
}) {
  const config = scenario.simulation ?? {},
    shares = allocations(config),
    quad = quadrantLayout(ship, config);
  const systems: { id: string; name: string; type: string }[] = [];
  const walk = (ports: any[], prefix = "") => {
    for (const p of ports ?? []) {
      const id = prefix + p.name;
      if (p.type === "PowerPlant" || p.type === "Shield")
        systems.push({
          id,
          name: p.equipped_item?.name ?? p.name,
          type: p.type,
        });
      walk(p.ports, id + "/");
    }
  };
  walk(ship?.ports ?? []);
  const hp = totalHp ?? ship?.shield?.hp ?? 0;
  const health = Object.fromEntries(
    SHIELD_FACES.map((n) => [
      n,
      config.shield_face_health?.[n] ?? scenario.shield,
    ]),
  ) as Record<ShieldFace, number>;
  const update = (
    a: Record<ShieldFace, number>,
    h: Record<ShieldFace, number>,
  ) =>
    change({
      shield: SHIELD_FACES.reduce((v, n) => v + a[n] * h[n], 0),
      simulation: { ...config, shield_allocations: a, shield_face_health: h },
    });
  const format = (n: number) =>
    n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return (
    <section className="shield-quadrants">
      <label>
        Shield layout
        <select
          aria-label="Shield layout"
          value={config.shield_layout ?? "AUTO"}
          onChange={(e) =>
            change({
              simulation: {
                ...config,
                shield_layout: e.target.value,
                shield_face_health: null,
                shield_allocations: null,
              },
            })
          }
        >
          <option value="AUTO">
            Auto · {ship?.shield?.face_type ?? "Bubble"}
          </option>
          <option value="BUBBLE">Bubble override</option>
          <option value="QUADRANT">Four-quadrant override</option>
        </select>
      </label>
      {systems.length > 0 && (
        <PreferenceDetails preference={"shield.system"} className="shield-system-controls">
          <summary>Initial system availability</summary>
          <p className="muted">
            Other components start active. Mark any already offline here;
            incoming damage and distortion update the selected component
            automatically. Shields require at least one active power plant.
          </p>
          {systems.map((p) => (
            <label key={p.id}>
              {p.type === "PowerPlant" ? "Power plant" : "Shield generator"} ·{" "}
              {p.name}
              <select
                aria-label={`${p.id} initial system state`}
                value={config.component_states?.[p.id] ?? "ACTIVE"}
                onChange={(e) =>
                  change({
                    simulation: {
                      ...config,
                      component_states: {
                        ...config.component_states,
                        [p.id]: e.target.value,
                      },
                    },
                  })
                }
              >
                <option value="ACTIVE">Active</option>
                <option value="SHUTDOWN">Already shut down</option>
                <option value="DESTROYED">Already destroyed</option>
              </select>
            </label>
          ))}
        </PreferenceDetails>
      )}
      {quad ? (
        <>
          <div className="section-heading">
            <b>Shield quadrants</b>
            <button
              aria-label="Reset shield allocations"
              onClick={() =>
                update(
                  Object.fromEntries(
                    SHIELD_FACES.map((n) => [n, 0.25]),
                  ) as Record<ShieldFace, number>,
                  health,
                )
              }
            >
              RESET · 25% EACH
            </button>
          </div>
          {SHIELD_FACES.map((n) => (
            <PreferenceDetails preference={`shield.face.${n}`}
              className={
                "shield-quadrant " + (result?.shield_face === n ? "active" : "")
              }
              key={n}
            >
              <summary>
                <b>
                  {n}
                  {result?.shield_face === n ? " · HIT FACE" : ""}
                </b>
                <small>
                  {format(hp * shares[n] * health[n])} /{" "}
                  {format(hp * shares[n])} HP
                </small>
              </summary>
              <label>
                Capacity allocation
                <input
                  aria-label={`${n} shield allocation`}
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={Number((shares[n] * 100).toFixed(2))}
                  onChange={(e) =>
                    update(
                      reallocate(shares, n, Number(e.target.value) / 100),
                      health,
                    )
                  }
                />
                %
              </label>
              <label>
                Remaining health <b>{Math.round(health[n] * 100)}%</b>
                <input
                  aria-label={`${n} shield health`}
                  type="range"
                  min="0"
                  max="100"
                  value={health[n] * 100}
                  onChange={(e) =>
                    update(shares, {
                      ...health,
                      [n]: Number(e.target.value) / 100,
                    })
                  }
                />
              </label>
            </PreferenceDetails>
          ))}
          <label>
            Weapon Lab face
            <select
              aria-label="Weapon Lab shield face"
              value={config.shield_face ?? "FRONT"}
              onChange={(e) =>
                change({
                  simulation: { ...config, shield_face: e.target.value },
                })
              }
            >
              {SHIELD_FACES.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <p className="muted">
            Fire Solution chooses the face from the firing bearing. Allocations
            always total 100%. The shield health slider sets every face
            together.
          </p>
        </>
      ) : (
        <p className="muted">Single bubble pool · sourced layout by default.</p>
      )}
      {result && (
        <p className="shield-text">
          Impact shield: {result.shield_face} ·{" "}
          {format(result.shield_face_max ?? 0)} maximum HP
          {quad ? " · quarter pool at equal allocation" : ""}
        </p>
      )}
    </section>
  );
}
