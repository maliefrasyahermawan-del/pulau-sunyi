import * as THREE from "three";
import {
  WORLD_SIZE,
  ISLAND_RADIUS,
  HEIGHT_SCALE,
  WATER_LEVEL,
  MAX_GRASS,
} from "./config.js";
import {
  terrainHeight,
  terrainSlope,
  isNearHouse,
  HOUSE_SPOT,
} from "./terrain.js";

const LAND_SPAN = ISLAND_RADIUS * 2;

/** Random point on the island, or null if the spot is unusable. */
function samplePoint(minH, maxH, maxSlope, houseMargin) {
  const x = (Math.random() - 0.5) * LAND_SPAN;
  const z = (Math.random() - 0.5) * LAND_SPAN;
  if (Math.hypot(x, z) > ISLAND_RADIUS - 3) return null;
  if (isNearHouse(x, z, houseMargin)) return null;
  const h = terrainHeight(x, z);
  if (h < minH || h > maxH) return null;
  if (terrainSlope(x, z) > maxSlope) return null;
  return { x, z, h };
}

/**
 * Local (house-space) point -> world point, using the exact rotation Three.js
 * applies to a Group with `rotation.y = rotY` (worldX = lx·cos + lz·sin,
 * worldZ = -lx·sin + lz·cos). Collision code in collision.js inverts this
 * same convention — keep both in sync if either changes.
 */
function localToWorld(origin, rotY, lx, lz) {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return {
    x: origin.x + lx * cos + lz * sin,
    z: origin.z - lx * sin + lz * cos,
  };
}

/* ---------------------------------------------------------------------- */
/* House                                                                   */
/* ---------------------------------------------------------------------- */

const HALF_W = 4.6; // interior half-width (X)
const HALF_D = 3.9; // interior half-depth (Z)
const WALL_H = 3.4;
const WALL_T = 0.22;
const DOOR_HALF_W = 0.8;
const DOOR_H = 2.5;
const Y0 = 0.16; // floor top / wall base, local Y

