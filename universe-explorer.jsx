
import { useRef, useState, useEffect, useMemo, useCallback, Suspense } from "react";
import { Canvas, useFrame, useThree, extend } from "@react-three/fiber";
import { OrbitControls, Stars, Trail, Sparkles } from "@react-three/drei";
import { EffectComposer, Bloom, Vignette, ChromaticAberration } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import * as THREE from "three";

// ─── NOISE UTILITY ──────────────────────────────────────────────────────────
function hash(n) { return Math.sin(n) * 43758.5453123; }
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const n000 = hash(ix + iy * 157 + iz * 113);
  const n100 = hash(ix + 1 + iy * 157 + iz * 113);
  const n010 = hash(ix + (iy + 1) * 157 + iz * 113);
  const n110 = hash(ix + 1 + (iy + 1) * 157 + iz * 113);
  const n001 = hash(ix + iy * 157 + (iz + 1) * 113);
  const n101 = hash(ix + 1 + iy * 157 + (iz + 1) * 113);
  const n011 = hash(ix + (iy + 1) * 157 + (iz + 1) * 113);
  const n111 = hash(ix + 1 + (iy + 1) * 157 + (iz + 1) * 113);
  return (
    n000 * (1 - ux) * (1 - uy) * (1 - uz) + n100 * ux * (1 - uy) * (1 - uz) +
    n010 * (1 - ux) * uy * (1 - uz) + n110 * ux * uy * (1 - uz) +
    n001 * (1 - ux) * (1 - uy) * uz + n101 * ux * (1 - uy) * uz +
    n011 * (1 - ux) * uy * uz + n111 * ux * uy * uz
  );
}
function fbm(x, y, z, oct = 4) {
  let v = 0, a = 0.5, freq = 1;
  for (let i = 0; i < oct; i++) { v += a * noise3(x * freq, y * freq, z * freq); a *= 0.5; freq *= 2; }
  return v;
}

// ─── PLANET DATA ──────────────────────────────────────────────────────────────
const PLANETS = [
  { name: "Mercury", radius: 0.18, orbit: 5.5,  speed: 0.047, color: "#b5b5b5", emissive: "#555", type: "Terrestrial", mass: "3.3×10²³ kg", distance: "77M km",   tilt: 0.03,  rings: false },
  { name: "Venus",   radius: 0.45, orbit: 7.5,  speed: 0.035, color: "#e8cda0", emissive: "#a07040", type: "Terrestrial", mass: "4.9×10²⁴ kg", distance: "261M km",  tilt: 0.05,  rings: false },
  { name: "Earth",   radius: 0.47, orbit: 10,   speed: 0.029, color: "#3a7bd5", emissive: "#103060", type: "Terrestrial", mass: "5.97×10²⁴ kg", distance: "150M km",  tilt: 0.41,  rings: false, cloud: true },
  { name: "Mars",    radius: 0.27, orbit: 13,   speed: 0.024, color: "#c1440e", emissive: "#600800", type: "Terrestrial", mass: "6.4×10²³ kg", distance: "225M km",  tilt: 0.44,  rings: false },
  { name: "Jupiter", radius: 1.1,  orbit: 18,   speed: 0.013, color: "#c88b3a", emissive: "#5c3a10", type: "Gas Giant",  mass: "1.9×10²⁷ kg", distance: "629M km",  tilt: 0.05,  rings: false, bands: true },
  { name: "Saturn",  radius: 0.9,  orbit: 24,   speed: 0.009, color: "#e4d191", emissive: "#706030", type: "Gas Giant",  mass: "5.7×10²⁶ kg", distance: "1.2B km",  tilt: 0.47,  rings: true  },
  { name: "Uranus",  radius: 0.6,  orbit: 30,   speed: 0.006, color: "#7de8e8", emissive: "#204060", type: "Ice Giant",  mass: "8.7×10²⁵ kg", distance: "2.7B km",  tilt: 1.71,  rings: false },
  { name: "Neptune", radius: 0.55, orbit: 36,   speed: 0.005, color: "#3f54ba", emissive: "#101840", type: "Ice Giant",  mass: "1.0×10²⁶ kg", distance: "4.3B km",  tilt: 0.49,  rings: false },
];

