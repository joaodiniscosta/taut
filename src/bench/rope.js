// A steel rope: the physics of a slack or tight cable, and a wire rope that
// is bent to follow it on the graphics card.
import {
  BufferAttribute,
  BufferGeometry,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  Vector2,
} from "three";

export const PIECES = 24;
const G = -9;

export class Rope {
  constructor() {
    this.x = new Float32Array(PIECES + 1);
    this.y = new Float32Array(PIECES + 1);
    this.px = new Float32Array(PIECES + 1);
    this.py = new Float32Array(PIECES + 1);
    this.cut = 0;
    this.fresh = true;
    this.speed = 0;
  }

  lay(x0, x1, y) {
    for (let k = 0; k <= PIECES; k++) {
      const f = k / PIECES;
      this.x[k] = this.px[k] = x0 + (x1 - x0) * f;
      this.y[k] = this.py[k] = y;
    }
    this.fresh = false;
  }

  /** Ends at (x0, y) and (x1, y), a little longer than the gap between them. Tension, 0 to 1, pulls it straight. */
  step(dt, x0, x1, y, slack, tension, floor) {
    if (this.fresh) this.lay(x0, x1, y);
    const { x, y: h, px, py } = this;
    const piece = (x1 - x0 + slack) / PIECES;
    const gap = this.cut ? Math.round(this.cut * PIECES) : -1;
    const drag = this.cut ? 0.985 : 0.9975 - slack * 0.05;
    for (let k = 0; k <= PIECES; k++) {
      const vx = (x[k] - px[k]) * drag;
      const vy = (h[k] - py[k]) * drag;
      px[k] = x[k];
      py[k] = h[k];
      x[k] += vx;
      h[k] += vy + G * dt * dt * (this.cut ? 1 : 1 - 0.9 * tension);
      if (!this.cut) h[k] += (y - h[k]) * 0.022 * tension * tension;
    }
    for (let n = 0; n < 24; n++) {
      x[0] = x0;
      h[0] = y;
      x[PIECES] = x1;
      h[PIECES] = y;
      for (let k = 0; k < PIECES; k++) {
        if (k === gap) continue;
        const dx = x[k + 1] - x[k];
        const dy = h[k + 1] - h[k];
        const l = Math.hypot(dx, dy) || 1e-6;
        const f = ((l - piece) / l) * 0.5;
        x[k] += dx * f;
        h[k] += dy * f;
        x[k + 1] -= dx * f;
        h[k + 1] -= dy * f;
      }
    }
    x[0] = x0;
    h[0] = y;
    x[PIECES] = x1;
    h[PIECES] = y;
    let speed = 0;
    for (let k = 0; k <= PIECES; k++) {
      if (h[k] < floor) {
        h[k] = floor;
        px[k] += (x[k] - px[k]) * 0.4;
      }
      speed = Math.max(speed, Math.abs(h[k] - py[k]), Math.abs(x[k] - px[k]));
    }
    this.speed = speed / dt;
  }
  pluck(at, by) {
    for (let k = 1; k < PIECES; k++) {
      const d = (k / PIECES - at) * 5;
      this.py[k] += by * Math.exp(-d * d);
    }
  }
  sever(at) {
    this.cut = at;
    for (let k = 1; k < PIECES; k++) {
      const d = k / PIECES - at;
      this.px[k] -= Math.sign(d) * 0.035 * Math.exp(-Math.abs(d) * 5);
      this.py[k] -= 0.03 * Math.random();
    }
  }
}