export function buildHouse() {
  const group = new THREE.Group();
  const spot = HOUSE_SPOT;
  group.position.set(spot.x, spot.h, spot.z);
  const rotY = Math.atan2(-spot.x, -spot.z); // door (+local Z) faces the island centre
  group.rotation.y = rotY;

  const wallMat = new THREE.MeshLambertMaterial({ color: 0xcdb595 });
  const beamMat = new THREE.MeshLambertMaterial({ color: 0x5b3d24 });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0x8c4133 });
  const doorMat = new THREE.MeshLambertMaterial({ color: 0x4a2f18 });
  const stoneMat = new THREE.MeshLambertMaterial({ color: 0x8f8d82 });
  const glassMat = new THREE.MeshBasicMaterial({ color: 0xffd88a });
  const floorMat = new THREE.MeshLambertMaterial({ color: 0x8a5f3c });
  const rugMat = new THREE.MeshLambertMaterial({ color: 0xa6443d });
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2c });
  const mattressMat = new THREE.MeshLambertMaterial({ color: 0xe7dcc3 });
  const pillowMat = new THREE.MeshLambertMaterial({ color: 0xf5f2ea });
  const blanketMat = new THREE.MeshLambertMaterial({ color: 0x8a4a4a });
  const wardrobeMat = new THREE.MeshLambertMaterial({ color: 0x4d3520 });
  const wardrobeTrimMat = new THREE.MeshLambertMaterial({ color: 0x2a1c10 });

  const add = (mesh, mat) => {
    if (mat) mesh.material = mat;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  /* ---- shell: footing, floor, walls, ceiling, roof --------------------- */

  add(new THREE.Mesh(new THREE.BoxGeometry(HALF_W * 2 + 0.4, 0.34, HALF_D * 2 + 0.4), stoneMat))
    .position.y = -0.17;

  add(new THREE.Mesh(new THREE.BoxGeometry(HALF_W * 2, Y0, HALF_D * 2), floorMat))
    .position.y = Y0 / 2;

  const rug = add(new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.3), rugMat));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-0.3, Y0 + 0.01, -0.2);
  rug.castShadow = false;

  // Wall segments double as the collision data — a gap is simply an omitted
  // segment, so the doorway needs no special-casing in the geometry itself.
  const wallDefs = [
    { name: "back", cx: 0, cz: -HALF_D, w: HALF_W * 2 + WALL_T, d: WALL_T },
    { name: "left", cx: -HALF_W, cz: 0, w: WALL_T, d: HALF_D * 2 + WALL_T },
    { name: "right", cx: HALF_W, cz: 0, w: WALL_T, d: HALF_D * 2 + WALL_T },
    { name: "frontL", cx: (-HALF_W - DOOR_HALF_W) / 2, cz: HALF_D, w: HALF_W - DOOR_HALF_W, d: WALL_T },
    { name: "frontR", cx: (DOOR_HALF_W + HALF_W) / 2, cz: HALF_D, w: HALF_W - DOOR_HALF_W, d: WALL_T },
  ];
  for (const w of wallDefs) {
    const mesh = add(new THREE.Mesh(new THREE.BoxGeometry(w.w, WALL_H, w.d), wallMat));
    mesh.position.set(w.cx, Y0 + WALL_H / 2, w.cz);
  }

  const lintel = add(new THREE.Mesh(new THREE.BoxGeometry(DOOR_HALF_W * 2, WALL_H - DOOR_H, WALL_T), wallMat));
  lintel.position.set(0, Y0 + DOOR_H + (WALL_H - DOOR_H) / 2, HALF_D);

  const ceiling = add(new THREE.Mesh(new THREE.BoxGeometry(HALF_W * 2 + 0.3, 0.14, HALF_D * 2 + 0.3), wallMat));
  ceiling.position.y = Y0 + WALL_H + 0.07;

  const roofY = Y0 + WALL_H + 0.14;
  const roofGeo = new THREE.BoxGeometry(HALF_W * 2 + 1.1, 0.28, HALF_D + 0.7);
  for (const side of [-1, 1]) {
    const slab = add(new THREE.Mesh(roofGeo, roofMat));
    slab.position.set(0, roofY + 1.55, (side * HALF_D) / 2);
    slab.rotation.x = side * -0.6;
  }
  const ridge = add(new THREE.Mesh(new THREE.BoxGeometry(HALF_W * 2 + 1.3, 0.3, 0.3), beamMat));
  ridge.position.y = roofY + 2.6;

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-HALF_D - 0.3, 0);
  gableShape.lineTo(HALF_D + 0.3, 0);
  gableShape.lineTo(0, 2.05);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.2, bevelEnabled: false });
  for (const side of [-1, 1]) {
    const gable = add(new THREE.Mesh(gableGeo, wallMat));
    gable.position.set(side * (HALF_W + 0.1), roofY, 0.1);
    gable.rotation.y = side * Math.PI * 0.5;
  }

  const chimney = add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.7), stoneMat));
  chimney.position.set(HALF_W - 1.2, roofY + 2.4, -HALF_D + 1.4);

  /* ---- door: a real hinge, swings open on request ----------------------- */

  const doorPivot = new THREE.Group();
  doorPivot.position.set(-DOOR_HALF_W, Y0, HALF_D);
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(DOOR_HALF_W * 2 - 0.06, DOOR_H, 0.08), doorMat);
  doorPanel.position.set(DOOR_HALF_W - 0.03, DOOR_H / 2, 0);
  doorPanel.castShadow = true;
  doorPanel.receiveShadow = true;
  doorPivot.add(doorPanel);
  const handle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), beamMat);
  handle.position.set(DOOR_HALF_W * 2 - 0.16, DOOR_H * 0.45, 0.07);
  doorPivot.add(handle);
  group.add(doorPivot);

  const doorState = { openAmount: 0, targetOpen: 0 };
  const doorWorld = localToWorld(spot, rotY, 0, HALF_D);

  /* ---- windows ------------------------------------------------------- */

  const winGeo = new THREE.PlaneGeometry(0.85, 0.85);
  const windows = [];
  for (const [px, pz, ry] of [
    [HALF_W + 0.001, 0.9, Math.PI / 2],
    [-HALF_W - 0.001, 0.9, -Math.PI / 2],
    [HALF_W + 0.001, -1.6, Math.PI / 2],
    [-HALF_W - 0.001, -1.6, -Math.PI / 2],
  ]) {
    const w = new THREE.Mesh(winGeo, glassMat);
    w.position.set(px, Y0 + 2.0, pz);
    w.rotation.y = ry;
    group.add(w);
    windows.push(w);
    const trim = add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, 1.05), beamMat));
    trim.position.set(px * 0.995, Y0 + 2.0, pz);
  }

  /* ---- furniture ------------------------------------------------------- */

  const bedX = -HALF_W + 1.9, bedZ = -HALF_D + 1.15;
  const frame = add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.34, 1.35), woodMat));
  frame.position.set(bedX, Y0 + 0.17, bedZ);
  const mattress = add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.22, 1.18), mattressMat));
  mattress.position.set(bedX, Y0 + 0.34 + 0.11, bedZ);
  const blanket = add(new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.26, 0.55), blanketMat));
  blanket.position.set(bedX + 0.45, Y0 + 0.34 + 0.13 + 0.02, bedZ);
  const pillow = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.42), pillowMat));
  pillow.position.set(bedX - 0.78, Y0 + 0.34 + 0.22 + 0.08, bedZ);
  pillow.rotation.y = 0.15;
  for (const side of [-1, 1]) {
    const leg = add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.12), woodMat));
    leg.position.set(bedX + side * 1.0, Y0 + 0.17, bedZ + 0.6);
  }

  const wardrobeX = HALF_W - 1.35, wardrobeZ = -HALF_D + 1.0;
  const wardrobe = add(new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.15, 0.62), wardrobeMat));
  wardrobe.position.set(wardrobeX, Y0 + 1.075, wardrobeZ);
  const seam = add(new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.0, 0.02), wardrobeTrimMat));
  seam.position.set(wardrobeX, Y0 + 1.075, wardrobeZ + 0.315);
  for (const side of [-1, 1]) {
    const wHandle = add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), wardrobeTrimMat));
    wHandle.position.set(wardrobeX + side * 0.2, Y0 + 1.0, wardrobeZ + 0.33);
  }
  const wardrobeTop = add(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.06, 0.7), wardrobeTrimMat));
  wardrobeTop.position.set(wardrobeX, Y0 + 2.18, wardrobeZ);

  const tableX = HALF_W - 1.1, tableZ = 0.9;
  const tableTop = add(new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.07, 0.72), woodMat));
  tableTop.position.set(tableX, Y0 + 0.62, tableZ);
  const legGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6);
  for (const [lx, lz] of [[-0.42, -0.28], [0.42, -0.28], [-0.42, 0.28], [0.42, 0.28]]) {
    const leg = add(new THREE.Mesh(legGeo, woodMat));
    leg.position.set(tableX + lx, Y0 + 0.3, tableZ + lz);
  }
  const stool = add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.4, 8), woodMat));
  stool.position.set(tableX, Y0 + 0.2, tableZ + 0.85);

  const crate = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), woodMat));
  crate.position.set(wardrobeX - 0.05, Y0 + 0.25, wardrobeZ + 1.1);
  crate.rotation.y = 0.3;

  const doorLight = new THREE.PointLight(0xffc078, 0, 16, 2);
  doorLight.position.set(0, Y0 + 2.6, HALF_D + 0.8);
  group.add(doorLight);

  const interiorLight = new THREE.PointLight(0xffcf8a, 2.5, 13, 2);
  interiorLight.position.set(-0.4, Y0 + WALL_H * 0.72, -0.2);
  group.add(interiorLight);

  /* ---- yard: fence + rubble --------------------------------------------- */

  const FENCE_POSTS = 30;
  const FENCE_R = 11.4;
  const postGeo = new THREE.BoxGeometry(0.18, 1.2, 0.18);
  const gapAt = (i) => Math.abs(((i / FENCE_POSTS) * Math.PI * 2) - Math.PI / 2) < 0.32;

  const postAt = (i) => {
    const a = (i / FENCE_POSTS) * Math.PI * 2;
    const px = Math.cos(a) * FENCE_R;
    const pz = Math.sin(a) * FENCE_R;
    return { px, pz, h: terrainHeight(spot.x + px, spot.z + pz) - spot.h };
  };

  for (let i = 0; i < FENCE_POSTS; i++) {
    if (gapAt(i)) continue;
    const p = postAt(i);
    const post = add(new THREE.Mesh(postGeo, beamMat));
    post.position.set(p.px, p.h + 0.6, p.pz);
    post.rotation.y = Math.random() * 0.3;

    const next = (i + 1) % FENCE_POSTS;
    if (gapAt(next)) continue;
    const q = postAt(next);
    const dx = q.px - p.px;
    const dz = q.pz - p.pz;
    const span = Math.hypot(dx, dz);
    const railGeo = new THREE.BoxGeometry(span, 0.11, 0.07);
    for (const ry of [0.35, 0.85]) {
      const rail = add(new THREE.Mesh(railGeo, beamMat));
      rail.position.set(p.px + dx / 2, (p.h + q.h) / 2 + ry, p.pz + dz / 2);
      rail.rotation.y = -Math.atan2(dz, dx);
      rail.rotation.z = Math.atan2(q.h - p.h, span);
    }
  }

  const rubbleGeo = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = HALF_D + 1.4 + Math.random() * 2.6;
    const s = 0.2 + Math.random() * 0.3;
    const rubble = add(new THREE.Mesh(rubbleGeo, stoneMat));
    rubble.position.set(Math.cos(a) * r, s * 0.4, Math.sin(a) * r);
    rubble.scale.setScalar(s);
    rubble.rotation.set(Math.random(), Math.random(), Math.random());
  }

  /* ---- collision + interaction data ------------------------------------ */

  const wallRects = wallDefs.map((w) => {
    const c = localToWorld(spot, rotY, w.cx, w.cz);
    return { cx: c.x, cz: c.z, halfW: w.w / 2, halfD: w.d / 2, rotY };
  });
  const doorRect = (() => {
    const c = localToWorld(spot, rotY, 0, HALF_D);
    return {
      cx: c.x, cz: c.z, halfW: DOOR_HALF_W, halfD: WALL_T / 2, rotY,
      active: () => doorState.openAmount < 0.5,
    };
  })();
  wallRects.push(doorRect);

  group.userData.windows = windows;
  group.userData.porchLight = doorLight;
  group.userData.interiorLight = interiorLight;
  group.userData.glassMat = glassMat;
  group.userData.wallRects = wallRects;
  group.userData.door = {
    state: doorState,
    worldPos: new THREE.Vector3(doorWorld.x, spot.h + Y0 + DOOR_H * 0.5, doorWorld.z),
    toggle() { doorState.targetOpen = doorState.targetOpen > 0.5 ? 0 : 1; },
    update(delta) {
      doorState.openAmount = THREE.MathUtils.damp(doorState.openAmount, doorState.targetOpen, 6, delta);
      doorPivot.rotation.y = -doorState.openAmount * 2.05;
    },
  };

  return group;
}