const WARP_TARGETS = {
  "Sol":        { position: [0, 0, 12],      target: [0, 0, 0],     label: "The Sun",       mass: "1.99×10³⁰ kg", distance: "0 km",    type: "G-Type Star" },
  "Earth":      { position: [0, 3, 13],      target: [10, 0, 0],    label: "Earth",         mass: "5.97×10²⁴ kg", distance: "150M km", type: "Terrestrial" },
  "Saturn":     { position: [0, 6, 30],      target: [24, 0, 0],    label: "Saturn",        mass: "5.7×10²⁶ kg",  distance: "1.2B km", type: "Gas Giant"  },
  "Black Hole": { position: [-75, 10, -65],  target: [-90, 0, -80], label: "Singularity-1", mass: "∞ (10⁶ M☉)",   distance: "4.2 kly", type: "Black Hole"  },
  "Supernova":  { position: [60, 8, 55],     target: [70, 0, 65],   label: "Nova Cygni",    mass: "~30 M☉",       distance: "7.1 kly", type: "Supernova"  },
  "Andromeda":  { position: [0, 30, 160],    target: [0, 0, 200],   label: "Andromeda",     mass: "~10¹² M☉",     distance: "2.5 Mly", type: "Spiral Galaxy" },
};

// ─── CUSTOM SHADERS ───────────────────────────────────────────────────────────
const sunVert = `
varying vec2 vUv; varying vec3 vNormal; uniform float uTime;
void main() { vUv = uv; vNormal = normalize(normalMatrix * normal);
  vec3 pos = position + normal * (sin(uTime * 0.8 + position.x * 3.0) * 0.04 + cos(uTime * 0.5 + position.z * 2.0) * 0.03);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0); }`;
const sunFrag = `
varying vec2 vUv; varying vec3 vNormal; uniform float uTime;
float noise(vec3 p){ return sin(p.x*3.1+uTime)*sin(p.y*2.7+uTime*0.7)*sin(p.z*2.3+uTime*0.5); }
void main() {
  vec3 p = vec3(vUv * 3.0, uTime * 0.15);
  float n = noise(p)*0.5 + noise(p*2.0)*0.25 + noise(p*4.0)*0.125;
  vec3 col = mix(vec3(1.0,0.5,0.0), vec3(1.0,1.0,0.3), n + 0.5);
  col = mix(col, vec3(1.0,0.2,0.0), max(0.0, -n));
  gl_FragColor = vec4(col * 1.5, 1.0); }`;

const blackHoleFrag = `
varying vec2 vUv; uniform float uTime;
void main() {
  vec2 uv = vUv - 0.5; float r = length(uv);
  float angle = atan(uv.y, uv.x) + uTime * 0.4;
  float disk = smoothstep(0.45, 0.48, r) * smoothstep(0.5, 0.47, r);
  float swirl = sin(angle * 8.0 + r * 20.0 - uTime * 2.0) * 0.5 + 0.5;
  vec3 hot = mix(vec3(1.0,0.5,0.0), vec3(1.0,1.0,0.5), swirl);
  vec3 cool = mix(vec3(0.5,0.0,1.0), vec3(0.0,0.2,1.0), swirl);
  vec3 col = mix(hot, cool, smoothstep(0.46, 0.5, r));
  float alpha = disk * (0.8 + swirl * 0.2);
  gl_FragColor = vec4(col * 2.0, alpha); }`;

const galaxyVert = `
attribute float aSize; attribute vec3 aColor; varying vec3 vColor; varying float vAlpha;
uniform float uTime;
void main() {
  vColor = aColor;
  float wave = sin(uTime * 0.3 + position.x * 0.1) * 0.5 + 0.5;
  vAlpha = 0.4 + wave * 0.6;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (300.0 / -mv.z);
  gl_Position = projectionMatrix * mv; }`;
const galaxyFrag = `
varying vec3 vColor; varying float vAlpha;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  if(d > 0.5) discard;
  float alpha = (1.0 - d * 2.0) * vAlpha;
  gl_FragColor = vec4(vColor * 1.5, alpha); }`;

