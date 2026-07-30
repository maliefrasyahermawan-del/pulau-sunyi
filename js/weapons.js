import * as THREE from "three";
import { terrainHeight, terrainSlope, HOUSE_SPOT } from "./terrain.js";
import { WATER_LEVEL } from "./config.js";

/* ---------------------------------------------------------------------- */
/* Pose helpers                                                            */
/* ---------------------------------------------------------------------- */

const pose = (px, py, pz, rx, ry, rz) => ({
  pos: new THREE.Vector3(px, py, pz),
  rot: new THREE.Euler(rx, ry, rz),
});

// Offsets are tuned against the view camera's 58° vertical FOV: at z=-0.7 the
// frustum half-height is only ~0.39, so the hand sits close to the corner
// without being cropped, and HAND_SCALE keeps it from swallowing the screen.
const HAND_SCALE = 0.55;

const FIST_POSES = {
  rest: pose(0.24, -0.20, -0.68, 0.20, -0.24, 0.30),
  windup: pose(0.30, -0.16, -0.55, -0.10, -0.45, 0.42),
  strike: pose(0.09, -0.11, -1.05, 0.02, 0.02, 0.10),
};

const SWORD_POSES = {
  rest: pose(0.22, -0.21, -0.66, -0.30, 0.42, 0.24),
  // Windup stays in frame (an off-screen wind-up reads as the sword vanishing)
  // and the strike sweeps left without blanking the view.
  windup: pose(0.32, -0.09, -0.62, -0.78, 0.82, 0.62),
  strike: pose(-0.08, -0.28, -0.86, 0.46, -0.54, -0.98),
};

const AXE_POSES = {
  rest: pose(0.24, -0.22, -0.64, -0.15, 0.14, 0.20),
  windup: pose(0.28, 0.08, -0.52, -1.35, -0.05, 0.08),
  strike: pose(0.05, -0.30, -0.94, 0.55, 0.08, -0.15),
};

// A quick over-the-shoulder draw-and-release for the throw.
const AXE_THROW_POSES = {
  rest: AXE_POSES.rest,
  windup: pose(0.06, 0.05, -0.32, -0.55, -0.35, -0.05),
  strike: pose(-0.10, -0.06, -0.98, 0.18, 0.12, -0.05),
};

function lerpPose(out, a, b, t) {
  out.position.lerpVectors(a.pos, b.pos, t);
  out.rotation.set(
    THREE.MathUtils.lerp(a.rot.x, b.rot.x, t),
    THREE.MathUtils.lerp(a.rot.y, b.rot.y, t),
    THREE.MathUtils.lerp(a.rot.z, b.rot.z, t)
  );
}

const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeIn = (x) => x * x * x;
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/* ---------------------------------------------------------------------- */
/* Weapon models                                                           */
/* ---------------------------------------------------------------------- */

/** Blade points along +Y with the grip at the origin. */
export function buildSwordMesh(castsShadow = true) {
  const group = new THREE.Group();

  const steel = new THREE.MeshStandardMaterial({ color: 0xd8dee6, metalness: 0.85, roughness: 0.28 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.9, roughness: 0.35 });
  const leather = new THREE.MeshLambertMaterial({ color: 0x4b2f1c });

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.28, 8), leather);
  grip.position.y = 0.14;
  group.add(grip);

  const pommel = new THREE.Mesh(new THREE.IcosahedronGeometry(0.058, 0), gold);
  group.add(pommel);

  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.055, 0.09), gold);
  guard.position.y = 0.30;
  group.add(guard);

  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.86, 0.026), steel);
  blade.position.y = 0.75;
  group.add(blade);

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 4), steel);
  tip.position.y = 1.26;
  tip.rotation.y = Math.PI / 4;
  group.add(tip);

  const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.8, 0.032), gold);
  fuller.position.y = 0.75;
  group.add(fuller);

  if (castsShadow) group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