/** Lamps get brighter after dark; the interior stays gently lit around the clock. */
export function updateHouseLights(house, dayFactor) {
  const night = 1 - THREE.MathUtils.clamp(dayFactor / 0.4, 0, 1);
  house.userData.porchLight.intensity = night * 14;
  house.userData.interiorLight.intensity = THREE.MathUtils.lerp(2.5, 12, night);
  house.userData.glassMat.color.setHSL(0.11, 0.85, 0.25 + night * 0.45);
}

/* ---------------------------------------------------------------------- */
/* Trees + rocks (instanced for performance)                              */
/* ---------------------------------------------------------------------- */

/** Conifers: stacked cones. Returns instanced meshes sharing one placement. */
function buildConifers(count, collidersOut) {
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5b3d24 });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x2e6b3d });

  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.26, 2.2, 6), trunkMat, count
  );
  const tiers = [0, 1, 2].map((i) =>
    new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.55 - i * 0.42, 2.0 - i * 0.35, 7), leafMat, count
    )
  );

  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let a = 0; a < count * 14 && placed < count; a++) {
    const p = samplePoint(WATER_LEVEL + 1.4, HEIGHT_SCALE * 0.58, 0.7, 1);
    if (!p) continue;

    const s = 0.8 + Math.random() * 0.85;
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(s);

    dummy.position.set(p.x, p.h + 1.1 * s, p.z);
    dummy.updateMatrix();
    trunk.setMatrixAt(placed, dummy.matrix);

    tiers.forEach((tier, i) => {
      dummy.position.set(p.x, p.h + (2.0 + i * 1.15) * s, p.z);
      dummy.updateMatrix();
      tier.setMatrixAt(placed, dummy.matrix);
    });

    collidersOut.push({ x: p.x, z: p.z, r: 0.3 * s });
    placed++;
  }

  const all = [trunk, ...tiers];
  all.forEach((m) => {
    m.count = placed;
    m.instanceMatrix.needsUpdate = true;
    m.castShadow = true;
    m.receiveShadow = true;
  });
  return all;
}

