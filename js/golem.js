import * as THREE from "three";
import { terrainHeight, terrainSlope, isNearHouse, HOUSE_SPOT } from "./terrain.js";
import { WATER_LEVEL, HEIGHT_SCALE } from "./config.js";

/**
 * A stone golem — roughly twice the NPC's height, built from the same kind
 * of boxes/icosahedra so it costs nothing extra to load.
 *
 * Behaviour is purely reactive: it wanders peacefully and ignores the player
 * until struck, then chases and attacks until either its HP hits zero or the
 * player successfully asks for peace (E while it's hostile).
 */

const MAX_HP = 140;
const DAMAGE = { punch: 9, slash: 20, chop: 16, axe: 24 };

const LAIR_RADIUS = 16;       // how far it wanders from its spawn point
const CHASE_SPEED = 3.4;      // slower than a sprinting player, faster than walking
const ATTACK_RANGE = 4.3;
const ATTACK_COOLDOWN = 2.3;
const WINDUP_TIME = 0.55;
const STRIKE_TIME = 0.22;
const RECOVER_TIME = 0.5;
const RESPAWN_DELAY = 5; // seconds after defeat before it rises again

const STATE_COLORS = {
  idle: 0x6fb0ff,
  peaceful: 0x6fe0a0,
  aggro: 0xff5a3c,
  defeated: 0x555555,
};

const STATE_LABELS = {
  idle: "TENANG",
  peaceful: "DAMAI",
  aggro: "MENGAMUK",
  defeated: "KALAH",
};

function findLairSpot() {
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 300; i++) {
    const angle = i * 2.39996;
    const radius = 20 + (i / 300) * 52;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (isNearHouse(x, z, 20)) continue;
    const h = terrainHeight(x, z);
    if (h < WATER_LEVEL + 2 || terrainSlope(x, z) > 0.9) continue;

    // Prefer rocky high ground, far from the house — a proper monster lair.
    const distFromHouse = Math.hypot(x - HOUSE_SPOT.x, z - HOUSE_SPOT.z);
    const score = h * 2 + Math.min(distFromHouse, 60);
    if (score > bestScore) {
      bestScore = score;
      best = { x, z, h };
    }
  }
  return best || { x: -30, z: 30, h: terrainHeight(-30, 30) };
}

function makeHealthBarSprite() {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 96;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  );
  sprite.scale.set(3.4, 1.02, 1);
  sprite.renderOrder = 900;
  return { canvas, ctx: canvas.getContext("2d"), texture, sprite };
}

export class Golem {
  constructor(scene, name = "Golem Batu") {
    this.name = name;
    this.hp = MAX_HP;
    this.maxHp = MAX_HP;
    this.state = "idle";
    this.stateTimer = 0;
    this.walkPhase = 0;
    this.speed = 0;

    this.lair = findLairSpot();
    this.position = new THREE.Vector3(this.lair.x, this.lair.h, this.lair.z);
    this.facing = Math.random() * Math.PI * 2;
    this.target = new THREE.Vector3();

    this.attackPhase = "none"; // none | windup | strike | recover
    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.hitFlash = 0;
    this.justAggroed = false;
    this.justAttacked = false; // set true for exactly the strike-connect frame
    this.justRespawned = false;
    this.respawnTimer = 0;

    this.hpBarDirty = true;

    this.group = new THREE.Group();
    this.group.position.copy(this.position);
    scene.add(this.group);

    this._build();
    this._pickNewWanderTarget();
  }

