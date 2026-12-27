// The test bench. Every permission is a steel cable between the account and
// the agent. The agent pulls with an actuator whose rod can only travel as far
// as the yellow stop: that is the limit. Units: 1 is about 100 pixels.
import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  LatheGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShadowMaterial,
  Shape,
  VSMShadowMap,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { PIECES, Rope, ropeGeometry, ropeMaterials } from "./rope";

const TRAVEL = 0.92; // of the rod, from nothing used to the stop
const ELEVATION = 0.74;
const STEP = 1 / 240;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (v, to, dt, speed) => v + (to - v) * (1 - Math.exp(-dt * speed));

/** A turned part: pairs of (position along the axis, radius), with small chamfers. */
function turned(profile, segments = 40) {
  const points = [];
  const c = 0.012;
  profile.forEach(([x, r], i) => {
    const before = profile[i - 1];
    const after = profile[i + 1];
    if (!before || !after) {
      points.push(new Vector2(r, x));
      return;
    }
    for (const n of [before, after]) {
      const d = Math.hypot(n[0] - x, n[1] - r) || 1;
      const k = Math.min(c, d / 2.2) / d;
      points.push(new Vector2(r + (n[1] - r) * k, x + (n[0] - x) * k));
    }
  });
  const g = new LatheGeometry(points, segments);
  g.rotateZ(-Math.PI / 2);
  return g;
}