/** Broadleaf: trunk plus a couple of offset spheres. */
function buildBroadleaf(count, collidersOut) {
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2c });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x69a84f, flatShading: true });

  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.2, 0.32, 2.6, 6), trunkMat, count
  );
  const blobs = [
    { geo: new THREE.IcosahedronGeometry(1.5, 0), off: [0, 3.3, 0] },
    { geo: new THREE.IcosahedronGeometry(1.05, 0), off: [0.9, 2.7, 0.4] },
    { geo: new THREE.IcosahedronGeometry(0.95, 0), off: [-0.8, 2.9, -0.5] },
  ].map((b) => ({ mesh: new THREE.InstancedMesh(b.geo, leafMat, count), off: b.off }));

  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let a = 0; a < count * 14 && placed < count; a++) {
    const p = samplePoint(WATER_LEVEL + 1.6, HEIGHT_SCALE * 0.4, 0.55, 1);
    if (!p) continue;

    const s = 0.75 + Math.random() * 0.7;
    const rot = Math.random() * Math.PI * 2;
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(s);

    dummy.position.set(p.x, p.h + 1.3 * s, p.z);
    dummy.updateMatrix();
    trunk.setMatrixAt(placed, dummy.matrix);

    for (const b of blobs) {
      dummy.position.set(
        p.x + b.off[0] * s,
        p.h + b.off[1] * s,
        p.z + b.off[2] * s
      );
      dummy.updateMatrix();
      b.mesh.setMatrixAt(placed, dummy.matrix);
    }
    collidersOut.push({ x: p.x, z: p.z, r: 0.36 * s });
    placed++;
  }

  const all = [trunk, ...blobs.map((b) => b.mesh)];
  all.forEach((m) => {
    m.count = placed;
    m.instanceMatrix.needsUpdate = true;
    m.castShadow = true;
    m.receiveShadow = true;
  });
  return all;
}