/** Handle along +Y, wedge head fanning out to +X — grip at the origin. */
export function buildAxeMesh(castsShadow = true) {
  const group = new THREE.Group();

  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2c });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9c0c6, metalness: 0.8, roughness: 0.32 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x565b60, metalness: 0.7, roughness: 0.4 });

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.72, 8), wood);
  handle.position.y = 0.36;
  group.add(handle);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.16, 8), darkSteel);
  grip.position.y = 0.09;
  group.add(grip);

  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.16, 8), darkSteel);
  socket.position.y = 0.68;
  group.add(socket);

  // A cone flattened along one axis reads as a wedge blade at low-poly scale.
  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.5, 4, 1), steel);
  blade.scale.set(0.16, 1, 1);
  blade.rotation.z = -Math.PI / 2;
  blade.position.set(0.23, 0.7, 0);
  group.add(blade);

  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), darkSteel);
  spike.position.set(-0.06, 0.78, 0);
  spike.rotation.x = Math.PI;
  group.add(spike);

  if (castsShadow) group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

function buildStoneMount() {
  const stone = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.05, 0),
    new THREE.MeshLambertMaterial({ color: 0x7f7d74, flatShading: true })
  );
  stone.scale.set(1, 0.62, 1);
  stone.position.y = 0.25;
  stone.castShadow = true;
  stone.receiveShadow = true;
  return stone;
}

function buildStumpMount() {
  const group = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2c });
  const ringMat = new THREE.MeshLambertMaterial({ color: 0x9a7a54 });

  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.5, 10), wood);
  stump.position.y = 0.25;
  stump.castShadow = true;
  stump.receiveShadow = true;
  group.add(stump);

  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.02, 10), ringMat);
  ring.position.y = 0.5;
  ring.receiveShadow = true;
  group.add(ring);

  return group;
}

/* ---------------------------------------------------------------------- */
/* World pickups — sword-in-stone, axe-in-stump, both share one behaviour */
/* ---------------------------------------------------------------------- */

const GRAVITY_FALL = -22;
const RESPAWN_DELAY = 3; // seconds from release (drop OR throw) to relocation

function findSpawnSpots(count, baseAngle, minR, maxR) {
  // These live inside/at the edge of the house clearing on purpose (the
  // original sword-in-stone sat ~9.5 units out) — no isNearHouse check here,
  // that's for keeping trees/rocks OFF the lawn, not for weapon mounts.
  const spots = [];
  for (let i = 0; i < count; i++) {
    const angle = baseAngle + i * 2.4;
    for (let tries = 0; tries < 30; tries++) {
      const a = angle + tries * 0.35;
      const r = minR + Math.random() * (maxR - minR);
      const x = HOUSE_SPOT.x + Math.cos(a) * r;
      const z = HOUSE_SPOT.z + Math.sin(a) * r;
      const h = terrainHeight(x, z);
      if (h < WATER_LEVEL + 1.5 || terrainSlope(x, z) > 0.6) continue;
      spots.push({ x, z });
      break;
    }
  }
  return spots.length ? spots : [{ x: HOUSE_SPOT.x + 9, z: HOUSE_SPOT.z }];
}

/**
 * A weapon that lives in the world: sits on a mount until taken, can be
 * dropped or thrown (both are just "released" with a velocity), then three
 * seconds after release it relocates to the next spawn point and becomes
 * available again.
 */
export class WeaponPickup {
  constructor(scene, { type, mount, weapon, spawnPoints, restY = 0.5, glowColor = 0xa9d8ff }) {
    this.type = type;
    this.spawnPoints = spawnPoints;
    this.spawnIndex = 0;
    this.restY = restY;

    this.group = new THREE.Group();
    this.mount = mount;
    this.group.add(this.mount);
    this.weapon = weapon;
    this.group.add(this.weapon);

    this.glow = new THREE.PointLight(glowColor, 9, 11, 2);
    this.group.add(this.glow);

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.spinAxis = new THREE.Vector3(1, 0.3, 0).normalize();
    this.t = 0;
    this.releaseTimer = 0;
    this.state = "available";
    this.justRelocated = false; // true for one frame when the 3s timer relocates it
    this._everReleased = false;

    this._placeAtSpawn(0);
    scene.add(this.group);
  }

