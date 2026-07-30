import * as THREE from "three";
import { terrainHeight, terrainSlope, HOUSE_SPOT } from "./terrain.js";
import { WATER_LEVEL } from "./config.js";

/**
 * A low-poly villager built from primitives and animated procedurally —
 * no skeletal rig or external model, which keeps load time at zero.
 *
 * Behaviour is a small state machine: idle -> walk -> idle, interrupted by
 * `greet` when the player comes close and `flee` when the player hits them.
 */

const TALK_RADIUS = 4.5;
const HOME_RADIUS = 22;

export const DIALOG_LINES = [
  "Halo, pengembara! Jarang ada tamu di pulau ini.",
  "Rumah itu punyaku. Kecil, tapi hangat kalau malam.",
  "Kalau kamu cari pedang tua itu — ada di batu dekat rumah.",
  "Hati-hati waktu malam. Anginnya dingin sekali di bukit.",
  "Kalau bosan, coba naik ke puncak. Pemandangannya juara.",
];

const HIT_LINES = [
  "Aduh! Kenapa kamu pukul aku?!",
  "Hei! Simpan tenagamu buat pohon saja!",
  "Sakit tahu! Aku ini cuma petani.",
];

function makeNameTag(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.roundRect(4, 10, 248, 44, 12);
  ctx.fill();
  ctx.font = "bold 26px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 33);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  );
  sprite.scale.set(2.2, 0.55, 1);
  sprite.renderOrder = 900;
  return sprite;
}

export class Npc {
  constructor(scene, name = "Pak Darto") {
    this.name = name;
    this.state = "idle";
    this.stateTimer = 1 + Math.random() * 2;
    this.walkPhase = 0;
    this.speed = 0;
    this.target = new THREE.Vector3();
    this.hitFlash = 0;
    this.lastHitLine = "";

    this.group = new THREE.Group();
    this.home = new THREE.Vector3(HOUSE_SPOT.x, HOUSE_SPOT.h, HOUSE_SPOT.z);
    this.position = this.home.clone().add(new THREE.Vector3(6, 0, 6));
    this.position.y = terrainHeight(this.position.x, this.position.z);
    this.group.position.copy(this.position);
    this.facing = 0;

    this._build();
    this._pickNewTarget();
    scene.add(this.group);
  }

  _build() {
    const skin = new THREE.MeshLambertMaterial({ color: 0xd9a066 });
    const shirt = new THREE.MeshLambertMaterial({ color: 0x4a7ab5 });
    const pants = new THREE.MeshLambertMaterial({ color: 0x5a4632 });
    const hat = new THREE.MeshLambertMaterial({ color: 0xc9a94f });
    this.materials = [skin, shirt, pants, hat];

    const add = (parent, mesh) => {
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Root that we bob up and down; limbs hang off it.
    this.body = new THREE.Group();
    this.group.add(this.body);

    const torso = add(this.body, new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.8, 0.36), shirt));
    torso.position.y = 1.16;

