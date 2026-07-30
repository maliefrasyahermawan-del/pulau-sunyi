import * as THREE from "three";
import {
  ISLAND_RADIUS,
  EYE_HEIGHT,
  GRAVITY,
  JUMP_SPEED,
  WALK_SPEED,
  SPRINT_SPEED,
  ACCEL,
  AIR_ACCEL,
  FRICTION,
  WATER_LEVEL,
} from "./config.js";
import { terrainHeight, isNearHouse } from "./terrain.js";

/**
 * Velocity-based first-person controller.
 *
 * Physics runs on a fixed timestep from main.js, so behaviour is identical at
 * 30 fps and 240 fps — that is what removes the "floaty at low fps / twitchy
 * at high fps" feel rather than any amount of smoothing after the fact.
 */
export class Player {
  constructor() {
    this.position = this._findSpawn();
    this.velocity = new THREE.Vector3();
    this.verticalVelocity = 0;
    this.onGround = true;
    this.yaw = 0;
    this.pitch = 0;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.stepAccumulator = 0;
    this.justLanded = false;
    this.justStepped = false;
    this.justJumped = false;

    this.keys = {
      forward: false, back: false, left: false, right: false,
      sprint: false, jump: false,
    };

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._wish = new THREE.Vector3();
  }

  _findSpawn() {
    for (let i = 0; i < 200; i++) {
      const a = i * 2.39996;
      const r = 6 + (i / 200) * 40;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (isNearHouse(x, z, 4)) continue;
      const h = terrainHeight(x, z);
      if (h > WATER_LEVEL + 2 && h < 8) {
        return new THREE.Vector3(x, h + EYE_HEIGHT, z);
      }
    }
    return new THREE.Vector3(0, terrainHeight(0, 0) + EYE_HEIGHT, 0);
  }

  respawn() {
    this.position.copy(this._findSpawn());
    this.velocity.set(0, 0, 0);
    this.verticalVelocity = 0;
  }

  handleKey(code, down) {
    switch (code) {
      case "KeyW": case "ArrowUp": this.keys.forward = down; break;
      case "KeyS": case "ArrowDown": this.keys.back = down; break;
      case "KeyA": case "ArrowLeft": this.keys.left = down; break;
      case "KeyD": case "ArrowRight": this.keys.right = down; break;
      case "ShiftLeft": case "ShiftRight": this.keys.sprint = down; break;
      case "Space": this.keys.jump = down; break;
    }
  }

  clearKeys() {
    for (const k of Object.keys(this.keys)) this.keys[k] = false;
  }

  look(dx, dy, sensitivity) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI / 2 + 0.04, Math.PI / 2 - 0.04);
  }

  get horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get isMoving() {
    return this.horizontalSpeed > 0.4;
  }

  /** One fixed physics step. */
  step(dt, frozen) {
    this.justLanded = false;
    this.justStepped = false;
    this.justJumped = false;

    // Movement basis from yaw only — looking up must not slow you down.
    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._wish.set(0, 0, 0);
    if (!frozen) {
      if (this.keys.forward) this._wish.add(this._forward);
      if (this.keys.back) this._wish.sub(this._forward);
      if (this.keys.right) this._wish.add(this._right);
      if (this.keys.left) this._wish.sub(this._right);
    }

    const wishing = this._wish.lengthSq() > 1e-6;
    if (wishing) this._wish.normalize();

    const maxSpeed = this.keys.sprint && !frozen ? SPRINT_SPEED : WALK_SPEED;
    const accel = this.onGround ? ACCEL : AIR_ACCEL;

    if (wishing) {
      this.velocity.x += this._wish.x * accel * dt;
      this.velocity.z += this._wish.z * accel * dt;
    }

    // Friction only on the ground, so jumps keep their momentum.
    if (this.onGround) {
      const drop = Math.exp(-FRICTION * dt);
      if (!wishing) {
        this.velocity.x *= drop;
        this.velocity.z *= drop;
      }
    }

    const speed = this.horizontalSpeed;
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      this.velocity.x *= s;
      this.velocity.z *= s;
    }
    if (speed < 0.02) {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // Keep the player on the island.
    const dist = Math.hypot(this.position.x, this.position.z);
    const maxDist = ISLAND_RADIUS - 3;
    if (dist > maxDist) {
      const s = maxDist / dist;
      this.position.x *= s;
      this.position.z *= s;
      this.velocity.x *= 0.4;
      this.velocity.z *= 0.4;
    }

    if (this.keys.jump && this.onGround && !frozen) {
      this.verticalVelocity = JUMP_SPEED;
      this.onGround = false;
      this.justJumped = true;
    }

    this.verticalVelocity += GRAVITY * dt;
    this.position.y += this.verticalVelocity * dt;

    const groundY = terrainHeight(this.position.x, this.position.z) + EYE_HEIGHT;
    if (this.position.y <= groundY) {
      if (!this.onGround && this.verticalVelocity < -3) this.justLanded = true;
      this.position.y = groundY;
      this.verticalVelocity = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    // Head bob + footstep triggers driven by distance travelled, not time,
    // so steps stay in sync whether walking or sprinting.
    if (this.onGround && speed > 0.4) {
      this.bobPhase += speed * dt * 1.75;
      this.bobOffset = Math.sin(this.bobPhase) * 0.055 * Math.min(1, speed / WALK_SPEED);
      this.stepAccumulator += speed * dt;
      if (this.stepAccumulator > 2.1) {
        this.stepAccumulator = 0;
        this.justStepped = true;
      }
    } else {
      this.bobOffset *= Math.exp(-8 * dt);
    }
  }

  /** Copy the current state onto the render camera. */
  applyTo(camera) {
    camera.position.set(
      this.position.x,
      this.position.y + this.bobOffset,
      this.position.z
    );
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }
}