  _placeAtSpawn(index) {
    this.spawnIndex = ((index % this.spawnPoints.length) + this.spawnPoints.length) % this.spawnPoints.length;
    const p = this.spawnPoints[this.spawnIndex];
    const h = terrainHeight(p.x, p.z);
    this.position.set(p.x, h, p.z);
    this.group.position.copy(this.position);
    this.group.rotation.set(0, 0, 0);
    this.weapon.position.set(0, this.restY, 0);
    this.weapon.rotation.set(0, 0, 0.16);
    this.mount.visible = true;
    this.weapon.visible = true;
    this.glow.visible = true;
    this.state = "available";
  }

  distanceTo(pos) {
    return Math.hypot(pos.x - this.position.x, pos.z - this.position.z);
  }

  /** Player picks it up — becomes invisible in the world while equipped. */
  take() {
    this.state = "held";
    this.mount.visible = false;
    this.weapon.visible = false;
    this.glow.visible = false;
  }

  /** Detach from the player at `fromPos` with world-space `velocity`. */
  release(fromPos, velocity) {
    this.state = "flying";
    this.mount.visible = false;
    this.weapon.visible = true;
    this.glow.visible = false;
    this.position.copy(fromPos);
    this.group.position.copy(this.position);
    this.group.rotation.set(0, 0, 0);
    this.weapon.position.set(0, 0, 0);
    this.weapon.rotation.set(0, 0, 0);
    this.velocity.copy(velocity);
    this.releaseTimer = RESPAWN_DELAY;
    this._everReleased = true;
  }

  /**
   * `hitTest(position)` — only meaningful while flying — returns a hit
   * descriptor or null. Returns that same descriptor the frame it lands one.
   */
  update(delta, hitTest) {
    this.justRelocated = false;

    if (this.state === "available") {
      this.t += delta;
      this.weapon.rotation.y += delta * 0.8;
      this.weapon.position.y = this.restY + Math.sin(this.t * 1.6) * 0.09;
      this.glow.intensity = 8 + Math.sin(this.t * 2.4) * 3;
      return null;
    }
    if (this.state === "held") return null;

    // The countdown runs from the moment of release, whether it's still
    // sailing through the air or already sitting on the ground.
    this.releaseTimer -= delta;
    if (this.releaseTimer <= 0) {
      this._placeAtSpawn(this.spawnIndex + 1);
      if (this._everReleased) this.justRelocated = true;
      return null;
    }

    if (this.state === "flying") {
      this.velocity.y += GRAVITY_FALL * delta;
      this.position.addScaledVector(this.velocity, delta);
      this.group.position.copy(this.position);
      this.weapon.rotateOnAxis(this.spinAxis, delta * 16);

      const hit = hitTest ? hitTest(this.position) : null;
      const groundY = terrainHeight(this.position.x, this.position.z);
      if (hit || this.position.y <= groundY + 0.15) {
        this.position.y = Math.max(this.position.y, groundY + 0.15);
        this.group.position.copy(this.position);
        this.state = "resting";
        return hit || null;
      }
    }
    return null;
  }
}

export function createSwordPickup(scene) {
  const baseAngle = Math.atan2(-HOUSE_SPOT.z, -HOUSE_SPOT.x) + 1.1;
  return new WeaponPickup(scene, {
    type: "sword",
    mount: buildStoneMount(),
    weapon: buildSwordMesh(true),
    spawnPoints: findSpawnSpots(2, baseAngle, 8.5, 11.5),
    restY: 0.5,
    glowColor: 0xa9d8ff,
  });
}

export function createAxePickup(scene) {
  const baseAngle = Math.atan2(-HOUSE_SPOT.z, -HOUSE_SPOT.x) + 4.2;
  return new WeaponPickup(scene, {
    type: "axe",
    mount: buildStumpMount(),
    weapon: buildAxeMesh(true),
    spawnPoints: findSpawnSpots(2, baseAngle, 9, 13),
    restY: 0.65,
    glowColor: 0xffb070,
  });
}

/* ---------------------------------------------------------------------- */
/* First-person view model                                                 */
/* ---------------------------------------------------------------------- */

const WEAPON_DEFS = {
  fist: { poses: FIST_POSES, duration: 0.30, hitAt: 0.36, reach: 2.4, trail: false },
  sword: { poses: SWORD_POSES, duration: 0.55, hitAt: 0.34, reach: 3.4, trail: true },
  axe: { poses: AXE_POSES, duration: 0.46, hitAt: 0.36, reach: 3.0, trail: true },
};
const THROW_DEF = { poses: AXE_THROW_POSES, duration: 0.32, hitAt: 0.42 };

