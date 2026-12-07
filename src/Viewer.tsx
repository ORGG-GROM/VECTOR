import { createStructureSurface, structureRegionMaterial, structureHealthColor } from "./structureOverlay";
import { createFlightOverlay } from "./flightOverlay";
import { impactFlight } from "./impactFlight";
import { ImpactReplay } from "./ImpactReplay";
import type { ImpactRequest } from "./impactStages";
import { usePreference } from "./preferences";
import { createAreaOverlay, areaOrigin } from "./areaOverlay";
import { createGooglyEyes, animateGooglyEyes, COSMETIC_LAYER } from "./googly";
import {
  triangleParts,
  structuralVolumes,
  type StructuralPart,
} from "./structure";
import { buildBVH } from "./geometry";
import { acceleratedRaycast } from "three-mesh-bvh";
import { isCoreComponent, targetClass } from "./components";
import {
  pickComponent,
  setComponentVisibility,
  validHover,
} from "./interaction";
import { hoverFields } from "./loadout";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { aimCamera, fitDistance, VIEW_DIRECTIONS } from "./camera";
import { componentMatrix } from "./geometry";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  GeometryData,
  Solution,
  ComponentVolume,
  CustomRay,
} from "./types";
export interface ViewerHandle {
  solve: (
    id: string,
    depth: number | null,
    near: number,
    far: number,
    area?: import("./geometry").AreaOptions,
    customRay?: CustomRay,
    hullBlastRadius?: number,
  ) => Promise<Solution[]>;
  view: (name: string) => void;
  bearing: (s: Solution) => void;
}
const palette: Record<string, number> = {
  Door: 0xb69ee8,
  PowerPlant: 0xedb35b,
  Shield: 0x55cee6,
  Cooler: 0x74abff,
  QuantumDrive: 0xc597ef,
  JumpDrive: 0xc597ef,
  Relay: 0x8ddf9d,
  WeaponGun: 0xc6ccd0,
  Turret: 0xc6ccd0,
  MissileLauncher: 0xc6ccd0,
  MainThruster: 0x31d6a0,
  ManneuverThruster: 0xe2d35d,
  ManeuverThruster: 0xe2d35d,
};
async function load(url: string) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const gs: T.BufferGeometry[] = [];
  gltf.scene.traverse((o) => {
    if (o instanceof T.Mesh) {
      let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const key of Object.keys(g.attributes))
        if (key !== "position") g.deleteAttribute(key);
      gs.push(g);
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) =>
        m.dispose(),
      );
    }
  });
  if (gs.some((g) => !!g.index) !== gs.every((g) => !!g.index)) {
    for (let i = 0; i < gs.length; i++)
      if (gs[i].index) {
        const old = gs[i];
        gs[i] = old.toNonIndexed();
        old.dispose();
      }
  }
  const g = mergeGeometries(gs);
  gs.forEach((g) => g.dispose());
  if (!g) throw Error("No mesh triangles");
  g.computeVertexNormals();
  return g;
}
function clear(group: T.Group) {
  group.traverse((o) => {
    const drawable = o as any;
    if (drawable.geometry && drawable.material) {
      drawable.geometry.dispose();
      (Array.isArray(drawable.material)
        ? drawable.material
        : [drawable.material]
      ).forEach((m: T.Material) => m.dispose());
    }
  });
  group.clear();
}
const EMPTY_STRUCTURE_STATE: Record<string, any>[] = [];
export const Viewer = forwardRef<
  ViewerHandle,
  {
    geometry: GeometryData | null;
    active?: boolean;
    component: string;
    solution: Solution | null;
    areaInner?: number;
    areaOuter?: number;
    areaEmp?: boolean;
    engagementDistance?: number;
    disabled?: boolean;
    onSelect?: (id: string) => void;
    customAim?: boolean;
    aimRay?: CustomRay | null;
    onAim?: (ray: CustomRay) => void;
    googlyEyes?: boolean;
    structuralParts?: StructuralPart[];
    onStructureReady?: (ids: string[]) => void;
    structuralState?: Record<string, any>[];
    componentHp?: number | null;
    distortionCharge?: number;
    distortionShutdown?: boolean;
    componentMaxHp?: number | null;
    replay?: ImpactRequest | null;
    onCloseReplay?: () => void;
    onReady: () => void;
  }
