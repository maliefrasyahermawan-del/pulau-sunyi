import * as THREE from "three";

/**
 * Lightweight 2D (XZ-plane) collision — circles for trees/rocks, oriented
 * rectangles for house walls. Both resolvers push a point out of the shape
 * and return the push vector so the caller can also kill velocity along it
 * (stops the player from "sticking" and jittering against a wall).
 */

const _local = new THREE.Vector2();

/** Circle vs point-with-radius. Mutates `pos` (a Vector3, XZ only) in place. */
export function resolveCircle(pos, radius, cx, cz, cr) {
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const minDist = radius + cr;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist || distSq < 1e-8) return null;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const push = minDist - dist;
  pos.x += nx * push;
  pos.z += nz * push;
  return { x: nx, z: nz };
}

/**
 * Oriented rectangle (house wall) vs point-with-radius, in world space.
 * `rect` = { cx, cz, halfW, halfD, rotY } where halfW/halfD are along the
 * rectangle's own local X/Z before rotation.
 */
export function resolveOBB(pos, radius, rect) {
  const dx = pos.x - rect.cx;
  const dz = pos.z - rect.cz;
  const cos = Math.cos(rect.rotY);
  const sin = Math.sin(rect.rotY);

  // World -> rect-local: the exact inverse of Three.js's Object3D Y-rotation
  // (worldX = lx*cos + lz*sin, worldZ = -lx*sin + lz*cos), so `rotY` here
  // must be the same value used to place the rect's mesh (e.g. house.rotation.y).
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  _local.set(lx, lz);

  const halfW = rect.halfW + radius;
  const halfD = rect.halfD + radius;
  if (Math.abs(_local.x) >= halfW || Math.abs(_local.y) >= halfD) return null;

  // Push out along whichever axis needs the smaller correction.
  const overlapX = halfW - Math.abs(_local.x);
  const overlapZ = halfD - Math.abs(_local.y);

  let plx = 0, plz = 0;
  if (overlapX < overlapZ) {
    plx = Math.sign(_local.x || 1) * overlapX;
  } else {
    plz = Math.sign(_local.y || 1) * overlapZ;
  }

  // Rect-local push -> world (Three.js's actual Y-rotation matrix — the
  // forward transform this time, undoing the inverse used above).
  const wx = plx * cos + plz * sin;
  const wz = -plx * sin + plz * cos;
  pos.x += wx;
  pos.z += wz;

  const len = Math.hypot(wx, wz) || 1;
  return { x: wx / len, z: wz / len };
}

/**
 * A world's worth of static colliders. `push(pos, radius, velocity)` resolves
 * every overlap and zeroes the velocity component along each push (so
 * sliding along a wall stays smooth instead of jittering).
 */
export class CollisionWorld {
  constructor() {
    this.circles = []; // { x, z, r }
    this.rects = [];   // { cx, cz, halfW, halfD, rotY, active?: () => bool }
  }

  addCircle(x, z, r) {
    this.circles.push({ x, z, r });
  }

  addRect(rect) {
    this.rects.push(rect);
  }

  resolve(pos, radius, velocity) {
    for (let pass = 0; pass < 3; pass++) {
      let hit = false;
      for (const c of this.circles) {
        const n = resolveCircle(pos, radius, c.x, c.z, c.r);
        if (n) {
          hit = true;
          if (velocity) {
            const d = velocity.x * n.x + velocity.z * n.z;
            if (d < 0) { velocity.x -= d * n.x; velocity.z -= d * n.z; }
          }
        }
      }
      for (const r of this.rects) {
        if (r.active && !r.active()) continue;
        const n = resolveOBB(pos, radius, r);
        if (n) {
          hit = true;
          if (velocity) {
            const d = velocity.x * n.x + velocity.z * n.z;
            if (d < 0) { velocity.x -= d * n.x; velocity.z -= d * n.z; }
          }
        }
      }
      if (!hit) break;
    }
  }
}