// ─── STARFIELD ────────────────────────────────────────────────────────────────
function Starfield() {
  const ref = useRef();
  const count = 12000;
  const { positions, sizes, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    const col = new Float32Array(count * 3);
    const starColors = [[1,1,1],[0.8,0.9,1],[1,0.95,0.8],[1,0.7,0.5],[0.7,0.8,1]];
    for (let i = 0; i < count; i++) {
      const r = 150 + Math.random() * 350;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i*3]   = r * Math.sin(phi) * Math.cos(theta);
      pos[i*3+1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i*3+2] = r * Math.cos(phi);
      sz[i] = Math.random() * 1.5 + 0.5;
      const c = starColors[Math.floor(Math.random() * starColors.length)];
      col[i*3] = c[0]; col[i*3+1] = c[1]; col[i*3+2] = c[2];
    }
    return { positions: pos, sizes: sz, colors: col };
  }, []);

  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aSize; attribute vec3 aColor; varying vec3 vColor; varying float vAlpha;
      uniform float uTime;
      void main() {
        vColor = aColor;
        float twinkle = sin(uTime * 2.0 + position.x * 0.5) * 0.5 + 0.5;
        vAlpha = 0.5 + twinkle * 0.5;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (200.0 / -mv.z);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - 0.5; float d = length(uv);
        if(d > 0.5) discard;
        float a = (1.0 - d * 2.0) * vAlpha;
        gl_FragColor = vec4(vColor, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), []);

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    g.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    return g;
  }, [positions, sizes, colors]);

  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.getElapsedTime(); });
  return <points ref={ref} geometry={geo} material={mat} />;
}

// ─── SUN ─────────────────────────────────────────────────────────────────────
function Sun({ onClick }) {
  const ref = useRef();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: sunVert, fragmentShader: sunFrag,
  }), []);
  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.getElapsedTime(); if(ref.current) ref.current.rotation.y += 0.002; });
  return (
    <group>
      <mesh ref={ref} onClick={onClick} material={mat}>
        <sphereGeometry args={[2.2, 64, 64]} />
      </mesh>
      <Sparkles count={80} scale={6} size={3} speed={0.5} color="#ffaa00" />
      <pointLight intensity={4} distance={200} color="#fffaea" />
    </group>
  );
}