>(
  (
    {
      geometry,
      active = true,
      component,
      solution,
      disabled,
      areaInner = 0,
      areaOuter = 0,
      areaEmp = false,
      engagementDistance = 0,
      onSelect,
      customAim = false,
      aimRay = null,
      onAim,
      onReady,
      replay = null,
      onCloseReplay,
      componentHp,
      componentMaxHp,
      distortionCharge = 0,
      distortionShutdown = false,
      googlyEyes = false,
      structuralParts = [],
      structuralState = EMPTY_STRUCTURE_STATE,
      onStructureReady,
    },
    ref,
  ) => {
    const mount = useRef<HTMLDivElement>(null),
      state = useRef<any>(null),
      current = useRef({ geometry, component });
    current.current = { geometry, component };
    const visible = useRef(active);
    visible.current = active;
    useEffect(() => {
      state.current?.resumeAnimation?.(active && googlyEyes);
      if (active) state.current?.draw();
    }, [active, googlyEyes]);
    const ready = useRef(onReady);
    ready.current = onReady;
    const select = useRef(onSelect);
    select.current = onSelect;
    const aimInput = useRef({ customAim, onAim });
    aimInput.current = { customAim, onAim };
    const structureReady = useRef(onStructureReady);
    structureReady.current = onStructureReady;
    const cosmetics = useRef(googlyEyes);
    cosmetics.current = googlyEyes;
    const [background, setBackground] = usePreference("viewer.background", "#06080b");
    const [showGrid, setShowGrid] = usePreference("viewer.grid", false);
    const [gridColor, setGridColor] = usePreference("viewer.gridColor", "#35424a");
    const [showArea, setShowArea] = usePreference("viewer.area", false);
    const [menu, setMenu] = usePreference("viewer.menu", "");
    const hasArea = Number.isFinite(areaOuter) && areaOuter > 0;
    const innerArea = Math.max(0, Math.min(areaInner, areaOuter));
    const [mode, setMode] = usePreference("viewer.mode", "Components");
    const displayMode = useRef(mode);
    displayMode.current = mode;
    const [structureVolumes, setStructureVolumes] = useState<ComponentVolume[]>(
      [],
    );
    const [loadedRevision, setLoadedRevision] = useState(0);
    const [hover, setHover] = useState<{
      id: string;
      x: number;
      y: number;
    } | null>(null);
    const hoverId = useRef<string | null>(null);
    const [error, setError] = useState(""),
      [opacity, setOpacity] = usePreference("viewer.opacity", 0.65),
      [cut, setCut] = usePreference("viewer.cut", "None"),
      [debug, setDebug] = usePreference("viewer.debug", false),
      [hidden, setHidden] = usePreference<string[]>("viewer.hidden", []),
      [stats, setStats] = useState(""),
      [exported, setExported] = useState("");
    const worker = useRef<Worker | null>(null),
      pending = useRef(
        new Map<
          number,
          { resolve: (v: any) => void; reject: (e: any) => void }
        >(),
      ),
      seq = useRef(0);
    const request = (payload: any, transfer: Transferable[] = []) =>
      new Promise<any>((resolve, reject) => {
        const id = ++seq.current;
        pending.current.set(id, { resolve, reject });
        if (worker.current)
          worker.current.postMessage({ ...payload, id }, transfer);
        else {
          pending.current.delete(id);
          reject(Error("Collision worker unavailable"));
        }
      });
    const aim = (direction: T.Vector3, target?: T.Vector3, scale?: number) => {
      const s = state.current;
      if (!s) return;
      const center = target ?? s.center;
      const distance =
        scale !== undefined
          ? s.radius * scale
          : s.bounds
            ? fitDistance(s.bounds, s.camera, direction, center)
            : s.radius;
      aimCamera(s.camera, s.controls, center, direction, distance);
      s.draw();
    };
    useImperativeHandle(
      ref,
      () => ({
        async solve(id, depth, near, far, area, customRay, hullBlastRadius) {
          const g = current.current.geometry,
            c =
              g?.components.find((c) => c.id === id) ??
              state.current?.structureVolumes?.find(
                (c: ComponentVolume) => c.id === id,
              );
          if (!c || !g) return [];
          const result = await request({
            type: "solve",
            component: c,
            bulkheads: g.bulkheads,
            depth,
            near,
            far,
            area,
            customRay,
            hullBlastRadius,
          });
          setStats(
            (s) =>
              s.split(" · search")[0] +
              ` · search ${result.milliseconds.toFixed(1)} ms`,
          );
          return result.solutions;
        },
        view(name) {
          aim(
            new T.Vector3(
              ...(VIEW_DIRECTIONS[name] ?? VIEW_DIRECTIONS.Perspective),
            ),
          );
        },
        bearing(s) {
          aim(new T.Vector3(...s.direction), new T.Vector3(...s.end));
        },
      }),
      [],
    );
    useEffect(() => {
      const el = mount.current!;
      let renderer: T.WebGLRenderer;
      try {
        renderer = new T.WebGLRenderer({
          antialias: true,
          preserveDrawingBuffer: true,
        });
      } catch {
        setError("WebGL unavailable");
        return;
      }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setClearColor(background);
      renderer.localClippingEnabled = true;
      el.appendChild(renderer.domElement);
      const scene = new T.Scene(),
        camera = new T.PerspectiveCamera(42, 1, 0.03, 10000),
        controls = new OrbitControls(camera, renderer.domElement);
      camera.layers.enable(COSMETIC_LAYER);
      camera.position.set(23, 20, -28);
      controls.enableDamping = false;
      controls.minDistance = 0.2;
      controls.maxDistance = 2000;
      scene.add(new T.HemisphereLight(0xffffff, 0x424a50, 2.8));
      const light = new T.DirectionalLight(0xffffff, 3);
      light.position.set(20, 40, -20);
      scene.add(light);
      const hull = new T.Group(),
        components = new T.Group(),
        overlay = new T.Group(),
        axes = new T.Group(),
        shipRoot = new T.Group(),
        structure = new T.Group();
      scene.add(shipRoot, overlay, axes);
      const componentScene = new T.Scene(); componentScene.add(components);
      const grid = new T.GridHelper(200, 40, gridColor, gridColor);
      grid.layers.set(COSMETIC_LAYER); grid.visible = showGrid;
      const gridMaterial = grid.material as T.LineBasicMaterial;
      gridMaterial.transparent = true; gridMaterial.opacity = 0.3; gridMaterial.depthWrite = false;
      scene.add(grid);
      shipRoot.name = "ShipRoot";
      shipRoot.add(hull);
      let draws = 0;
      const s: any = {
        scene,
        grid,
        shipRoot,
        structure,
        camera,
        controls,
        renderer,
        hull,
        components,
        componentScene,
        overlay,
        axes,
        center: new T.Vector3(),
        radius: 40,
        lod: null,
      };
      s.draw = () => {
        if (!visible.current || !el.clientWidth || !el.clientHeight) return;
        const t = performance.now();
        s.lod?.update(camera);
        renderer.render(scene, camera);
        const triangles = renderer.info.render.triangles;
        const autoClear = renderer.autoClear; renderer.autoClear = false;
        try {
          if (s.structureSurface && s.structure.visible && s.structure.children.some((mesh: T.Object3D) => mesh.visible)) {
            renderer.clearDepth(); renderer.render(s.structureSurface.scene, camera);
          }
          renderer.render(s.componentScene, camera);
          if (s.flightScene) { renderer.clearDepth(); renderer.render(s.flightScene, camera); }
        } finally { renderer.autoClear = autoClear; }
        if (++draws % 10 === 0 || draws <= 10)
          setStats(
            `LOD ${s.lod?.getCurrentLevel() ?? 0} · ${triangles.toLocaleString()} triangles · ${(performance.now() - t).toFixed(1)} ms CPU submit`,
          );
      };
      state.current = s;
      let animation = 0,
        lastFrame = performance.now();
      const frame = (now: number) => {
        if (s.eyes?.visible) {
          if (animateGooglyEyes(s.eyes, camera, (now - lastFrame) / 1000))
            s.draw();
        }
        lastFrame = now;
        animation = requestAnimationFrame(frame);
      };
      s.resumeAnimation = (run: boolean) => {
        cancelAnimationFrame(animation);
        lastFrame = performance.now();
        if (run) animation = requestAnimationFrame(frame);
      };
      s.resumeAnimation(visible.current && cosmetics.current);
      const pick = (ray: T.Raycaster) => {
        const c =
          displayMode.current !== "Structure"
            ? pickComponent(ray, components.children)
            : null;
        if (c) return c;
        if (displayMode.current !== "Components" && s.collisionMesh) {
          ray.layers.set(2);
          const hit = ray.intersectObject(s.collisionMesh, false)[0];
          return hit ? (s.faceParts?.[hit.faceIndex ?? -1] ?? null) : null;
        }
        return null;
      };
      let down = new T.Vector2();
      const pointerDown = (e: PointerEvent) => down.set(e.clientX, e.clientY);
      const pointerUp = (e: PointerEvent) => {
        if (down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 4) return;
        const rect = renderer.domElement.getBoundingClientRect();
        const pointer = new T.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        const raycaster = new T.Raycaster();
        raycaster.setFromCamera(pointer, camera);
        if (aimInput.current.customAim && e.button === 0 && s.collisionMesh) {
          raycaster.layers.set(2);
          const hit = raycaster.intersectObject(s.collisionMesh, false)[0];
          if (hit)
            aimInput.current.onAim?.({
              part: s.faceParts?.[hit.faceIndex ?? -1] ?? null,
              origin: raycaster.ray.origin.toArray(),
              direction: raycaster.ray.direction.toArray(),
              entry: hit.point.toArray(),
            });
          return;
        }
        if (e.button !== 0) return;
        const hit = pick(raycaster);
        if (hit) select.current?.(hit);
      };
      const clearHover = () => {
        hoverId.current = null;
        setHover(null);
        renderer.domElement.style.cursor = "";
      };
      const pointerMove = (e: PointerEvent) => {
        if (e.buttons) {
          clearHover();
          return;
        }
        const rect = renderer.domElement.getBoundingClientRect();
        const ray = new T.Raycaster();
        ray.setFromCamera(
          new T.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          ),
          camera,
        );
        const id = pick(ray);
        hoverId.current = id;
        renderer.domElement.style.cursor = id ? "pointer" : "";
        const card = el.querySelector(".component-hover") as HTMLElement | null;
        const width = card?.offsetWidth ?? 238,
          height = card?.offsetHeight ?? 240;
        const x = e.clientX - rect.left,
          y = e.clientY - rect.top;
        setHover(
          id
            ? {
                id,
                x: Math.max(
                  8,
                  x + 16 + width > rect.width ? x - width - 16 : x + 16,
                ),
                y: Math.max(
                  8,
                  y + 16 + height > rect.height ? y - height - 16 : y + 16,
                ),
              }
            : null,
        );
      };
      renderer.domElement.addEventListener("pointerdown", pointerDown);
      renderer.domElement.addEventListener("pointerup", pointerUp);
      renderer.domElement.addEventListener("pointermove", pointerMove);
      renderer.domElement.addEventListener("pointerleave", clearHover);
      controls.addEventListener("change", s.draw);
      let poseTimer: ReturnType<typeof setTimeout>;
      const savePose = () => {
        clearTimeout(poseTimer);
        const id = current.current.geometry?.ship_id;
        if (!id) return;
        poseTimer = setTimeout(() => localStorage.setItem(`vector.viewer.camera.${id}`, JSON.stringify({ position: camera.position.toArray(), target: controls.target.toArray() })), 250);
      };
      controls.addEventListener("change", savePose);
      const resize = new ResizeObserver(() => {
        if (!visible.current || !el.clientWidth || !el.clientHeight) return;
        camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
        camera.updateProjectionMatrix();
        renderer.setSize(el.clientWidth, el.clientHeight);
        s.overlay.traverse((o: any) =>
          o.material?.resolution?.set(el.clientWidth, el.clientHeight),
        );
        s.draw();
      });
      resize.observe(el);
      s.draw();
      return () => {
        cancelAnimationFrame(animation);
        resize.disconnect();
        clearTimeout(poseTimer);
        controls.removeEventListener("change", savePose);
        grid.geometry.dispose(); (grid.material as T.Material).dispose();
        controls.dispose();
        [shipRoot, structure, components, overlay, axes].forEach(clear);
        s.structureSurface?.material.dispose();
        s.collisionMesh?.geometry.dispose();
        renderer.dispose();
        renderer.domElement.removeEventListener("pointerdown", pointerDown);
        renderer.domElement.removeEventListener("pointerup", pointerUp);
        renderer.domElement.removeEventListener("pointermove", pointerMove);
        renderer.domElement.removeEventListener("pointerleave", clearHover);
        renderer.domElement.remove();
        state.current = null;
      };
    }, []);
    useEffect(() => {
      const s = state.current;
      if (!s) return;
      let cancelled = false;
      setError("");
      clear(s.hull);
      clear(s.structure);
      s.structureSurface?.material.dispose(); s.structureSurface = null;
      if (s.eyes) {
        clear(s.eyes);
        s.shipRoot.remove(s.eyes);
        s.eyes = null;
      }
      s.collisionMesh?.geometry.dispose();
      s.collisionMesh = null;
      setStructureVolumes([]);
      clear(s.components);
      hoverId.current = null;
      setHover(null);
      clear(s.axes);
      s.lod = null;
      worker.current?.terminate();
      pending.current.forEach((p) => p.reject(Error("Geometry changed")));
      pending.current.clear();
      worker.current = null;
      if (!geometry) {
        s.draw();
        return;
      }
      const w = new Worker(new URL("./geometry.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.current = w;
      w.onmessage = (e) => {
        const p = pending.current.get(e.data.id);
        pending.current.delete(e.data.id);
        if (e.data.error) p?.reject(Error(e.data.error));
        else p?.resolve(e.data);
      };
      w.onerror = () => {
        pending.current.forEach((p) =>
          p.reject(Error("Collision worker failed")),
        );
        pending.current.clear();
      };
      const storedPose = localStorage.getItem(`vector.viewer.camera.${geometry.ship_id}`);
      (async () => {
        const loaded = await Promise.all(
          (geometry.lods ?? [geometry.model]).map(load),
        );
        if (cancelled) {
          loaded.forEach((g) => g.dispose());
          return;
        }
        const bounds = new T.Box3().setFromBufferAttribute(
          loaded[0].getAttribute("position") as T.BufferAttribute,
        );
        s.bounds = bounds;
        s.center.copy(bounds.getCenter(new T.Vector3()));
        s.radius = bounds.getSize(new T.Vector3()).length() * 1.25;
        s.lod = new T.LOD();
        loaded.forEach((g, i) => {
          const m = new T.Mesh(
            g,
            new T.MeshStandardMaterial({
              color: 0x849398,
              metalness: 0.2,
              roughness: 0.7,
              side: T.DoubleSide,
              transparent: true,
              opacity: 0.65,
              depthWrite: true,
            }),
          );
          s.lod.addLevel(
            m,
            i === 0 ? 0 : s.radius * (i === 1 ? 1.8 : 3.2),
            0.16,
          );
        });
        s.hull.add(s.lod);
        for (const c of geometry.components.filter(isCoreComponent)) {
          const m = new T.Mesh(
            new T.BoxGeometry(
              ...(c.halfSize.map((x) => x * 2) as [number, number, number]),
            ),
            new T.MeshBasicMaterial({
              color: palette[c.type] ?? 0x899a9d,
              transparent: true,
              opacity: 0.75,
              depthTest: false,
            }),
          );
          m.applyMatrix4(componentMatrix(c));
          m.name = c.id;
          setComponentVisibility(m, !hidden.includes(c.type));
          m.userData.type = c.type;
          m.userData.targetClass = targetClass(c);
          m.renderOrder = 500;
          s.components.add(m);
        }
        aim(new T.Vector3(1, 0.7, -1));
        try {
          const pose = JSON.parse(storedPose ?? "null");
          if (pose && [pose.position, pose.target].every(a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite))) {
            s.camera.position.fromArray(pose.position); s.controls.target.fromArray(pose.target); s.controls.update();
          }
        } catch {}
        s.draw();
        setLoadedRevision((x) => x + 1);
        const collision = await load(geometry.collision ?? geometry.model);
        if (cancelled) {
          collision.dispose();
          return;
        }
        const positions = new Float32Array(
          collision.getAttribute("position").array,
        );
        const indices = collision.index
          ? new Uint32Array(collision.index.array)
          : null;
        const faces = triangleParts(
          geometry,
          structuralParts,
          (collision.index?.count ?? collision.getAttribute("position").count) /
            3,
        );
        const meshIds = Array<string | null>(faces.length).fill(null);
        for (const r of geometry.structural_regions ?? [])
          meshIds.fill(r.mesh_id, r.start, r.start + r.count);
        collision.userData.triangleParts = faces;
        const collisionBvh = buildBVH(collision);
        (collision as any).boundsTree = collisionBvh;
        s.faceParts = faces;
        s.structureVolumes = structuralVolumes(
          collision,
          faces,
          structuralParts,
        );
        setStructureVolumes(s.structureVolumes);
        structureReady.current?.(
          s.structureVolumes.map((c: ComponentVolume) => c.id),
        );
        s.collisionMesh = new T.Mesh(
          collision,
          new T.MeshBasicMaterial({ side: T.DoubleSide }),
        );
        s.collisionMesh.raycast = acceleratedRaycast;
        s.collisionMesh.layers.set(2);
        s.collisionMesh.updateMatrixWorld();
        const regionIndices = new Map<string, number[]>();
        for (let f = 0; f < faces.length; f++) {
          const id = faces[f];
          if (!id) continue;
          const ids = regionIndices.get(id) ?? [];
          regionIndices.set(id, ids);
          for (let j = 0; j < 3; j++)
            ids.push(
              collision.index ? collision.index.getX(f * 3 + j) : f * 3 + j,
            );
        }
        for (const volume of s.structureVolumes) {
          const region = new T.BufferGeometry();
          region.setAttribute("position", collision.getAttribute("position"));
          region.setAttribute("normal", collision.getAttribute("normal"));
          region.setIndex(regionIndices.get(volume.id)!);
          const mesh = new T.Mesh(
            region,
            structureRegionMaterial(),
          );
          mesh.name = volume.id; mesh.renderOrder = 1; mesh.layers.set(COSMETIC_LAYER); mesh.raycast = () => {};
          s.structure.add(mesh);
        }
        s.structureSurface = createStructureSurface(collision, s.structure);
        s.eyes = createGooglyEyes(collisionBvh, geometry.orientation);
        s.eyes.visible = cosmetics.current;
        s.shipRoot.add(s.eyes);
        setLoadedRevision((x) => x + 1);
        s.draw();
        await request(
          { type: "init", positions, indices, triangleParts: faces, meshIds },
          indices ? [positions.buffer, indices.buffer] : [positions.buffer],
        );
        if (!cancelled) ready.current();
      })().catch((e) => {
        if (!cancelled) setError(String(e));
      });
      return () => {
        cancelled = true;
        w.terminate();
        if (worker.current === w) worker.current = null;
        pending.current.forEach((p) => p.reject(Error("Geometry changed")));
        pending.current.clear();
      };
    }, [geometry]);
    useEffect(() => {
      const s = state.current; if (!s) return;
      s.renderer.setClearColor(background);
      s.grid.visible = showGrid;
      const colors = s.grid.geometry.getAttribute("color"), color = new T.Color(gridColor);
      for (let i = 0; i < colors.count; i++) colors.setXYZ(i, color.r, color.g, color.b);
      colors.needsUpdate = true;
      s.grid.position.y = (s.bounds?.min.y ?? 0) - 0.05;
      s.grid.scale.setScalar(Math.max(1, s.radius * 2 / 200));
      s.draw();
    }, [background, showGrid, gridColor, loadedRevision]);
    useEffect(() => {
      const s = state.current;
      if (!s) return;
      const apply = () => {
        s.hull.traverse((o: any) => {
          if (o.isMesh) {
            o.material.opacity = opacity;
            const normals: Record<string, number[]> = {
              Port: [1, 0, 0],
              Starboard: [-1, 0, 0],
              Top: [0, -1, 0],
              Bottom: [0, 1, 0],
              Front: [0, 0, 1],
              Rear: [0, 0, -1],
            };
            o.material.clippingPlanes = normals[cut]
              ? [
                  new T.Plane().setFromNormalAndCoplanarPoint(
                    new T.Vector3(...normals[cut]),
                    s.center,
                  ),
                ]
              : [];
            o.material.needsUpdate = true;
          }
        });
        s.components.children.forEach((o: any) => {
          setComponentVisibility(
            o,
            mode !== "Structure" && !hidden.includes(o.userData.type),
          );
          o.material.color.setHex(
            o.name === component
              ? distortionCharge > 0 || distortionShutdown
                ? 0x163f8c
                : disabled
                  ? 0xff3549
                  : 0xff6a2d
              : o.name === hover?.id
                ? 0xe6a572
                : (palette[o.userData.type] ?? 0x899a9d),
          );
          o.material.opacity =
            o.name === component ? 1 : o.name === hover?.id ? 0.8 : 0.55;
        });
        s.structure.visible = mode !== "Components";
        s.structure.children.forEach((o: any) => {
          const part = structuralState.find((p) => p.id === o.name);
          o.visible = mode === "Structure" || o.name === component || o.name === hover?.id || !!part && part.current_hp < part.max_hp;
          const clipping = s.lod?.children[0]?.material?.clippingPlanes ?? [];
          o.material.clippingPlanes = clipping;
          if (s.structureSurface) { s.structureSurface.material.clippingPlanes = clipping; s.structureSurface.material.needsUpdate = true; }
          o.material.needsUpdate = true;
          o.material.color.setHex(
            structureHealthColor(part ? {current_hp:part.current_hp,max_hp:part.max_hp} : undefined) ?? (o.name === component
                ? 0xff6a2d
                : o.name === hover?.id
                  ? 0xb5865b
                  : part && part.current_hp < part.max_hp
                    ? 0x9c8048
                    : 0x262d30),
          );
        });
        if (s.eyes) s.eyes.visible = googlyEyes;
        if (
          !(
            mode !== "Components" && hoverId.current?.startsWith("structure:")
          ) &&
          !validHover(hoverId.current, s.components.children)
        ) {
          hoverId.current = null;
          setHover(null);
          s.renderer.domElement.style.cursor = "";
        }
        clear(s.axes);
        if (debug) {
          for (const c of geometry?.components ?? []) {
            if (!isCoreComponent(c) || hidden.includes(c.type)) continue;
            const a = new T.AxesHelper(Math.max(...c.halfSize) * 2);
            a.position.fromArray(c.anchor ?? c.center);
            if (c.quaternion) a.quaternion.fromArray(c.quaternion);
            s.axes.add(a);
            const box = new T.LineSegments(
              new T.EdgesGeometry(
                new T.BoxGeometry(
                  ...(c.halfSize.map((x) => x * 2) as [number, number, number]),
                ),
              ),
              new T.LineBasicMaterial({
                color:
                  c.id === component ? 0xffffff : (palette[c.type] ?? 0x999999),
                depthTest: false,
              }),
            );
            box.applyMatrix4(componentMatrix(c));
            s.axes.add(box);
          }
        }
        s.draw();
      };
      apply();
      const timeout = setTimeout(apply, 500);
      return () => clearTimeout(timeout);
    }, [
      geometry,
      loadedRevision,
      component,
      disabled,
      opacity,
      cut,
      debug,
      hidden,
      hover?.id,
      mode,
      googlyEyes,
      structuralState,
      distortionCharge,
      distortionShutdown,
    ]);
    useEffect(() => {
      const s = state.current;
      if (!s) return;
      clear(s.overlay);
      if (aimRay && !solution) {
        const entry = new T.Vector3(...aimRay.entry),
          out = new T.Vector3(...aimRay.direction).negate();
        const g = new T.BufferGeometry().setFromPoints([
          entry.clone().addScaledVector(out, s.radius * 0.3),
          entry,
        ]);
        const line = new T.Line(
          g,
          new T.LineBasicMaterial({ color: 0xff8400, depthTest: false }),
        );
        line.renderOrder = 10000;
        s.overlay.add(line);
      }
      if (solution) {
        if (showArea && hasArea)
          s.overlay.add(
            createAreaOverlay(
              areaOrigin(solution, areaEmp, engagementDistance),
              innerArea,
              areaOuter,
            ),
          );
        const p = new T.Vector3(...solution.entry),
          out = new T.Vector3(...solution.direction),
          end = new T.Vector3(...solution.end);
        const available =
          solution.depth === null ? 0 : Math.min(solution.path, solution.depth);
        const stop = p.clone().addScaledVector(out, -available);
        const line = (ps: T.Vector3[], color: number, width = 3) => {
          const geometry = new LineGeometry();
          geometry.setPositions(ps.flatMap((point) => point.toArray()));
          const material = new LineMaterial({
            color,
            linewidth: width,
            worldUnits: false,
            depthTest: false,
            depthWrite: false,
            transparent: true,
          });
          material.resolution.set(
            s.renderer.domElement.clientWidth,
            s.renderer.domElement.clientHeight,
          );
          const rendered = new Line2(geometry, material);
          rendered.computeLineDistances();
          rendered.renderOrder = 10000;
          s.overlay.add(rendered);
        };
        line([p.clone().addScaledVector(out, s.radius * 0.2), p], 0xdde5e7, 2);
        line([p, stop], solution.reach ? 0x74d895 : 0xff6a2d, 4);
        if (solution.reach !== true) line([stop, end], 0xff3549);
        if (solution.depth && solution.depth > 0) {
          const depth = Math.min(solution.depth, solution.path);
          const cone = new T.Mesh(
            new T.CylinderGeometry(
              solution.far,
              solution.near,
              depth,
              16,
              1,
              true,
            ),
            new T.MeshBasicMaterial({
              color: solution.reach ? 0x74d895 : 0xff3549,
              transparent: true,
              opacity: 0.2,
              side: T.DoubleSide,
              depthTest: false,
            }),
          );
          cone.quaternion.setFromUnitVectors(
            new T.Vector3(0, 1, 0),
            out.clone().negate(),
          );
          cone.position.copy(p).addScaledVector(out, -depth / 2);
          s.overlay.add(cone);
        }
        const marker = new T.Mesh(
          new T.SphereGeometry(s.radius * 0.002, 10, 8),
          new T.MeshBasicMaterial({
            color: 0xffffff,
            depthTest: false,
            depthWrite: false,
          }),
        );
        marker.position.copy(p);
        marker.renderOrder = 10001;
        s.overlay.add(marker);
        const impact = marker.clone();
        impact.material = new T.MeshBasicMaterial({
          color: solution.reach ? 0x74d895 : 0xff6a2d,
          depthTest: false,
          depthWrite: false,
        });
        impact.position.copy(end);
        impact.renderOrder = 10001;
        s.overlay.add(impact);
        if (solution.hull_exit) {
          const exit = marker.clone();
          exit.material = new T.MeshBasicMaterial({
            color: 0xff3549,
            depthTest: false,
            depthWrite: false,
          });
          exit.position.fromArray(solution.hull_exit);
          exit.renderOrder = 10001;
          s.overlay.add(exit);
        }
        if (debug && solution.target_class === "INTERNAL_COMPONENT") {
          const normal = new T.Vector3(...solution.normal).normalize();
          const arrow = new T.ArrowHelper(
            normal,
            p,
            s.radius * 0.035,
            0x55cee6,
          );
          arrow.traverse((o: any) => {
            if (o.material) {
              o.material.depthTest = false;
              o.material.depthWrite = false;
            }
            o.renderOrder = 10002;
          });
          s.overlay.add(arrow);
        }
      }
      s.draw();
    }, [
      solution,
      debug,
      showArea,
      hasArea,
      innerArea,
      areaOuter,
      areaEmp,
      engagementDistance,
      aimRay,
    ]);
    useEffect(() => {
      const s = state.current;
      if (!s) return;
      s.overlay.visible = !replay;
      if (replay && active) {
        s.flight = createFlightOverlay(replay, s.radius, impactFlight(replay, s.radius).start);
        if (s.flight) { s.flightScene = new T.Scene(); s.flightScene.add(s.flight.group); }
      }
      s.draw();
      return () => { s.flight?.dispose(); s.flight = null; s.flightScene = null; s.overlay.visible = true; s.draw(); };
    }, [replay, active]);
    const selected = geometry?.components.find((c) => c.id === component);
    const frame = () => {
      if (selected)
        aim(
          new T.Vector3(1, 0.7, -1),
          new T.Vector3(...selected.center),
          Math.max(
            0.06,
            (new T.Vector3(...selected.halfSize).length() * 5) /
              (state.current?.radius ?? 40),
          ),
        );
    };
    const exportReport = async () => {
      try {
        const s = state.current;
        if (!s) return;
        s.draw();
        const png = await new Promise<Blob | null>((resolve) =>
          s.renderer.domElement.toBlob(resolve, "image/png"),
        );
        if (!png) return;
        const report = {
          ...geometry,
          model: undefined,
          lods: undefined,
          collision: undefined,
          selected,
          solution,
          performance: stats,
          camera: s.camera.position.toArray(),
        };
        if (isTauri()) {
          const path = await invoke<string>("export_debug", {
            report,
            png: Array.from(new Uint8Array(await png.arrayBuffer())),
          });
          setExported("Saved " + path);
        } else {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(png);
          a.download = "vector-debug.png";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }
      } catch (e) {
        setExported(String(e));
      }
    };
    const hoveredVolume = [
      ...(geometry?.components ?? []),
      ...structureVolumes,
    ].find((c) => c.id === hover?.id);
    const info = hoverFields(hoveredVolume?.installed, hoveredVolume);
    const hp =
      hoveredVolume?.type === "StructuralPart"
        ? (structuralState.find((p) => p.id === hover?.id)?.current_hp ??
          info.hp)
        : hover?.id === component && componentHp != null
          ? componentHp
          : info.hp;
    const maxHp =
      hover?.id === component && componentMaxHp != null
        ? componentMaxHp
        : info.hp;
    return (
      <div className="viewer-shell">
        {mode !== "Components" && !structureVolumes.length && (
          <div className="debug-info">
            STRUCTURAL PART GEOMETRY UNAVAILABLE · Reimport this ship for named
            structural regions.
          </div>
        )}
        <div className="viewer-tools">
          <details name="viewer-controls" open={menu === "VIEW"}>
            <summary onClick={e => { e.preventDefault(); setMenu(v => v === "VIEW" ? "" : "VIEW"); }}>VIEW</summary>
            <div>
              {Object.keys(VIEW_DIRECTIONS).map((n) => (
                <button
                  key={n}
                  onClick={(e) => {
                    aim(new T.Vector3(...VIEW_DIRECTIONS[n]));
                    setMenu("");
                  }}
                >
                  {n}
                </button>
              ))}
              <button onClick={frame}>Frame selected component</button>
            </div>
          </details>
          <details name="viewer-controls" open={menu === "DISPLAY"}>
            <summary onClick={e => { e.preventDefault(); setMenu(v => v === "DISPLAY" ? "" : "DISPLAY"); }}>DISPLAY</summary>
            <div>
              <div className="viewer-background-controls">
                <label>Background<input aria-label="Viewer background color" type="color" value={background} onChange={e => setBackground(e.target.value)} /></label>
                <label><input aria-label="Viewer grid" type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} /> Grid</label>
                <label>Grid color<input aria-label="Viewer grid color" type="color" value={gridColor} onChange={e => setGridColor(e.target.value)} /></label>
                <button onClick={() => { setBackground("#06080b"); setShowGrid(false); setGridColor("#35424a"); }}>Reset background</button>
              </div>
              <label>
                Regions
                <select
                  aria-label="Display regions"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  <option>Components</option>
                  <option>Structure</option>
                  <option>Both</option>
                </select>
              </label>
              <label>
                Hull opacity
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".05"
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                />
              </label>
              <label>
                Cut away
                <select value={cut} onChange={(e) => setCut(e.target.value)}>
                  {[
                    "None",
                    "Port",
                    "Starboard",
                    "Top",
                    "Bottom",
                    "Front",
                    "Rear",
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={debug}
                  onChange={(e) => setDebug(e.target.checked)}
                />{" "}
                Penetration geometry debug
              </label>
              <button onClick={exportReport}>Export screenshot + report</button>
            </div>
          </details>
          <details name="viewer-controls" open={menu === "COMPONENTS"}>
            <summary onClick={e => { e.preventDefault(); setMenu(v => v === "COMPONENTS" ? "" : "COMPONENTS"); }}>COMPONENTS</summary>
            <div>
              {[
                ...new Set(
                  geometry?.components
                    .filter(isCoreComponent)
                    .map((c) => c.type),
                ),
              ]
                .sort()
                .map((t) => (
                  <label key={t}>
                    <input
                      type="checkbox"
                      checked={!hidden.includes(t)}
                      onChange={() =>
                        setHidden((h) =>
                          h.includes(t) ? h.filter((x) => x !== t) : [...h, t],
                        )
                      }
                    />
                    <span
                      style={{
                        color: "#" + (palette[t] ?? 0x899a9d).toString(16),
                      }}
                    >
                      ●
                    </span>{" "}
                    {t === "Door" ? "Exterior Doors" : t}
                  </label>
                ))}
            </div>
          </details>
          <button
            className="area-toggle"
            aria-label="Show weapon area radius"
            aria-pressed={showArea}
            disabled={!hasArea || !solution}
            title={
              !hasArea
                ? "Selected path weapon has no sourced area radius"
                : !solution
                  ? "Calculate a solution to locate the area"
                  : "Show or hide the path weapon’s area radius"
            }
            onClick={() => setShowArea((value) => !value)}
          >
            AREA RADIUS · {showArea ? "ON" : "OFF"}
          </button>
        </div>
        {replay && active && <ImpactReplay key={replay.id} replay={replay} radius={state.current?.radius ?? 40} onClose={() => onCloseReplay?.()}
          drawFlight={(depth, color, areaProgress) => { const s = state.current; s?.flight?.update(depth, color, areaProgress); s?.draw(); }}
          anchorFor={depth => {
            const s = state.current;
            const world = s?.flight?.point(depth);
            if (!s || !world) return [50, 42];
            const projected = world.project(s.camera);
            if (!Number.isFinite(projected.x) || projected.z > 1 || projected.z < -1) return [50, 42];
            return [(projected.x + 1) * 50, (1 - projected.y) * 50];
          }}
          subscribeToView={update => {
            const s = state.current; s?.controls.addEventListener("change", update);
            const observer = new ResizeObserver(update); if (mount.current) observer.observe(mount.current);
            return () => { s?.controls.removeEventListener("change", update); observer.disconnect(); };
          }} />}
        <div className="viewer" ref={mount}>
          {showArea && hasArea && solution && (
            <div className="area-radius-legend" role="status">
              <b>
                AREA RADIUS · {areaEmp ? "EMP origin" : "Projectile impact"}
              </b>
              <br />
              Solid: {innerArea.toLocaleString()} m · full damage / falloff
              begins
              <br />
              {areaOuter > innerArea
                ? `Dashed: ${areaOuter.toLocaleString()} m · outer boundary`
                : "No separate falloff band"}
            </div>
          )}
          {hover && hoveredVolume && (
            <div
              className="component-hover"
              style={{ left: hover.x, top: hover.y }}
              role="tooltip"
            >
              <strong>{info.name}</strong>
              {hoveredVolume.type === "StructuralPart" && (
                <small>
                  {structuralParts.find((p) => p.id === hover.id)?.class} ·
                  DERIVED REGION
                </small>
              )}
              {info.manufacturer && <small>{info.manufacturer}</small>}
              <p>
                {hoveredVolume.type === "StructuralPart"
                  ? "Structural Part"
                  : info.type}
              </p>
              <small>
                {[
                  info.size != null ? `Size ${info.size}` : null,
                  hoveredVolume.type === "StructuralPart"
                    ? null
                    : info.className,
                  info.grade ? `Grade ${info.grade}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <dl>
                {hover.id === component &&
                  (distortionCharge > 0 || distortionShutdown) && (
                    <>
                      <dt>Distortion</dt>
                      <dd className="distortion-text">
                        {distortionShutdown ? "SHUTDOWN" : "DISTORTED"} ·{" "}
                        {distortionCharge.toLocaleString()}
                      </dd>
                    </>
                  )}
                <dt>HP</dt>
                <dd
                  className={
                    hp === 0
                      ? "fail"
                      : maxHp && hp / maxHp < 0.25
                        ? "fail"
                        : maxHp && hp / maxHp <= 0.5
                          ? "orange"
                          : ""
                  }
                >
                  {hp == null
                    ? "Unknown"
                    : `${hp.toLocaleString(undefined, { maximumFractionDigits: 1 })}${hoveredVolume.type === "StructuralPart" || (hover.id === component && componentHp != null) ? ` / ${maxHp ?? "Unknown"}` : ""}`}
                </dd>
                {info.shieldHp != null && (
                  <>
                    <dt>Shield HP</dt>
                    <dd>{info.shieldHp.toLocaleString()}</dd>
                  </>
                )}
                {info.regen != null && (
                  <>
                    <dt>Regen</dt>
                    <dd>{info.regen.toLocaleString()} HP/s</dd>
                  </>
                )}
                {info.power != null && (
                  <>
                    <dt>Power segments</dt>
                    <dd>{info.power}</dd>
                  </>
                )}
                {info.cooling != null && (
                  <>
                    <dt>Coolant segments</dt>
                    <dd>{info.cooling}</dd>
                  </>
                )}
                {info.alpha != null && (
                  <>
                    <dt>Alpha</dt>
                    <dd>{info.alpha}</dd>
                  </>
                )}
              </dl>
              {hoveredVolume.confidence === "dimension_derived" && (
                <small>DIMENSION-DERIVED</small>
              )}
            </div>
          )}
          {(!geometry || error) && (
            <div className="unavailable">
              {error || "No local geometry. Import this ship in DATA."}
            </div>
          )}
          <div className="viewer-foot">
            DRAG TO ORBIT · SCROLL TO ZOOM · {stats}
          </div>
        </div>
        {debug && selected && (
          <div className="debug-info">
            <b>{selected.id}</b>
            <br />
            {selected.hierarchy_path?.join(" → ")}
            <br />
            {selected.transform_source ?? selected.source}
            <br />
            Volume: {selected.volume_source ?? "Approximate"} ·{" "}
            {selected.geometry_source}
            {solution && (
              <>
                <br />
                Class: {solution.target_class}
                <br />
                Ray origin: [
                {solution.origin.map((n) => n.toFixed(3)).join(", ")}]
                <br />
                Hull entry: [
                {solution.entry.map((n) => n.toFixed(3)).join(", ")}]
                <br />
                Hull normal: [
                {solution.normal.map((n) => n.toFixed(3)).join(", ")}]
                <br />
                Impact angle: {solution.angle.toFixed(2)}°
                <br />
                Component impact: [
                {solution.end.map((n) => n.toFixed(3)).join(", ")}]
                <br />
                Internal distance: {solution.path.toFixed(3)} m
                <br />
                Available penetration: {solution.depth?.toFixed(3) ??
                  "Unknown"}{" "}
                m
                <br />
                Result:{" "}
                {solution.geometric_result === "COMPONENT_INTERSECTED" &&
                solution.reach === false
                  ? "PENETRATION_INSUFFICIENT"
                  : solution.geometric_result}
              </>
            )}
          </div>
        )}
        {exported && <div className="debug-info">{exported}</div>}
      </div>
    );
  },
);