  _build() {
    const stone = new THREE.MeshLambertMaterial({ color: 0x82806f, flatShading: true });
    const stoneDark = new THREE.MeshLambertMaterial({ color: 0x54513f, flatShading: true });
    const moss = new THREE.MeshLambertMaterial({ color: 0x5c7a3f, flatShading: true });
    this.coreMat = new THREE.MeshBasicMaterial({ color: STATE_COLORS.idle });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: STATE_COLORS.idle });
    this.materials = { stone, stoneDark, moss };

    const add = (parent, mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    this.body = new THREE.Group();
    this.group.add(this.body);

    const legGeo = new THREE.BoxGeometry(0.62, 1.5, 0.62);
    legGeo.translate(0, -0.75, 0);
    this.legL = new THREE.Group();
    this.legL.position.set(-0.5, 1.5, 0);
    add(this.legL, new THREE.Mesh(legGeo, stone));
    this.body.add(this.legL);

    this.legR = new THREE.Group();
    this.legR.position.set(0.5, 1.5, 0);
    add(this.legR, new THREE.Mesh(legGeo, stone));
    this.body.add(this.legR);

    const torso = add(this.body, new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.9, 1.05), stone));
    torso.position.y = 2.5;

    // Boulder shoulders give it a hunched, heavy silhouette.
    const shoulderGeo = new THREE.IcosahedronGeometry(0.62, 0);
    for (const side of [-1, 1]) {
      const shoulder = add(this.body, new THREE.Mesh(shoulderGeo, stoneDark));
      shoulder.position.set(side * 0.95, 3.25, 0);
      shoulder.scale.set(1, 0.85, 1);
    }

    // Glowing core embedded in the chest — doubles as a state indicator.
    const core = add(this.body, new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.coreMat));
    core.position.set(0, 2.55, 0.56);
    core.castShadow = false;
    this.core = core;
    this.coreLight = new THREE.PointLight(STATE_COLORS.idle, 3, 6, 2);
    this.coreLight.position.copy(core.position);
    this.body.add(this.coreLight);

    // A little moss for the "ancient" fantasy read.
    const mossGeo = new THREE.IcosahedronGeometry(0.22, 0);
    for (const [mx, my, mz] of [[-0.7, 3.3, -0.3], [0.75, 2.0, -0.45], [-0.3, 1.9, -0.5]]) {
      const m = add(this.body, new THREE.Mesh(mossGeo, moss));
      m.position.set(mx, my, mz);
      m.scale.set(1, 0.6, 1);
    }

    const head = add(this.body, new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.62, 0.68), stoneDark));
    head.position.y = 3.85;
    this.head = head;

    const eyeGeo = new THREE.PlaneGeometry(0.13, 0.09);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
      eye.position.set(side * 0.19, 3.9, 0.345);
      this.body.add(eye);
    }

    const armGeo = new THREE.BoxGeometry(0.5, 1.05, 0.5);
    armGeo.translate(0, -0.52, 0);
    const fistGeo = new THREE.IcosahedronGeometry(0.34, 0);

    this.armL = new THREE.Group();
    this.armL.position.set(-1.05, 3.15, 0);
    add(this.armL, new THREE.Mesh(armGeo, stone));
    const fistL = add(this.armL, new THREE.Mesh(fistGeo, stoneDark));
    fistL.position.y = -1.05;
    this.body.add(this.armL);

    this.armR = new THREE.Group();
    this.armR.position.set(1.05, 3.15, 0);
    add(this.armR, new THREE.Mesh(armGeo, stone));
    const fistR = add(this.armR, new THREE.Mesh(fistGeo, stoneDark));
    fistR.position.y = -1.05;
    this.body.add(this.armR);

    const bar = makeHealthBarSprite();
    this.hpCanvas = bar.canvas;
    this.hpCtx = bar.ctx;
    this.hpTexture = bar.texture;
    this.hpSprite = bar.sprite;
    this.hpSprite.position.y = 4.75;
    this.group.add(this.hpSprite);

    this.hitMeshes = [];
    this.group.traverse((o) => { if (o.isMesh && o !== core) this.hitMeshes.push(o); });
  }

  _redrawHealthBar() {
    const ctx = this.hpCtx;
    const w = this.hpCanvas.width;
    const h = this.hpCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const ratio = this.hp / this.maxHp;
    const barX = 10, barY = 44, barW = w - 20, barH = 26;

    ctx.font = "bold 26px sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillText(this.name, w / 2 + 2, 32);
    ctx.fillStyle = "#fff";
    ctx.fillText(this.name, w / 2, 30);

    ctx.fillStyle = "rgba(10,10,10,0.6)";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 6);
    ctx.fill();

    const fillW = Math.max(0, barW - 6) * ratio;
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, ratio < 0.3 ? "#e5453f" : "#6fbf73");
    grad.addColorStop(1, ratio < 0.3 ? "#ff8a6b" : ratio < 0.6 ? "#e0c25a" : "#9be07f");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(barX + 3, barY + 3, fillW, barH - 6, 4);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 6);
    ctx.stroke();

    ctx.font = "600 16px sans-serif";
    ctx.fillStyle = "#" + new THREE.Color(STATE_COLORS[this.state]).getHexString();
    ctx.fillText(STATE_LABELS[this.state], w / 2, barY + barH + 20);

    this.hpTexture.needsUpdate = true;
  }

  _pickNewWanderTarget() {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 3 + Math.random() * LAIR_RADIUS;
      const x = this.lair.x + Math.cos(a) * r;
      const z = this.lair.z + Math.sin(a) * r;
      const h = terrainHeight(x, z);
      if (h < WATER_LEVEL + 1.5 || terrainSlope(x, z) > 0.85) continue;
      this.target.set(x, h, z);
      return;
    }
    this.target.copy(this.lair);
  }

  distanceTo(pos) {
    return Math.hypot(pos.x - this.position.x, pos.z - this.position.z);
  }

  get isHostile() {
    return this.state === "aggro";
  }

  get isDefeated() {
    return this.state === "defeated";
  }

  /** Called when a punch/sword/axe hit lands. Returns a small result summary. */
  takeDamage(kind) {
    if (this.state === "defeated") return { defeated: true, hp: 0, justDefeated: false };

    const dmg = DAMAGE[kind] ?? DAMAGE.punch;
    this.hp = Math.max(0, this.hp - dmg);
    this.hpBarDirty = true;
    this.hitFlash = 1;

    let justDefeated = false;
    if (this.hp <= 0) {
      this.state = "defeated";
      this.attackPhase = "none";
      this.respawnTimer = RESPAWN_DELAY;
      justDefeated = true;
    } else if (this.state !== "aggro") {
      this.state = "aggro";
      this.stateTimer = 0;
      this.justAggroed = true;
      this.hpBarDirty = true;
    }

    return { defeated: this.hp <= 0, hp: this.hp, maxHp: this.maxHp, justDefeated };
  }

  /** E while hostile — always succeeds, matching this game's low-friction feel. */
  requestPeace() {
    if (this.state !== "aggro") return false;
    this.state = "peaceful";
    this.attackPhase = "none";
    this.attackTimer = 0;
    this.hpBarDirty = true;
    this._pickNewWanderTarget();
    return true;
  }

  _respawn() {
    this.hp = this.maxHp;
    this.state = "idle";
    this.stateTimer = 0;
    this.attackPhase = "none";
    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.position.copy(this.lair);
    this.facing = Math.random() * Math.PI * 2;
    this.body.rotation.x = 0;
    this.body.position.y = 0;
    this.hpBarDirty = true;
    this.justRespawned = true;
    this._pickNewWanderTarget();
  }

  update(delta, playerPos) {
    this.justAttacked = false;
    this.justAggroed = false;
    this.justRespawned = false;
    this.stateTimer += delta;

    if (this.state === "defeated") {
      this.respawnTimer -= delta;
      if (this.respawnTimer <= 0) this._respawn();
    }

    let desiredSpeed = 0;
    let dirX = 0, dirZ = 0;

    if (this.state === "aggro") {
      const distToPlayer = this.distanceTo(playerPos);
      this.attackCooldown = Math.max(0, this.attackCooldown - delta);

      if (this.attackPhase === "none") {
        if (distToPlayer <= ATTACK_RANGE && this.attackCooldown <= 0) {
          this.attackPhase = "windup";
          this.attackTimer = 0;
        } else if (distToPlayer > ATTACK_RANGE * 0.85) {
          dirX = playerPos.x - this.position.x;
          dirZ = playerPos.z - this.position.z;
          const d = Math.hypot(dirX, dirZ) || 1;
          dirX /= d; dirZ /= d;
          desiredSpeed = CHASE_SPEED;
          this.facing = Math.atan2(dirX, dirZ);
        } else {
          this.facing = Math.atan2(playerPos.x - this.position.x, playerPos.z - this.position.z);
        }
      } else {
        // Mid-swing: keep facing the player but hold position.
        this.facing = Math.atan2(playerPos.x - this.position.x, playerPos.z - this.position.z);
        this.attackTimer += delta;

        if (this.attackPhase === "windup" && this.attackTimer >= WINDUP_TIME) {
          this.attackPhase = "strike";
          this.attackTimer = 0;
          if (this.distanceTo(playerPos) <= ATTACK_RANGE + 0.6) this.justAttacked = true;
        } else if (this.attackPhase === "strike" && this.attackTimer >= STRIKE_TIME) {
          this.attackPhase = "recover";
          this.attackTimer = 0;
        } else if (this.attackPhase === "recover" && this.attackTimer >= RECOVER_TIME) {
          this.attackPhase = "none";
          this.attackCooldown = ATTACK_COOLDOWN;
        }
      }
    } else if (this.state === "idle" || this.state === "peaceful") {
      dirX = this.target.x - this.position.x;
      dirZ = this.target.z - this.position.z;
      const d = Math.hypot(dirX, dirZ);
      if (d < 1.2) {
        this._pickNewWanderTarget();
      } else {
        dirX /= d; dirZ /= d;
        desiredSpeed = 1.1;
        this.facing = Math.atan2(dirX, dirZ);
      }
    }
    // defeated: no movement at all.

    this.speed = THREE.MathUtils.damp(this.speed, desiredSpeed, 5, delta);
    if (desiredSpeed > 0 || this.speed > 0.05) {
      const nx = this.position.x + dirX * this.speed * delta;
      const nz = this.position.z + dirZ * this.speed * delta;
      if (terrainHeight(nx, nz) > WATER_LEVEL + 0.8) {
        this.position.x = nx;
        this.position.z = nz;
      }
    }

    this.position.y = terrainHeight(this.position.x, this.position.z);
    this.group.position.copy(this.position);

    let diff = this.facing - this.group.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.group.rotation.y += diff * Math.min(1, delta * 5);

    this._animate(delta);
    this._updateVisualState(delta);

    if (this.hpBarDirty) {
      this._redrawHealthBar();
      this.hpBarDirty = false;
    }
  }

  _animate(delta) {
    const moving = this.speed > 0.15;
    this.walkPhase += delta * (moving ? this.speed * 1.6 : 0.7);

    if (this.attackPhase === "windup") {
      const t = Math.min(1, this.attackTimer / WINDUP_TIME);
      const raise = -2.6 * t;
      this.armL.rotation.x = raise;
      this.armR.rotation.x = raise;
      this.body.position.y = 0.15 * t;
    } else if (this.attackPhase === "strike") {
      const t = Math.min(1, this.attackTimer / STRIKE_TIME);
      const swing = THREE.MathUtils.lerp(-2.6, 0.5, t * t);
      this.armL.rotation.x = swing;
      this.armR.rotation.x = swing;
      this.body.position.y = THREE.MathUtils.lerp(0.15, -0.1, t);
    } else if (this.attackPhase === "recover") {
      const t = Math.min(1, this.attackTimer / RECOVER_TIME);
      this.armL.rotation.x = THREE.MathUtils.lerp(0.5, 0, t);
      this.armR.rotation.x = THREE.MathUtils.lerp(0.5, 0, t);
      this.body.position.y = THREE.MathUtils.lerp(-0.1, 0, t);
    } else if (this.state === "defeated") {
      const ease = Math.min(1, delta * 3);
      this.body.rotation.x += (0.9 - this.body.rotation.x) * ease;
      this.body.position.y += (-0.9 - this.body.position.y) * ease;
      this.armL.rotation.x += (0 - this.armL.rotation.x) * ease;
      this.armR.rotation.x += (0 - this.armR.rotation.x) * ease;
    } else if (moving) {
      const swing = Math.sin(this.walkPhase) * 0.5;
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.armL.rotation.x = -swing * 0.6;
      this.armR.rotation.x = swing * 0.6;
      this.body.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.12;
    } else {
      const ease = Math.min(1, delta * 6);
      this.legL.rotation.x += (0 - this.legL.rotation.x) * ease;
      this.legR.rotation.x += (0 - this.legR.rotation.x) * ease;
      this.armL.rotation.x += (0 - this.armL.rotation.x) * ease;
      this.armR.rotation.x += (0 - this.armR.rotation.x) * ease;
      this.body.position.y = Math.sin(this.walkPhase * 0.6) * 0.05;
    }

    // Hit flash tints the stone red briefly.
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - delta * 2.2);
      const f = this.hitFlash;
      this.materials.stone.color.setRGB(0.51 + f * 0.45, 0.50 - f * 0.35, 0.44 - f * 0.35);
    }
  }

  _updateVisualState(delta) {
    const targetColor = STATE_COLORS[this.state];
    this.coreMat.color.lerp(new THREE.Color(targetColor), Math.min(1, delta * 4));
    this.eyeMat.color.copy(this.coreMat.color);
    this.coreLight.color.copy(this.coreMat.color);

    const pulse = this.state === "aggro" ? 1 + Math.sin(this.walkPhase * 3) * 0.4 : 1;
    this.coreLight.intensity = (this.state === "defeated" ? 0.6 : 3) * pulse;
  }
}