    const head = add(this.body, new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.4), skin));
    head.position.y = 1.78;
    this.head = head;

    const brim = add(this.body, new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 10), hat));
    brim.position.y = 1.98;
    const crown = add(this.body, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.2, 10), hat));
    crown.position.y = 2.08;

    // Limbs pivot from their top edge, so geometry is offset downward.
    const armGeo = new THREE.BoxGeometry(0.17, 0.62, 0.17);
    armGeo.translate(0, -0.31, 0);
    const legGeo = new THREE.BoxGeometry(0.2, 0.7, 0.2);
    legGeo.translate(0, -0.35, 0);

    this.armL = new THREE.Group();
    this.armL.position.set(-0.4, 1.5, 0);
    add(this.armL, new THREE.Mesh(armGeo, shirt));
    this.body.add(this.armL);

    this.armR = new THREE.Group();
    this.armR.position.set(0.4, 1.5, 0);
    add(this.armR, new THREE.Mesh(armGeo, shirt));
    this.body.add(this.armR);

    this.legL = new THREE.Group();
    this.legL.position.set(-0.17, 0.76, 0);
    add(this.legL, new THREE.Mesh(legGeo, pants));
    this.body.add(this.legL);

    this.legR = new THREE.Group();
    this.legR.position.set(0.17, 0.76, 0);
    add(this.legR, new THREE.Mesh(legGeo, pants));
    this.body.add(this.legR);

    this.tag = makeNameTag(this.name);
    this.tag.position.y = 2.6;
    this.group.add(this.tag);

    // Every mesh is a valid raycast target for punches/slashes.
    this.hitMeshes = [];
    this.group.traverse((o) => { if (o.isMesh) this.hitMeshes.push(o); });
  }

  _pickNewTarget() {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.random() * HOME_RADIUS;
      const x = this.home.x + Math.cos(a) * r;
      const z = this.home.z + Math.sin(a) * r;
      const h = terrainHeight(x, z);
      if (h < WATER_LEVEL + 1.2) continue;
      if (terrainSlope(x, z) > 0.6) continue;
      this.target.set(x, h, z);
      return;
    }
    this.target.copy(this.home);
  }

  reactToHit() {
    this.state = "flee";
    this.stateTimer = 2.5;
    this.hitFlash = 1;
    this.lastHitLine = HIT_LINES[Math.floor(Math.random() * HIT_LINES.length)];
    this._pickNewTarget();
    return this.lastHitLine;
  }

  distanceTo(pos) {
    return Math.hypot(pos.x - this.position.x, pos.z - this.position.z);
  }

  get canTalk() {
    return this.state !== "flee";
  }

  update(delta, playerPos, isTalking) {
    const distToPlayer = this.distanceTo(playerPos);

    // --- state machine -------------------------------------------------
    this.stateTimer -= delta;

    if (this.state === "flee") {
      if (this.stateTimer <= 0) this.state = "idle";
    } else if (isTalking || (distToPlayer < TALK_RADIUS && this.state !== "walk")) {
      this.state = "greet";
      this.stateTimer = 0.6;
    } else if (this.state === "greet" && distToPlayer > TALK_RADIUS + 1.5) {
      this.state = "idle";
      this.stateTimer = 0.5 + Math.random();
    } else if (this.stateTimer <= 0) {
      if (this.state === "walk") {
        this.state = "idle";
        this.stateTimer = 1.5 + Math.random() * 3;
      } else {
        this.state = "walk";
        this.stateTimer = 4 + Math.random() * 5;
        this._pickNewTarget();
      }
    }

    // --- movement -------------------------------------------------------
    let desiredSpeed = 0;
    let dirX = 0;
    let dirZ = 0;

    if (this.state === "walk") {
      dirX = this.target.x - this.position.x;
      dirZ = this.target.z - this.position.z;
      const d = Math.hypot(dirX, dirZ);
      if (d < 0.8) {
        this.state = "idle";
        this.stateTimer = 1.5 + Math.random() * 3;
      } else {
        dirX /= d; dirZ /= d;
        desiredSpeed = 1.5;
      }
    } else if (this.state === "flee") {
      dirX = this.position.x - playerPos.x;
      dirZ = this.position.z - playerPos.z;
      const d = Math.hypot(dirX, dirZ) || 1;
      dirX /= d; dirZ /= d;
      desiredSpeed = 3.4;
    }

    this.speed = THREE.MathUtils.damp(this.speed, desiredSpeed, 6, delta);

    if (desiredSpeed > 0) {
      const nx = this.position.x + dirX * this.speed * delta;
      const nz = this.position.z + dirZ * this.speed * delta;
      if (terrainHeight(nx, nz) > WATER_LEVEL + 0.6) {
        this.position.x = nx;
        this.position.z = nz;
      } else {
        this._pickNewTarget();
      }
      this.facing = Math.atan2(dirX, dirZ);
    } else if (this.state === "greet") {
      // Turn to face the player while talking.
      this.facing = Math.atan2(playerPos.x - this.position.x, playerPos.z - this.position.z);
    }

    this.position.y = terrainHeight(this.position.x, this.position.z);
    this.group.position.copy(this.position);

    // Shortest-path rotation toward the desired facing.
    let diff = this.facing - this.group.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.group.rotation.y += diff * Math.min(1, delta * 8);

    // --- procedural animation -------------------------------------------
    const moving = this.speed > 0.15;
    this.walkPhase += delta * (moving ? this.speed * 3.4 : 1.4);

    if (moving) {
      const swing = Math.sin(this.walkPhase) * (0.45 + this.speed * 0.08);
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.armL.rotation.x = -swing * 0.8;
      this.armR.rotation.x = swing * 0.8;
      this.body.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.07;
      this.body.rotation.z = Math.sin(this.walkPhase) * 0.03;
    } else {
      // Idle: gentle breathing plus a slow arm settle.
      const ease = Math.min(1, delta * 8);
      this.legL.rotation.x += (0 - this.legL.rotation.x) * ease;
      this.legR.rotation.x += (0 - this.legR.rotation.x) * ease;
      const idleSwing = Math.sin(this.walkPhase * 0.8) * 0.06;
      this.armL.rotation.x += (idleSwing - this.armL.rotation.x) * ease;
      this.armR.rotation.x += (-idleSwing - this.armR.rotation.x) * ease;
      this.body.position.y = Math.sin(this.walkPhase * 0.9) * 0.015;
      this.body.rotation.z *= 1 - ease;
    }

    // Head glances at the player when they are near.
    if (distToPlayer < 9) {
      const toPlayer = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
      let hd = toPlayer - this.group.rotation.y;
      hd = Math.atan2(Math.sin(hd), Math.cos(hd));
      this.head.rotation.y = THREE.MathUtils.clamp(hd, -0.9, 0.9);
    } else {
      this.head.rotation.y *= 1 - Math.min(1, delta * 4);
    }

    // Flash red briefly when hit.
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - delta * 2.5);
      const f = this.hitFlash;
      this.materials[1].color.setRGB(0.29 + f * 0.7, 0.48 - f * 0.3, 0.71 - f * 0.5);
    }

    this.tag.visible = distToPlayer < 18;
  }
}