function buildRocks(count, collidersOut) {
  const mat = new THREE.MeshLambertMaterial({ color: 0x8d8b80, flatShading: true });
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, count);
  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let a = 0; a < count * 12 && placed < count; a++) {
    const p = samplePoint(WATER_LEVEL - 0.8, HEIGHT_SCALE, 2, 1);
    if (!p) continue;
    const s = 0.4 + Math.random() * 1.1;
    dummy.position.set(p.x, p.h + s * 0.3, p.z);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dummy.scale.set(s * (0.7 + Math.random() * 0.6), s * (0.6 + Math.random() * 0.5), s * (0.7 + Math.random() * 0.6));
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    // Only rocks above a modest size are worth colliding with — pebbles stay walkable.
    if (s > 0.6) collidersOut.push({ x: p.x, z: p.z, r: s * 0.55 });
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* ---------------------------------------------------------------------- */
/* Grass + flowers                                                         */
/* ---------------------------------------------------------------------- */

/**
 * One instance = a tuft of three crossed blades, so the field reads dense
 * without tripling the instance count (placement sampling is the expensive
 * part, not the vertices).
 */
function buildTuftGeometry(bladeCount = 3, width = 0.15, height = 0.46) {
  const verts = [];
  const halfW = width / 2;
  const tipW = width * 0.16;

  for (let b = 0; b < bladeCount; b++) {
    const a = (b / bladeCount) * Math.PI;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const lean = (b - 1) * 0.06;

    const corners = [
      [-halfW, 0, 0],
      [halfW, 0, 0],
      [tipW + lean, height, 0],
      [-tipW + lean, height, 0],
    ].map(([x, y, z]) => [x * cos - z * sin, y, x * sin + z * cos]);

    const [bl, br, tr, tl] = corners;
    verts.push(...bl, ...br, ...tr, ...bl, ...tr, ...tl);
  }

  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(verts);
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));

  return geo;
}