/**
 * The arm (and whatever it's holding) rendered in its own scene/camera pass
 * so it never intersects world geometry — the standard FPS "viewmodel" trick.
 */
export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.01, 12);

    this.hemi = new THREE.HemisphereLight(0xd8ecff, 0x30291f, 3.2);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff0d0, 3.6);
    this.key.position.set(-0.6, 1.2, 0.8);
    this.scene.add(this.key);

    this.hand = new THREE.Group();
    this.hand.scale.setScalar(HAND_SCALE);
    this.scene.add(this.hand);

    this._buildArm();

    this.sword = buildSwordMesh(false);
    this.sword.scale.setScalar(0.62);
    this.sword.position.set(0, 0.01, 0.30);
    this.sword.rotation.set(-0.95, 0.12, -0.22);
    this.sword.visible = false;
    this.hand.add(this.sword);

    this.axe = buildAxeMesh(false);
    this.axe.scale.setScalar(0.66);
    this.axe.position.set(-0.02, -0.04, 0.28);
    this.axe.rotation.set(-0.9, -0.1, 0.32);
    this.axe.visible = false;
    this.hand.add(this.axe);

    this._buildTrail();

    this.weapon = "fist";
    this.attackT = 0;
    this.attackKind = null;
    this.hitFired = false;
    this._activePoses = FIST_POSES;
    this._activeDuration = 0.3;
    this._activeHitAt = 0.36;
    this._onFinish = null;

    this.swayX = 0;
    this.swayY = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;

    lerpPose(this.hand, FIST_POSES.rest, FIST_POSES.rest, 0);
  }

  _buildArm() {
    const skin = new THREE.MeshLambertMaterial({ color: 0xdfa870 });
    const sleeve = new THREE.MeshLambertMaterial({ color: 0x3a5570 });

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.125, 0.52, 10), skin);
    forearm.rotation.x = Math.PI / 2;
    forearm.position.z = 0.10;
    this.hand.add(forearm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.155, 0.24, 10), sleeve);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.z = -0.18;
    this.hand.add(cuff);

    this.fist = new THREE.Mesh(new THREE.IcosahedronGeometry(0.155, 1), skin);
    this.fist.position.z = 0.38;
    this.hand.add(this.fist);

    const knuckles = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.11), skin);
    knuckles.position.z = 0.46;
    this.hand.add(knuckles);
  }

  _buildTrail() {
    const geo = new THREE.RingGeometry(0.26, 0.82, 24, 1, 0, Math.PI * 0.85);
    this.trail = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0xdff1ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.trail.position.set(0.05, -0.15, -1.0);
    this.trail.rotation.set(0, 0, -2.2);
    this.trail.visible = false;
    this.scene.add(this.trail);
  }

  /** Swap what the hand is holding. `type`: 'fist' | 'sword' | 'axe'. */
  equip(type) {
    this.weapon = type;
    this.sword.visible = type === "sword";
    this.axe.visible = type === "axe";
    this.fist.scale.setScalar(type === "fist" ? 1 : 0.92);
  }

  unequip() {
    this.equip("fist");
  }

  get reach() {
    return WEAPON_DEFS[this.weapon].reach;
  }

  get isAttacking() {
    return this.attackT > 0;
  }

  get canThrow() {
    return this.weapon === "axe" && this.attackT <= 0;
  }

  /** Begin a melee swing. Returns false if one is already playing. */
  startAttack() {
    if (this.attackT > 0) return false;
    const def = WEAPON_DEFS[this.weapon];
    this.attackT = 0.0001;
    this.attackKind = this.weapon === "sword" ? "slash" : this.weapon === "axe" ? "chop" : "punch";
    this.hitFired = false;
    this._activePoses = def.poses;
    this._activeDuration = def.duration;
    this._activeHitAt = def.hitAt;
    this._onFinish = null;
    if (def.trail) { this.trail.visible = true; this.trail.material.opacity = 0; }
    return true;
  }

  /** Begin the throw wind-up. The axe actually leaves the hand at the hit-frame callback. */
  startThrow() {
    if (!this.canThrow) return false;
    this.attackT = 0.0001;
    this.attackKind = "throw";
    this.hitFired = false;
    this._activePoses = THROW_DEF.poses;
    this._activeDuration = THROW_DEF.duration;
    this._activeHitAt = THROW_DEF.hitAt;
    this._onFinish = () => this.unequip();
    return true;
  }

  /**
   * Advance the current swing/throw. Calls `onHitFrame(kind)` once, at the
   * moment it would connect (or release, for a throw), so the caller can
   * raycast or spawn a projectile.
   */
  update(delta, { moving, speed, lookDeltaX, lookDeltaY, dayFactor }, onHitFrame) {
    this.hemi.intensity = THREE.MathUtils.lerp(1.0, 3.2, dayFactor);
    this.key.intensity = THREE.MathUtils.lerp(0.6, 3.6, dayFactor);

    if (this.attackT > 0) {
      this.attackT += delta / this._activeDuration;
      const t = this.attackT;
      const poses = this._activePoses;

      if (t < 0.26) {
        lerpPose(this.hand, poses.rest, poses.windup, easeOut(t / 0.26));
      } else if (t < 0.46) {
        lerpPose(this.hand, poses.windup, poses.strike, easeIn((t - 0.26) / 0.2));
      } else if (t < 1) {
        lerpPose(this.hand, poses.strike, poses.rest, easeInOut((t - 0.46) / 0.54));
      } else {
        lerpPose(this.hand, poses.rest, poses.rest, 0);
        this.attackT = 0;
        this.attackKind = null;
        this.trail.visible = false;
        const finish = this._onFinish;
        this._onFinish = null;
        finish?.();
      }

      if (!this.hitFired && t >= this._activeHitAt) {
        this.hitFired = true;
        onHitFrame?.(this.attackKind);
      }

      if (this.trail.visible) {
        const tt = THREE.MathUtils.clamp((t - 0.24) / 0.4, 0, 1);
        this.trail.material.opacity = Math.sin(tt * Math.PI) * 0.5;
        this.trail.rotation.z = -2.2 + tt * 2.6;
        this.trail.scale.setScalar(0.8 + tt * 0.5);
      }
    } else {
      lerpPose(this.hand, WEAPON_DEFS[this.weapon].poses.rest, WEAPON_DEFS[this.weapon].poses.rest, 0);
    }

    // Sway: the hand lags behind fast mouse movement.
    this.swayX = THREE.MathUtils.damp(this.swayX, THREE.MathUtils.clamp(-lookDeltaX * 6, -0.09, 0.09), 9, delta);
    this.swayY = THREE.MathUtils.damp(this.swayY, THREE.MathUtils.clamp(-lookDeltaY * 6, -0.07, 0.07), 9, delta);

    // Bob: only while actually moving on the ground.
    const targetBob = moving ? THREE.MathUtils.clamp(speed / 9, 0, 1) : 0;
    this.bobAmount = THREE.MathUtils.damp(this.bobAmount, targetBob, 6, delta);
    if (moving) this.bobPhase += delta * speed * 1.7;

    this.hand.position.x += this.swayX + Math.sin(this.bobPhase) * 0.022 * this.bobAmount;
    this.hand.position.y += this.swayY + Math.abs(Math.cos(this.bobPhase)) * 0.018 * this.bobAmount;
    this.hand.rotation.z += this.swayX * 0.5;
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}

/* ---------------------------------------------------------------------- */
/* Impact sparks                                                           */
/* ---------------------------------------------------------------------- */

export class ImpactFx {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.geo = new THREE.SphereGeometry(0.1, 6, 5);
  }

  spawn(point, color = 0xfff3c4) {
    const mesh = new THREE.Mesh(
      this.geo,
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.95,
        depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    mesh.position.copy(point);
    this.scene.add(mesh);
    this.items.push({ mesh, life: 0 });
  }

  update(delta) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life += delta;
      const t = it.life / 0.28;
      if (t >= 1) {
        this.scene.remove(it.mesh);
        it.mesh.material.dispose();
        this.items.splice(i, 1);
        continue;
      }
      it.mesh.scale.setScalar(1 + t * 3.2);
      it.mesh.material.opacity = 0.95 * (1 - t);
    }
  }
}