export function createBench(canvas, { onFrame = () => {}, calm = false, slack = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = VSMShadowMap;
  const scene = new Scene();
  const camera = new PerspectiveCamera(8, 1, 5, 200);

  // A studio to be reflected in the steel: a pale room, bright panels, dark edges between them.
  const studio = new Scene();
  const wall = (color, w, h, x, y, z, power = 1) => {
    const m = new Mesh(
      new BoxGeometry(w, h, 0.1),
      new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    studio.add(m);
  };
  studio.add(new Mesh(new BoxGeometry(40, 40, 40), new MeshBasicMaterial({ color: 0x7f8a86, side: BackSide })));
  wall(0xffffff, 16, 5, 0, 14, 4, 7);
  wall(0xffffff, 12, 3, -6, 10, -12, 3.4);
  wall(0xf6fff8, 4, 12, 15, 5, 3, 2.2);
  wall(0x101614, 40, 5, 0, 5.5, 14, 1);
  wall(0x0d1311, 40, 7, 0, 3, -17, 1);
  wall(0x1a2320, 40, 40, 0, -16, 0, 1);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.02).texture;
  scene.environmentIntensity = 0.95;
  pmrem.dispose();

  const sun = new DirectionalLight(0xffffff, 2.1);
  sun.position.set(-3.5, 9, -3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.blurSamples = 14;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target, new HemisphereLight(0xffffff, 0xb8c6bb, 0.5));

  const steel = new MeshStandardMaterial({ color: 0xd4d8da, metalness: 1, roughness: 0.2 });
  const milled = new MeshStandardMaterial({ color: 0xc3cac6, metalness: 0.92, roughness: 0.46 });
  const dark = new MeshStandardMaterial({ color: 0x242c2b, metalness: 0.85, roughness: 0.42 });
  const paint = new MeshPhysicalMaterial({
    color: 0x173a2f,
    metalness: 0.1,
    roughness: 0.42,
    clearcoat: 0.7,
    clearcoatRoughness: 0.22,
  });
  const stopPaint = new MeshPhysicalMaterial({
    color: 0xf0d414,
    metalness: 0,
    roughness: 0.42,
    clearcoat: 0.5,
    clearcoatRoughness: 0.3,
  });
  const openPaint = new MeshPhysicalMaterial({
    color: 0xc22d1c,
    metalness: 0,
    roughness: 0.42,
    clearcoat: 0.5,
    clearcoatRoughness: 0.3,
  });
  const scaleOnRod = (() => {
    // a mark for every tenth of the limit
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 4;
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, 640, 4);
    x.fillStyle = "#1c2422";
    for (let i = 0; i <= 10; i++) x.fillRect(Math.round(i * 63.4), 0, i % 5 ? 3 : 6, 4);
    const t = new CanvasTexture(c);
    t.wrapS = RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = SRGBColorSpace;
    return t;
  })();
  const rodSteel = new MeshStandardMaterial({ color: 0xe2e6e7, metalness: 1, roughness: 0.16, map: scaleOnRod });

  const parts = {
    stud: turned([
      [0, 0],
      [0, 0.055],
      [0.3, 0.055],
      [0.3, 0],
    ]),
    cell: turned([
      [0, 0],
      [0, 0.1],
      [0.06, 0.16],
      [0.5, 0.16],
      [0.56, 0.1],
      [0.56, 0],
    ]),
    band: turned([
      [0, 0.155],
      [0, 0.17],
      [0.07, 0.17],
      [0.07, 0.155],
    ]),
    ferrule: turned([
      [0, 0],
      [0, 0.105],
      [0.3, 0.105],
      [0.42, 0.085],
      [0.42, 0],
    ]),
    flange: turned(
      [
        [0, 0],
        [0, 0.17],
        [0.075, 0.17],
        [0.075, 0],
      ],
      48,
    ),
    stop: turned(
      [
        [0, 0.06],
        [0, 0.215],
        [0.085, 0.215],
        [0.085, 0.06],
      ],
      48,
    ),
    barrel: turned(
      [
        [0, 0],
        [0, 0.2],
        [1.26, 0.2],
        [1.26, 0],
      ],
      48,
    ),
    collar: turned(
      [
        [0, 0],
        [0, 0.225],
        [0.09, 0.225],
        [0.09, 0],
      ],
      48,
    ),
    bolt: new CylinderGeometry(0.052, 0.052, 0.05, 24),
    socket: new CylinderGeometry(0.027, 0.027, 0.056, 6),
    rod: (() => {
      const g = new CylinderGeometry(0.052, 0.052, TRAVEL + 0.1, 28, 1, true);
      g.rotateZ(-Math.PI / 2);
      const uv = g.attributes.uv;
      const p = g.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setX(i, ((p.getX(i) + (TRAVEL + 0.1) / 2 - 0.05) / TRAVEL) * 0.995);
      return g;
    })(),
    rope: ropeGeometry(),
  };
  const floor = new Mesh(new PlaneGeometry(60, 40), new ShadowMaterial({ color: 0x14251f, opacity: 0.34 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const drafting = new LineBasicMaterial({ color: 0x5d7a6d, transparent: true, opacity: 0.55 });
  const drafted = new Group();
  scene.add(drafted);
  const rails = new Group();
  scene.add(rails);

  let sized = "";
  let held = slack && !calm; // until the page opens, the cables lie on the bench
  let size = { w: 1, h: 1, unit: 100, left: 0, right: 0, top: 0, bottom: 0 };
  let span = 7;
  let gap = 0.8;
  let thick = 0.075;
  let high = 0.46; // of the cables over the bench
  let rows = [];
  let looked = { turn: 0, tilt: 0 };
  let look = { turn: 0, tilt: 0 };
  let frame = 0;
  let last = 0;
  let quiet = 0;
  let dead = false;
  let left = 0;

  const cast = (geometry, material, group) => {
    const m = new Mesh(geometry, material);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const makeRow = () => {
    const g = new Group();
    const rope = new Rope();
    const m = ropeMaterials(thick);
    const mesh = new Mesh(parts.rope, m.steel);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = m.depth;
    mesh.frustumCulled = false;
    g.add(mesh);
    const r = {
      group: g,
      rope,
      mesh,
      ...m,
      used: 0,
      target: 0,
      kick: 0,
      revoked: false,
      open: false,
      loose: held ? 1 : 0,
      wait: 0,
    };
    r.stud = cast(parts.stud, steel, g);
    r.cell = cast(parts.cell, dark, g);
    r.band = cast(parts.band, stopPaint, g);
    r.ferruleL = cast(parts.ferrule, steel, g);
    r.ferruleR = cast(parts.ferrule, steel, g);
    r.ferruleR.scale.x = -1;
    r.rod = cast(parts.rod, rodSteel, g);
    r.flange = cast(parts.flange, steel, g);
    r.stop = cast(parts.stop, stopPaint, g);
    r.barrel = cast(parts.barrel, paint, g);
    r.collar = cast(parts.collar, dark, g);
    scene.add(g);
    return r;
  };
  const drop = (r) => {
    scene.remove(r.group);
    r.steel.dispose();
    r.depth.dispose();
  };

  /** Puts everything where it belongs for this number of cables and this size. */
  const lay = () => {
    const n = Math.max(1, rows.length);
    const half = span / 2;
    const depth = (n - 1) * gap;
    rails.clear();
    drafted.clear();
    const shape = new Shape();
    const a = 0.17;
    const h = high + 0.28;
    const c = 0.05;
    shape.moveTo(-a + c, 0);
    shape.lineTo(a - c, 0);
    shape.lineTo(a, c);
    shape.lineTo(a, h - c);
    shape.lineTo(a - c, h);
    shape.lineTo(-a + c, h);
    shape.lineTo(-a, h - c);
    shape.lineTo(-a, c);
    shape.closePath();
    const rail = new ExtrudeGeometry(shape, {
      depth: depth + 0.8,
      bevelEnabled: true,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      bevelSegments: 2,
    });
    rail.translate(0, 0, -depth / 2 - 0.4);
    for (const s of [-1, 1]) {
      const m = cast(rail, milled, rails);
      m.position.x = s * (half + 0.17);
      for (let i = 0; i <= n; i++) {
        const z = -depth / 2 + (i - 0.5) * gap;
        const zz = clamp(z, -depth / 2 - 0.29, depth / 2 + 0.29);
        const b = cast(parts.bolt, steel, rails);
        b.position.set(s * (half + 0.17), h + 0.035, zz);
        const k = cast(parts.socket, dark, rails);
        k.position.copy(b.position);
        k.castShadow = false;
      }
    }
    const lines = [];
    const line = (x0, z0, x1, z1) => lines.push(x0, 0.004, z0, x1, 0.004, z1);
    rows.forEach((r, i) => {
      const z = -depth / 2 + i * gap;
      r.group.position.z = z;
      const x = half;
      r.stud.position.set(-x - 0.02, high, 0);
      r.cell.position.set(-x + 0.22, high, 0);
      r.band.position.set(-x + 0.465, high, 0);
      r.ferruleL.position.set(-x + 0.74, high, 0);
      r.barrel.position.set(x - 1.26, high, 0);
      r.collar.position.set(x - 0.1, high, 0);
      r.stop.position.set(x - 1.345, high, 0);
      r.uniforms.radius.value = thick;
      r.stopAt = x - 1.345;
      r.x0 = -x + 1.1;
      r.rope.fresh = r.rope.fresh || Math.abs(r.rope.x[0] - r.x0) > 0.3 || Math.abs(r.rope.y[0] - high) > 0.01;
      if (r.rope.fresh && r.rope.cut) {
        r.rope.lay(r.x0, r.stopAt - 0.6, 0.1);
        r.rope.fresh = false;
      }
      // Centre lines, long and short dashes, and a scale under the rod.
      for (let q = -x - 0.55; q < x + 0.55; q += 0.42) {
        line(q, z, Math.min(q + 0.27, x + 0.55), z);
        line(q + 0.325, z, q + 0.365, z);
      }
      if (size.left >= 0)
        for (let k = 0; k <= 10; k++) {
          const q = r.stopAt - TRAVEL + (k / 10) * TRAVEL;
          line(q, z + 0.27, q, z + (k % 5 ? 0.32 : 0.36));
        }
      if (size.left >= 0) line(r.stopAt - TRAVEL, z + 0.27, r.stopAt, z + 0.27); // on a phone the next label is there
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(lines), 3));
    drafted.add(new LineSegments(g, drafting));
    const s = sun.shadow.camera;
    const reach = Math.max(half + 1.8, depth / 2 + 2.4);
    s.left = -reach;
    s.right = reach;
    s.top = depth / 2 + 3;
    s.bottom = -depth / 2 - 3;
    s.near = 1;
    s.far = 24;
    s.updateProjectionMatrix();
  };

  const aim = () => {
    const visible = size.h / size.unit;
    const distance = visible / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const e = ELEVATION + look.tilt;
    const target = new Vector3(0, high * 0.6, 0);
    camera.position.set(
      Math.sin(look.turn) * Math.cos(e) * distance,
      target.y + Math.sin(e) * distance,
      Math.cos(look.turn) * Math.cos(e) * distance,
    );
    camera.lookAt(target);
    camera.aspect = size.w / size.h;
    camera.setViewOffset(
      size.w,
      size.h,
      -((size.left - size.right) / 2),
      -((size.top - size.bottom) / 2),
      size.w,
      size.h,
    );
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  const project = (x, y, z) => {
    const v = new Vector3(x, y, z).project(camera);
    return [((v.x + 1) / 2) * size.w, ((1 - v.y) / 2) * size.h];
  };

  const advance = (dt) => {
    look.turn = ease(look.turn, looked.turn, dt, 7);
    look.tilt = ease(look.tilt, looked.tilt, dt, 7);
    let moving = Math.abs(look.turn - looked.turn) + Math.abs(look.tilt - looked.tilt) > 0.0006;
    for (const r of rows) {
      const goal = r.revoked ? 0 : r.target;
      r.used = ease(r.used, goal, dt, r.fast ? 16 : 6.5);
      if (Math.abs(goal - r.used) > 0.0008) moving = true;
      else r.used = goal;
      if (!held && r.loose) {
        if (r.wait > 0) r.wait -= dt;
        else r.loose = r.loose < 0.002 ? 0 : ease(r.loose, 0, dt, 5.2);
        moving = true;
      }
      if (r.kick > 0) {
        r.kick = Math.max(0, r.kick - dt * 3.2);
        moving = true;
      }
      const jerk = r.kick > 0 ? Math.sin(r.kick * Math.PI) * 0.16 * r.force * (1 - r.used * 0.8) : 0;
      r.at = Math.min(1, r.used + jerk);
    }
    left = Math.min(left + dt, 0.05);
    while (left >= STEP) {
      left -= STEP;
      for (const r of rows) {
        const flange = r.stopAt - TRAVEL + r.at * TRAVEL - 0.075;
        r.flangeAt = flange;
        const loose = (1 - r.at) ** 1.4;
        r.rope.step(
          STEP,
          r.x0,
          flange - 0.41,
          high,
          r.revoked ? 0.02 : 0.03 * loose + 0.075 * r.loose + 0.0002,
          r.at,
          thick * 1.05,
        );
      }
    }
    for (const r of rows) if (r.rope.speed > 0.035) moving = true;
    return moving;
  };
  const place = () => {
    for (const r of rows) {
      r.flange.position.set(r.flangeAt, high, 0);
      r.ferruleR.position.set(r.flangeAt, high, 0);
      r.rod.position.set(r.flangeAt + 0.075 + (TRAVEL + 0.1) / 2, high, 0);
      const { pts, gapAt } = r.uniforms;
      for (let k = 0; k <= PIECES; k++) pts.value[k].set(r.rope.x[k], r.rope.y[k]);
      gapAt.value = r.rope.cut ? Math.round(r.rope.cut * PIECES) : -1;
    }
  };
  const draw = () => {
    place();
    aim();
    renderer.render(scene, camera);
    const half = span / 2;
    onFrame(
      rows.map((r) => ({
        left: project(-half - 0.4, high, r.group.position.z),
        right: project(half + 0.4, high, r.group.position.z),
        cable: project(0, high, r.group.position.z),
        start: project(r.x0, high, r.group.position.z),
        stop: project(r.stopAt, high, r.group.position.z),
      })),
    );
  };
  // It only draws while something moves.
  const loop = (t) => {
    frame = 0;
    if (dead) return;
    const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000 || 0.016));
    last = t;
    const moving = advance(dt);
    draw();
    quiet = moving ? 0 : quiet + 1;
    if (quiet < 6) frame = requestAnimationFrame(loop);
  };
  const wake = () => {
    quiet = 0;
    if (!frame && !dead) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  };
  const settle = () => {
    for (let i = 0; i < 90; i++) advance(0.05);
    draw();
  };

  return {
    renderer,
    wake,
    settle,
    rows: () => rows,
    /** `margins` are the pixels kept free for labels. */
    resize({ w, h, dpr, unit, rowGap, thickness, height, margins }) {
      const same = JSON.stringify([w, h, dpr, unit, rowGap, margins, rows.length]);
      if (same === sized) return;
      sized = same;
      size = { w, h, unit, ...margins };
      span = Math.max(3.4, (w - margins.left - margins.right) / unit - 0.9);
      gap = rowGap / unit / Math.sin(ELEVATION);
      thick = thickness;
      high = height;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      lay();
      if (calm) settle();
      else {
        advance(0.004);
        draw();
        wake();
      } // a new size wipes the canvas, so it is drawn at once and not in the next frame
    },
    /** Each cable: { used: 0..1, revoked, open }. */
    set(list, fast = false) {
      const count = rows.length;
      while (rows.length > list.length) drop(rows.pop());
      while (rows.length < list.length) rows.push(makeRow());
      list.forEach((p, i) => {
        const r = rows[i];
        r.target = clamp(p.used, 0, 1);
        r.fast = fast;
        r.stop.material = p.open ? openPaint : stopPaint;
        r.band.material = p.open ? openPaint : stopPaint;
        if (p.revoked && !r.revoked) {
          if (r.rope.fresh) {
            r.rope.lay(r.x0 ?? -2, (r.stopAt ?? 2) - 1.4, high);
          }
          r.rope.sever(0.46);
        } else if (!p.revoked && r.revoked) {
          r.rope = new Rope();
        }
        r.revoked = p.revoked;
      });
      if (rows.length !== count) lay();
      if (calm) settle();
      else wake();
    },
    /** The agent pulls and is held: a jerk that comes back. No index: every cable feels it a little. */
    jerk(i) {
      rows.forEach((r, k) => {
        if (i === null ? !r.revoked : k === i) {
          r.kick = 1;
          r.force = i === null ? 0.35 : 1;
          if (!r.revoked) r.rope.pluck(0.7, i === null ? 0.004 : 0.012);
        }
      });
      if (!calm) wake();
    },
    pluck(i, at, by = 0.02) {
      const r = rows[i];
      if (r && !r.revoked && !calm) {
        r.rope.pluck(at, by);
        wake();
      }
    },
    turn(turn, tilt) {
      looked = { turn: clamp(turn, -0.28, 0.28), tilt: clamp(tilt, -0.25, 0.3) };
      if (calm) {
        look = { ...looked };
        settle();
      } else wake();
    },
    /** The page is open: the cables are pulled off the bench, one after the other. */
    tighten() {
      if (!held) return;
      held = false;
      rows.forEach((r, i) => {
        r.wait = 0.5 + i * 0.11;
      });
      wake();
    },
    where: () => looked,
    close() {
      dead = true;
      cancelAnimationFrame(frame);
      renderer.dispose();
    },
  };
}