// ─── PLANET ───────────────────────────────────────────────────────────────────
function Planet({ data, onClick }) {
  const ref = useRef();
  const groupRef = useRef();
  const ringRef = useRef();

  const mat = useMemo(() => {
    if (data.bands) {
      return new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `
          varying vec2 vUv; uniform float uTime;
          void main(){
            float band = sin(vUv.y * 18.0 + uTime * 0.1) * 0.5 + 0.5;
            vec3 c1 = vec3(0.8,0.6,0.3); vec3 c2 = vec3(0.5,0.3,0.1);
            vec3 col = mix(c1, c2, band);
            float storm = smoothstep(0.0,0.02, abs(vUv.y - 0.45) - 0.03);
            col = mix(vec3(0.7,0.3,0.15), col, storm);
            gl_FragColor = vec4(col, 1.0); }`,
      });
    }
    if (data.name === "Earth") {
      return new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: `varying vec2 vUv; varying vec3 vNormal; void main(){ vUv=uv; vNormal=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `
          varying vec2 vUv; varying vec3 vNormal; uniform float uTime;
          float n(vec2 p){ return sin(p.x*12.1)*sin(p.y*8.7)*0.5+0.5; }
          void main(){
            vec2 uv = vUv + vec2(uTime*0.02, 0.0);
            float land = n(uv*3.0)*n(uv*6.0+1.3);
            vec3 ocean = vec3(0.1,0.3,0.8); vec3 lnd = vec3(0.15,0.5,0.15);
            vec3 col = mix(ocean, lnd, step(0.35, land));
            float polar = smoothstep(0.8, 0.95, abs(vUv.y-0.5)*2.0);
            col = mix(col, vec3(1.0), polar);
            float rim = 1.0 - max(0.0, dot(vNormal, vec3(0,0,1)));
            col += vec3(0.1,0.2,0.5) * pow(rim, 3.0);
            gl_FragColor = vec4(col, 1.0); }`,
      });
    }
    return new THREE.MeshStandardMaterial({ color: data.color, emissive: data.emissive, roughness: 0.8, metalness: 0.1 });
  }, [data]);

  const orbitPoints = useMemo(() => {
    const pts = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * data.orbit, 0, Math.sin(a) * data.orbit));
    }
    return pts;
  }, [data.orbit]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (mat.uniforms) mat.uniforms.uTime.value = t;
    if (ref.current) ref.current.rotation.y += 0.01;
    if (groupRef.current) {
      const angle = t * data.speed;
      groupRef.current.position.x = Math.cos(angle) * data.orbit;
      groupRef.current.position.z = Math.sin(angle) * data.orbit;
    }
    if (ringRef.current) ringRef.current.rotation.z += 0.001;
  });

  return (
    <>
      <line>
        <bufferGeometry setFromPoints={orbitPoints} />
        <lineBasicMaterial color="#334455" transparent opacity={0.3} />
      </line>
      <group ref={groupRef}>
        <mesh ref={ref} material={mat} rotation={[0, 0, data.tilt]} onClick={onClick}>
          <sphereGeometry args={[data.radius, 32, 32]} />
        </mesh>
        {data.rings && (
          <mesh rotation={[Math.PI / 2.4, 0, 0.3]}>
            <ringGeometry args={[data.radius * 1.3, data.radius * 2.2, 64]} />
            <meshStandardMaterial color="#d4c580" transparent opacity={0.6} side={THREE.DoubleSide} />
          </mesh>
        )}
        {data.cloud && (
          <mesh>
            <sphereGeometry args={[data.radius * 1.02, 32, 32]} />
            <meshStandardMaterial color="white" transparent opacity={0.15} />
          </mesh>
        )}
        <pointLight intensity={0.05} distance={5} color={data.color} />
      </group>
    </>
  );
}

// ─── ASTEROID BELT ─────────────────────────────────────────────────────────
function AsteroidBelt() {
  const ref = useRef();
  const count = 2000;
  const { geo, mat } = useMemo(() => {
    const g = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.05, 0), new THREE.MeshStandardMaterial({ color: "#888", roughness: 1 }), count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = 14.5 + Math.random() * 2;
      dummy.position.set(Math.cos(angle) * r, (Math.random() - 0.5) * 0.4, Math.sin(angle) * r);
      dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      const s = 0.4 + Math.random() * 1.2;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      g.setMatrixAt(i, dummy.matrix);
    }
    return { geo: g, mat: null };
  }, []);

  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.y = clock.getElapsedTime() * 0.003;
  });

  return <primitive ref={ref} object={geo} />;
}

// ─── BLACK HOLE ───────────────────────────────────────────────────────────────
function BlackHole({ onClick }) {
  const diskRef = useRef();
  const haloRef = useRef();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: blackHoleFrag,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }), []);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    mat.uniforms.uTime.value = t;
    if (diskRef.current) diskRef.current.rotation.z = t * 0.2;
    if (haloRef.current) { haloRef.current.rotation.z = -t * 0.08; haloRef.current.rotation.x = t * 0.03; }
  });

  return (
    <group position={[-90, 0, -80]} onClick={onClick}>
      <mesh>
        <sphereGeometry args={[3.5, 32, 32]} />
        <meshBasicMaterial color="black" />
      </mesh>
      <mesh ref={diskRef} rotation={[Math.PI / 8, 0, 0]} material={mat}>
        <torusGeometry args={[7, 2.5, 2, 128]} />
      </mesh>
      <mesh ref={haloRef} rotation={[Math.PI / 4, 0, 0]} material={mat}>
        <torusGeometry args={[9, 1, 2, 64]} />
      </mesh>
      <pointLight intensity={3} distance={40} color="#6633ff" />
      <pointLight intensity={2} distance={30} color="#ff6600" />
      <Sparkles count={60} scale={20} size={2} speed={0.3} color="#8844ff" />
    </group>
  );
}

// ─── SUPERNOVA ────────────────────────────────────────────────────────────────
function Supernova({ onClick }) {
  const ref = useRef();
  const count = 3000;
  const { geo, mat } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const palette = [[1,0.3,0],[1,0.7,0.1],[0.2,0.5,1],[1,1,0.6],[0.8,0.1,0.3]];
    for (let i = 0; i < count; i++) {
      const r = Math.random() * 8 + 1;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i*3]   = r * Math.sin(phi) * Math.cos(theta);
      positions[i*3+1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i*3+2] = r * Math.cos(phi);
      const c = palette[Math.floor(Math.random() * palette.length)];
      const bright = 0.6 + Math.random() * 0.4;
      colors[i*3] = c[0]*bright; colors[i*3+1] = c[1]*bright; colors[i*3+2] = c[2]*bright;
      sizes[i] = 0.5 + Math.random() * 1.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: galaxyVert, fragmentShader: galaxyFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    return { geo: g, mat: m };
  }, []);

  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.getElapsedTime();
    if (ref.current) ref.current.rotation.y += 0.001;
  });
  return (
    <group position={[70, 0, 65]} onClick={onClick}>
      <points ref={ref} geometry={geo} material={mat} />
      <pointLight intensity={4} distance={50} color="#ff5500" />
      <pointLight intensity={2} distance={30} color="#4488ff" />
    </group>
  );
}

// ─── SPIRAL GALAXY ────────────────────────────────────────────────────────────
function Galaxy() {
  const ref = useRef();
  const count = 8000;
  const { geo, mat } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const arms = 3;
    for (let i = 0; i < count; i++) {
      const isCore = i < count * 0.15;
      let x, y, z, r;
      if (isCore) {
        r = Math.random() * 6;
        const t2 = Math.random() * Math.PI * 2;
        const p = Math.acos(2 * Math.random() - 1);
        x = r * Math.sin(p) * Math.cos(t2);
        y = r * Math.sin(p) * Math.sin(t2) * 0.2;
        z = r * Math.cos(p);
        colors[i*3] = 1; colors[i*3+1] = 0.9; colors[i*3+2] = 0.7;
        sizes[i] = 1.5 + Math.random();
      } else {
        const arm = Math.floor(Math.random() * arms);
        const t = Math.random() * Math.PI * 4;
        r = Math.exp(0.3 * t) * 0.8 + Math.random() * 3;
        const baseAngle = (arm / arms) * Math.PI * 2;
        const angle = t * 0.4 + baseAngle;
        x = Math.cos(angle) * r + (Math.random() - 0.5) * 4;
        y = (Math.random() - 0.5) * 1.5;
        z = Math.sin(angle) * r + (Math.random() - 0.5) * 4;
        const blend = Math.random();
        if (blend < 0.3) { colors[i*3] = 0.6; colors[i*3+1] = 0.7; colors[i*3+2] = 1; }
        else if (blend < 0.6) { colors[i*3] = 1; colors[i*3+1] = 0.8; colors[i*3+2] = 0.5; }
        else { colors[i*3] = 0.9; colors[i*3+1] = 0.9; colors[i*3+2] = 1; }
        sizes[i] = 0.4 + Math.random() * 0.8;
      }
      positions[i*3] = x; positions[i*3+1] = y; positions[i*3+2] = z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: galaxyVert, fragmentShader: galaxyFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    return { geo: g, mat: m };
  }, []);

  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.getElapsedTime();
    if (ref.current) ref.current.rotation.y += 0.0003;
  });
  return (
    <group position={[0, 0, 200]} rotation={[0.3, 0, 0]}>
      <points ref={ref} geometry={geo} material={mat} />
      <pointLight intensity={5} distance={100} color="#aabbff" />
    </group>
  );
}

// ─── CAMERA CONTROLLER ───────────────────────────────────────────────────────
function CameraController({ target, lookAt }) {
  const { camera } = useThree();
  const currentPos = useRef(new THREE.Vector3(0, 8, 20));
  const currentLook = useRef(new THREE.Vector3(0, 0, 0));

  useFrame(() => {
    if (!target) return;
    currentPos.current.lerp(new THREE.Vector3(...target), 0.025);
    currentLook.current.lerp(new THREE.Vector3(...lookAt), 0.025);
    camera.position.copy(currentPos.current);
    camera.lookAt(currentLook.current);
  });
  return null;
}

// ─── MAIN SCENE ───────────────────────────────────────────────────────────────
function Scene({ onObjectClick, warpTarget }) {
  return (
    <>
      <ambientLight intensity={0.05} />
      <CameraController
        target={warpTarget?.position}
        lookAt={warpTarget?.target}
      />
      <OrbitControls
        enableDamping dampingFactor={0.04}
        minDistance={3} maxDistance={300}
        enablePan={true}
      />
      <Starfield />
      <Sun onClick={() => onObjectClick("Sol")} />
      {PLANETS.map(p => (
        <Planet key={p.name} data={p} onClick={() => onObjectClick(p.name)} />
      ))}
      <AsteroidBelt />
      <BlackHole onClick={() => onObjectClick("Black Hole")} />
      <Supernova onClick={() => onObjectClick("Supernova")} />
      <Galaxy />
      <EffectComposer>
        <Bloom luminanceThreshold={0.15} luminanceSmoothing={0.9} intensity={1.8} mipmapBlur />
        <Vignette eskil={false} offset={0.3} darkness={0.7} />
        <ChromaticAberration
          blendFunction={BlendFunction.NORMAL}
          offset={[0.001, 0.001]}
        />
      </EffectComposer>
    </>
  );
}

// ─── HUD ─────────────────────────────────────────────────────────────────────
function HUD({ selected, onWarp, onClose }) {
  const [open, setOpen] = useState(true);
  const data = selected ? (WARP_TARGETS[selected] || PLANETS.find(p => p.name === selected)) : null;

  const telemetry = data ? {
    label: data.label || data.name,
    mass: data.mass,
    distance: data.distance,
    type: data.type,
  } : null;

  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", fontFamily: "'Orbitron', 'Courier New', monospace" }}>
      {/* HEADER */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0,
        background: "linear-gradient(180deg, rgba(0,8,20,0.95) 0%, transparent 100%)",
        padding: "16px 24px", display: "flex", alignItems: "center", gap: 16,
        borderBottom: "1px solid rgba(0,180,255,0.15)",
      }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#00ffaa", boxShadow: "0 0 12px #00ffaa" }} />
        <span style={{ color: "#00ffaa", fontSize: 11, letterSpacing: 4, textTransform: "uppercase" }}>
          Universe Explorer v2.0
        </span>
        <div style={{ flex: 1 }} />
        <span style={{ color: "rgba(0,180,255,0.5)", fontSize: 9, letterSpacing: 2 }}>
          STARDATE {new Date().toISOString().slice(0,10).replace(/-/g,".")}
        </span>
      </div>

      {/* SIDEBAR */}
      <div style={{
        position: "absolute", top: 56, left: 0, width: open ? 200 : 44,
        background: "rgba(0,8,24,0.85)",
        backdropFilter: "blur(20px)",
        border: "1px solid rgba(0,180,255,0.2)",
        borderLeft: "none",
        borderRadius: "0 12px 12px 0",
        overflow: "hidden",
        transition: "width 0.3s ease",
        pointerEvents: "auto",
      }}>
        <button onClick={() => setOpen(!open)} style={{
          width: "100%", height: 44, background: "rgba(0,180,255,0.08)",
          border: "none", borderBottom: "1px solid rgba(0,180,255,0.15)",
          color: "#00b4ff", cursor: "pointer", fontSize: 16,
          display: "flex", alignItems: "center", padding: "0 12px", gap: 8,
        }}>
          <span>{open ? "◀" : "▶"}</span>
          {open && <span style={{ fontSize: 9, letterSpacing: 3, color: "#00ffaa" }}>WARP DRIVE</span>}
        </button>
        {Object.entries(WARP_TARGETS).map(([key, val]) => (
          <button key={key} onClick={() => { onWarp(key); }}
            style={{
              width: "100%", height: 40, background: selected === key ? "rgba(0,180,255,0.15)" : "transparent",
              border: "none", borderBottom: "1px solid rgba(0,180,255,0.08)",
              color: selected === key ? "#00ffaa" : "#88bbdd",
              cursor: "pointer", display: "flex", alignItems: "center",
              padding: "0 12px", gap: 10, textAlign: "left",
              transition: "all 0.2s",
              fontSize: 10, letterSpacing: 1,
            }}
            onMouseEnter={e => e.currentTarget.style.background = "rgba(0,180,255,0.1)"}
            onMouseLeave={e => e.currentTarget.style.background = selected === key ? "rgba(0,180,255,0.15)" : "transparent"}
          >
            <span style={{ fontSize: 14, minWidth: 20 }}>
              {key === "Sol" ? "☀" : key === "Black Hole" ? "⬤" : key === "Andromeda" ? "🌀" : key === "Supernova" ? "✦" : "⊕"}
            </span>
            {open && <span>{key}</span>}
          </button>
        ))}
      </div>

      {/* TELEMETRY CARD */}
      {telemetry && (
        <div style={{
          position: "absolute", bottom: 24, right: 24,
          width: 260,
          background: "rgba(0,8,24,0.9)",
          backdropFilter: "blur(24px)",
          border: "1px solid rgba(0,255,170,0.3)",
          borderRadius: 12,
          padding: 20,
          pointerEvents: "auto",
          boxShadow: "0 0 40px rgba(0,255,170,0.1), inset 0 1px 0 rgba(255,255,255,0.05)",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
            <div>
              <div style={{ color: "rgba(0,180,255,0.6)", fontSize: 8, letterSpacing: 3, marginBottom: 4 }}>OBJECT TELEMETRY</div>
              <div style={{ color: "#00ffaa", fontSize: 16, fontWeight: 700, letterSpacing: 1 }}>{telemetry.label}</div>
            </div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.3)", cursor: "pointer", fontSize: 16, alignSelf: "start" }}>✕</button>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            {[
              ["TYPE", telemetry.type],
              ["MASS", telemetry.mass],
              ["DISTANCE", telemetry.distance],
            ].map(([label, value]) => (
              <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", background: "rgba(0,180,255,0.06)", borderRadius: 6, border: "1px solid rgba(0,180,255,0.1)" }}>
                <span style={{ color: "rgba(0,180,255,0.7)", fontSize: 8, letterSpacing: 3 }}>{label}</span>
                <span style={{ color: "#eef4ff", fontSize: 11 }}>{value}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 14, height: 2, background: "linear-gradient(90deg, #00ffaa, transparent)", borderRadius: 1, opacity: 0.5 }} />
          <div style={{ marginTop: 8, color: "rgba(0,255,170,0.4)", fontSize: 8, letterSpacing: 2 }}>
            SYS.STATUS: NOMINAL ● LOCK: ACQUIRED
          </div>
        </div>
      )}

      {/* CROSSHAIR */}
      <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", pointerEvents: "none", opacity: 0.3 }}>
        <svg width="40" height="40" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="8" fill="none" stroke="#00ffaa" strokeWidth="0.5" />
          <line x1="20" y1="0" x2="20" y2="12" stroke="#00ffaa" strokeWidth="0.5" />
          <line x1="20" y1="28" x2="20" y2="40" stroke="#00ffaa" strokeWidth="0.5" />
          <line x1="0" y1="20" x2="12" y2="20" stroke="#00ffaa" strokeWidth="0.5" />
          <line x1="28" y1="20" x2="40" y2="20" stroke="#00ffaa" strokeWidth="0.5" />
        </svg>
      </div>

      {/* CONTROLS HINT */}
      <div style={{ position: "absolute", bottom: 24, left: "50%", transform: "translateX(-50%)", color: "rgba(0,180,255,0.35)", fontSize: 8, letterSpacing: 3, pointerEvents: "none" }}>
        DRAG TO ORBIT · SCROLL TO ZOOM · CLICK OBJECTS TO INSPECT
      </div>
    </div>
  );
}

// ─── APP ─────────────────────────────────────────────────────────────────────
export default function App() {
  const [selected, setSelected] = useState(null);
  const [warpTarget, setWarpTarget] = useState(null);

  const handleWarp = useCallback((key) => {
    setSelected(key);
    setWarpTarget(WARP_TARGETS[key] || null);
  }, []);

  const handleObjectClick = useCallback((name) => {
    const warpKey = name in WARP_TARGETS ? name : null;
    setSelected(name);
    if (warpKey) setWarpTarget(WARP_TARGETS[warpKey]);
  }, []);

  return (
    <div style={{ width: "100vw", height: "100vh", background: "#000508", position: "relative", overflow: "hidden" }}>
      <link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@400;700&display=swap" rel="stylesheet" />
      <Canvas
        camera={{ position: [0, 8, 24], fov: 60, near: 0.1, far: 2000 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.2 }}
        style={{ position: "absolute", inset: 0 }}
        shadows
      >
        <Suspense fallback={null}>
          <Scene onObjectClick={handleObjectClick} warpTarget={warpTarget} />
        </Suspense>
      </Canvas>
      <HUD selected={selected} onWarp={handleWarp} onClose={() => setSelected(null)} />
    </div>
  );
}