export function buildGrass() {
  const geo = buildTuftGeometry();

  const mat = new THREE.MeshLambertMaterial({
    color: 0x8cc95f,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;
         varying float vTint;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vec3 iPos = vec3(instanceMatrix[3].x, instanceMatrix[3].y, instanceMatrix[3].z);
         float phase = iPos.x * 0.6 + iPos.z * 0.45;
         float bend = sin(uTime * 1.7 + phase) * 0.5 + sin(uTime * 0.7 + phase * 1.7) * 0.5;
         float infl = max(transformed.y, 0.0);
         transformed.x += bend * 0.22 * infl;
         transformed.z += bend * 0.12 * infl;
         vTint = fract(sin(iPos.x * 12.9898 + iPos.z * 78.233) * 43758.5453);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n varying float vTint;`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         diffuseColor.rgb *= vec3(
           mix(0.88, 1.12, vTint),
           mix(0.92, 1.08, vTint),
           mix(0.80, 1.02, vTint)
         );`
      );
    mat.userData.shader = shader;
  };

  const mesh = new THREE.InstancedMesh(geo, mat, MAX_GRASS);
  const dummy = new THREE.Object3D();

  let placed = 0;
  for (let a = 0; a < MAX_GRASS * 9 && placed < MAX_GRASS; a++) {
    const p = samplePoint(WATER_LEVEL + 0.8, HEIGHT_SCALE * 0.46, 0.85, -6);
    if (!p) continue;
    const s = 0.75 + Math.random() * 0.85;
    dummy.position.set(p.x, p.h, p.z);
    dummy.rotation.set(
      (Math.random() - 0.5) * 0.34,
      Math.random() * Math.PI,
      (Math.random() - 0.5) * 0.34
    );
    dummy.scale.set(s, s * (0.8 + Math.random() * 0.6), s);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    placed++;
  }

  mesh.userData.maxCount = placed;
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

export function buildFlowers(count = 420) {
  const group = new THREE.Group();
  const stemGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.35, 3);
  const stemMat = new THREE.MeshLambertMaterial({ color: 0x4a7c39 });
  const petalGeo = new THREE.IcosahedronGeometry(0.11, 0);

  const palettes = [0xf5f0dc, 0xe8698a, 0xf2c14e, 0x9b7bd4];
  const meshesByColor = palettes.map(
    (c) => new THREE.InstancedMesh(petalGeo, new THREE.MeshLambertMaterial({ color: c }), count)
  );
  const stems = new THREE.InstancedMesh(stemGeo, stemMat, count);

  const dummy = new THREE.Object3D();
  const perColor = palettes.map(() => 0);
  let placed = 0;

  for (let a = 0; a < count * 10 && placed < count; a++) {
    const p = samplePoint(WATER_LEVEL + 1.0, HEIGHT_SCALE * 0.3, 0.35, -4);
    if (!p) continue;
    dummy.position.set(p.x, p.h + 0.17, p.z);
    dummy.rotation.set(0, Math.random() * Math.PI, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    stems.setMatrixAt(placed, dummy.matrix);

    const ci = Math.floor(Math.random() * palettes.length);
    dummy.position.set(p.x, p.h + 0.38, p.z);
    dummy.updateMatrix();
    meshesByColor[ci].setMatrixAt(perColor[ci]++, dummy.matrix);
    placed++;
  }

  stems.count = placed;
  stems.instanceMatrix.needsUpdate = true;
  group.add(stems);
  meshesByColor.forEach((m, i) => {
    m.count = perColor[i];
    m.instanceMatrix.needsUpdate = true;
    group.add(m);
  });
  return group;
}

/* ---------------------------------------------------------------------- */
/* Fireflies                                                               */
/* ---------------------------------------------------------------------- */

export function buildFireflies(count = 140) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 34 + 4;
    const x = HOUSE_SPOT.x + Math.cos(a) * r;
    const z = HOUSE_SPOT.z + Math.sin(a) * r;
    positions[i * 3] = x;
    positions[i * 3 + 1] = terrainHeight(x, z) + 0.8 + Math.random() * 2.2;
    positions[i * 3 + 2] = z;
    seeds[i * 3] = Math.random() * 100;
    seeds[i * 3 + 1] = Math.random() * 100;
    seeds[i * 3 + 2] = 0.6 + Math.random() * 0.8;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffe9a3,
    size: 0.22,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.userData = { seeds, base: positions.slice() };
  points.frustumCulled = false;
  return points;
}