// Six strands around a core, laid straight; the vertex shader twists and bends them.
export function ropeGeometry(along = 300, around = 7) {
  const strands = 7;
  const count = strands * (along + 1) * around;
  const data = new Float32Array(count * 3);
  const index = [];
  let v = 0;
  for (let s = 0; s < strands; s++)
    for (let i = 0; i <= along; i++)
      for (let j = 0; j < around; j++) {
        data[v * 3] = i / along;
        data[v * 3 + 1] = s;
        data[v * 3 + 2] = (j / around) * Math.PI * 2;
        if (i < along) {
          const n = s * (along + 1) * around;
          const a = n + i * around + j;
          const b = n + i * around + ((j + 1) % around);
          index.push(a, a + around, b, b, a + around, b + around);
        }
        v += 1;
      }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(data, 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(count * 3), 3));
  g.setIndex(index);
  return g;
}

const HEAD = `
uniform vec2 pts[${PIECES + 1}]; uniform float radius; uniform float gapAt; varying float vAlong; varying float vStrand;
vec2 at(int i,int lo,int hi){ return pts[clamp(i,lo,hi)]; }
void bend(float u,out vec2 p,out vec2 t){
  float f=clamp(u,0.,1.)*float(${PIECES}); int i=min(int(floor(f)),${PIECES - 1}); int lo=0,hi=${PIECES};
  if(gapAt>=0.){ int g=int(gapAt+.5); if(i<g||(i==g&&f-float(i)<.5)){ hi=g; i=min(i,g-1); } else { lo=g+1; i=max(i,g+1); } }
  float w=clamp(f-float(i),0.,1.); vec2 a=at(i-1,lo,hi),b=at(i,lo,hi),c=at(i+1,lo,hi),d=at(i+2,lo,hi);
  p=.5*((2.*b)+(-a+c)*w+(2.*a-5.*b+4.*c-d)*w*w+(-a+3.*b-3.*c+d)*w*w*w);
  t=normalize(.5*((-a+c)+2.*(2.*a-5.*b+4.*c-d)*w+3.*(-a+3.*b-3.*c+d)*w*w)+vec2(1e-5,0.));
}
void lay(vec3 raw,out vec3 pos,out vec3 nor){
  vec2 p,t; bend(raw.x,p,t); vec3 n=vec3(-t.y,t.x,0.),b=vec3(0.,0.,1.); vAlong=raw.x; vStrand=raw.y;
  float reach=distance(pts[0],pts[${PIECES}]); float phi=raw.y*1.0471976+raw.x*reach*6.2831853/(radius*15.);
  vec3 e1=cos(phi)*n+sin(phi)*b,e2=-sin(phi)*n+cos(phi)*b; float out1=raw.y>5.5?0.:radius*.655; float r=raw.y>5.5?radius*.34:radius*.352;
  nor=cos(raw.z)*e1+sin(raw.z)*e2; pos=vec3(p,0.)+e1*out1+nor*r;
}`;
// Where a cable was cut, each strand ends at its own length.
const DISCARD = `if(gapAt>=0.){ float g=(gapAt+.5)/float(${PIECES}); float ends=.5/float(${PIECES})-.012*fract(sin(vStrand*12.9)*43758.5); if(abs(vAlong-g)<ends) discard; }`;

const twist = (material, uniforms) => {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${HEAD}`)
      .replace("#include <beginnormal_vertex>", "vec3 laidP,laidN; lay(position,laidP,laidN); vec3 objectNormal=laidN;")
      .replace(
        "#include <begin_vertex>",
        material.isMeshDepthMaterial
          ? "vec3 laidP,laidN; lay(position,laidP,laidN); vec3 transformed=laidP;"
          : "vec3 transformed=laidP;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float gapAt; varying float vAlong; varying float vStrand;",
      )
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${DISCARD}`);
  };
  material.customProgramCacheKey = () => `rope-${material.type}`;
  return material;
};
export function ropeMaterials(radius) {
  const uniforms = {
    pts: { value: Array.from({ length: PIECES + 1 }, () => new Vector2()) },
    radius: { value: radius },
    gapAt: { value: -1 },
  };
  return {
    uniforms,
    steel: twist(new MeshStandardMaterial({ color: 0xc9ced0, metalness: 1, roughness: 0.34 }), uniforms),
    depth: twist(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), uniforms),
  };
}
