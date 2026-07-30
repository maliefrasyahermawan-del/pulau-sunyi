import * as THREE from "three";
import { fbm2 } from "./noise.js";
import {
  WORLD_SIZE,
  ISLAND_RADIUS,
  SEGMENTS,
  HEIGHT_SCALE,
  WATER_LEVEL,
} from "./config.js";

/* ---------------------------------------------------------------------- */
/* Height field                                                            */
/* ---------------------------------------------------------------------- */

function islandFalloff(x, z) {
  const d = Math.sqrt(x * x + z * z) / ISLAND_RADIUS;
  return THREE.MathUtils.clamp(1 - Math.pow(d, 2.4), 0, 1);
}

/**
 * Noise alone averages around zero, which would leave most of the island
 * below the water line. The `dome` term lifts the interior so the noise
 * sculpts hills on top of solid land instead of deciding land vs sea.
 */
function terrainHeightRaw(x, z) {
  const base = fbm2(x / 62, z / 62, 5, 2.0, 0.5);
  const detail = fbm2(x / 17, z / 17, 3, 2.0, 0.5) * 0.18;
  const falloff = islandFalloff(x, z);

  const hills = (base * 0.9 + detail) * HEIGHT_SCALE * falloff;
  const dome = falloff * 8.5;
  const seabed = (1 - falloff) * -12;
  return hills + dome + seabed;
}

// Pick the flattest inland spot for the house so it never floats or tilts.
function findFlatSpot() {
  let best = null;
  let bestVariance = Infinity;
  for (let i = 0; i < 420; i++) {
    const angle = i * 2.39996; // golden-angle spiral for even coverage
    const radius = 16 + (i / 420) * 44;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const h0 = terrainHeightRaw(x, z);
    if (h0 < WATER_LEVEL + 2.5 || h0 > HEIGHT_SCALE * 0.45) continue;

    const d = 3.2;
    const variance =
      Math.abs(terrainHeightRaw(x + d, z) - h0) +
      Math.abs(terrainHeightRaw(x - d, z) - h0) +
      Math.abs(terrainHeightRaw(x, z + d) - h0) +
      Math.abs(terrainHeightRaw(x, z - d) - h0);

    if (variance < bestVariance) {
      bestVariance = variance;
      best = { x, z, h: h0 };
    }
  }
  return best || { x: 20, z: 0, h: terrainHeightRaw(20, 0) };
}

export const HOUSE_SPOT = findFlatSpot();
export const HOUSE_FLATTEN_RADIUS = 10;
export const HOUSE_CLEAR_RADIUS = 11;

function smoothstep01(t) {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Authoritative ground height — used by rendering, placement and collision. */
export function terrainHeight(x, z) {
  const raw = terrainHeightRaw(x, z);
  const dx = x - HOUSE_SPOT.x;
  const dz = z - HOUSE_SPOT.z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  const t = smoothstep01(1 - dist / HOUSE_FLATTEN_RADIUS);
  return THREE.MathUtils.lerp(raw, HOUSE_SPOT.h, t);
}

export function isNearHouse(x, z, margin = 0) {
  const dx = x - HOUSE_SPOT.x;
  const dz = z - HOUSE_SPOT.z;
  return Math.sqrt(dx * dx + dz * dz) < HOUSE_CLEAR_RADIUS + margin;
}

/** Steepness at a point, roughly 0 (flat) .. 1+ (cliff). */
export function terrainSlope(x, z) {
  const d = 1.4;
  const hx = terrainHeight(x + d, z) - terrainHeight(x - d, z);
  const hz = terrainHeight(x, z + d) - terrainHeight(x, z - d);
  return Math.sqrt(hx * hx + hz * hz) / (2 * d);
}

/* ---------------------------------------------------------------------- */
/* Colouring                                                               */
/* ---------------------------------------------------------------------- */

const C_SAND = new THREE.Color(0xcdb884);
const C_GRASS = new THREE.Color(0x6ca846);
const C_GRASS_DARK = new THREE.Color(0x497f36);
const C_ROCK = new THREE.Color(0x776f60);
const C_SNOW = new THREE.Color(0xe8eef4);

const _c = new THREE.Color();

export function terrainColor(h, x, z) {
  const patch = fbm2(x / 22, z / 22, 2, 2, 0.5);
  const slope = terrainSlope(x, z);

  if (h < WATER_LEVEL + 0.9) {
    _c.copy(C_SAND);
  } else if (h < HEIGHT_SCALE * 0.46) {
    _c.copy(C_GRASS).lerp(C_GRASS_DARK, patch * 0.5 + 0.5);
  } else if (h < HEIGHT_SCALE * 0.72) {
    _c.copy(C_ROCK);
  } else {
    _c.copy(C_SNOW);
  }

  // Steep faces show bare rock regardless of altitude.
  if (slope > 0.8 && h > WATER_LEVEL + 1) {
    _c.lerp(C_ROCK, THREE.MathUtils.clamp((slope - 0.8) * 1.2, 0, 0.8));
  }

  return _c.clone().offsetHSL(0, 0, patch * 0.05);
}

/* ---------------------------------------------------------------------- */
/* Meshes                                                                  */
/* ---------------------------------------------------------------------- */

export function createTerrainMesh() {
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const c = terrainColor(h, x, z);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = "terrain";
  return mesh;
}

/** Water plane with a gentle wave displacement driven from the vertex shader. */
export function createWaterMesh() {
  const geo = new THREE.PlaneGeometry(WORLD_SIZE * 2.4, WORLD_SIZE * 2.4, 64, 64);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshPhongMaterial({
    color: 0x2d7fb5,
    transparent: true,
    opacity: 0.82,
    shininess: 110,
    specular: 0xbfe6ff,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float w = sin(transformed.x * 0.18 + uTime * 1.1)
                 + sin(transformed.z * 0.23 - uTime * 0.9)
                 + sin((transformed.x + transformed.z) * 0.09 + uTime * 0.6);
         transformed.y += w * 0.14;`
      );
    mat.userData.shader = shader;
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.name = "water";
  return mesh;
}

/* ---------------------------------------------------------------------- */
/* Minimap base image                                                      */
/* ---------------------------------------------------------------------- */

export function createMinimapBase(res = 160) {
  const canvas = document.createElement("canvas");
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(res, res);

  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = (i / res - 0.5) * WORLD_SIZE;
      const z = (j / res - 0.5) * WORLD_SIZE;
      const h = terrainHeight(x, z);
      const idx = (j * res + i) * 4;

      let c;
      if (h < WATER_LEVEL) {
        c = new THREE.Color(0x2d6f9e).offsetHSL(0, 0, (h - WATER_LEVEL) * 0.01);
      } else {
        c = terrainColor(h, x, z);
        // Cheap directional shading so hills read on the map.
        const shade = (terrainHeight(x, z) - terrainHeight(x - 2, z - 2)) * 0.08;
        c.offsetHSL(0, 0, THREE.MathUtils.clamp(shade, -0.12, 0.12));
      }

      img.data[idx] = Math.round(c.r * 255);
      img.data[idx + 1] = Math.round(c.g * 255);
      img.data[idx + 2] = Math.round(c.b * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