export function updateFireflies(points, time, dayFactor) {
  const night = 1 - THREE.MathUtils.clamp(dayFactor / 0.35, 0, 1);
  points.material.opacity = night * 0.9;
  if (night <= 0.01) return;

  const pos = points.geometry.attributes.position;
  const { seeds, base } = points.userData;
  for (let i = 0; i < pos.count; i++) {
    const sx = seeds[i * 3];
    const sy = seeds[i * 3 + 1];
    const sp = seeds[i * 3 + 2];
    pos.array[i * 3] = base[i * 3] + Math.sin(time * sp + sx) * 1.4;
    pos.array[i * 3 + 1] = base[i * 3 + 1] + Math.sin(time * sp * 1.3 + sy) * 0.5;
    pos.array[i * 3 + 2] = base[i * 3 + 2] + Math.cos(time * sp * 0.8 + sy) * 1.4;
  }
  pos.needsUpdate = true;
}

/* ---------------------------------------------------------------------- */
/* Assembly                                                                */
/* ---------------------------------------------------------------------- */

export function buildScenery(scene) {
  const hittable = [];
  const circleColliders = [];

  const house = buildHouse();
  scene.add(house);
  house.traverse((o) => { if (o.isMesh) hittable.push(o); });

  for (const m of buildConifers(150, circleColliders)) { scene.add(m); hittable.push(m); }
  for (const m of buildBroadleaf(90, circleColliders)) { scene.add(m); hittable.push(m); }

  const rocks = buildRocks(120, circleColliders);
  scene.add(rocks);
  hittable.push(rocks);

  const grass = buildGrass();
  scene.add(grass);

  const flowers = buildFlowers();
  scene.add(flowers);

  const fireflies = buildFireflies();
  scene.add(fireflies);

  return {
    house, grass, flowers, fireflies, hittable,
    colliders: { circles: circleColliders, rects: house.userData.wallRects },
  };
}
