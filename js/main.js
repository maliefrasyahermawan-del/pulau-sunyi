import * as THREE from "three";
import { WORLD_SIZE, QUALITY, DEFAULT_QUALITY, PLAYER_RADIUS } from "./config.js";
import {
  createTerrainMesh,
  createWaterMesh,
  createMinimapBase,
  HOUSE_SPOT,
} from "./terrain.js";
import { Sky } from "./sky.js";
import { buildScenery, updateHouseLights, updateFireflies } from "./scenery.js";
import { Npc, DIALOG_LINES } from "./npc.js";
import { Golem } from "./golem.js";
import { createSwordPickup, createAxePickup, ViewModel, ImpactFx } from "./weapons.js";
import { Player } from "./player.js";
import { Audio } from "./audio.js";
import { CollisionWorld } from "./collision.js";

/* ---------------------------------------------------------------------- */
/* DOM                                                                     */
/* ---------------------------------------------------------------------- */

const $ = (id) => document.getElementById(id);

const canvas = $("game");
const loadingEl = $("loading");
const overlay = $("overlay");
const hudEl = $("hud");
const crosshair = $("crosshair");
const promptEl = $("prompt");
const promptText = $("prompt-text");
const dialogEl = $("dialog");
const dialogName = $("dialog-name");
const dialogText = $("dialog-text");
const toastEl = $("toast");
const menuTitle = $("menu-title");
const menuSub = $("menu-sub");
const btnPrimary = $("btn-primary");
const btnRespawn = $("btn-respawn");
const hudTime = $("hud-time");
const hudFps = $("hud-fps");
const hudWeapon = $("hud-weapon");
const weaponChipIcon = $("chip-weapon").firstChild;
const chipFps = $("chip-fps");
const minimapEl = $("minimap");
const bigmapEl = $("bigmap");
const bigmapCanvas = $("bigmap-canvas");

/* ---------------------------------------------------------------------- */
/* Renderer                                                                */
/* ---------------------------------------------------------------------- */

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
// ACES washes out a stylised low-poly palette; linear keeps the greens green.
renderer.toneMapping = THREE.LinearToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 700);
scene.fog = new THREE.Fog(0xbfe0f2, 60, 190);

/* ---------------------------------------------------------------------- */
/* World construction                                                      */
/* ---------------------------------------------------------------------- */

// Yield once so the loading screen paints before the (synchronous) world build.
// A plain timer rather than rAF, which never fires in a backgrounded tab.
await new Promise((r) => setTimeout(r, 40));

const terrainMesh = createTerrainMesh();
scene.add(terrainMesh);

const waterMesh = createWaterMesh();
scene.add(waterMesh);

const sky = new Sky(scene);
const scenery = buildScenery(scene);
const npc = new Npc(scene);
const golem = new Golem(scene);
const swordPickup = createSwordPickup(scene);
const axePickup = createAxePickup(scene);

const viewModel = new ViewModel();
const impacts = new ImpactFx(scene);
const player = new Player();
const audio = new Audio();

npc.hitMeshes.forEach((m) => { m.userData.isNpc = true; });
golem.hitMeshes.forEach((m) => { m.userData.isGolem = true; });

function pickupMeshes(pickup) {
  const meshes = [];
  pickup.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  return meshes;
}

const hittable = [
  terrainMesh,
  ...scenery.hittable,
  ...npc.hitMeshes,
  ...golem.hitMeshes,
  ...pickupMeshes(swordPickup),
  ...pickupMeshes(axePickup),
];

// Static world collision: house walls (with a door-shaped gap) + tree/rock trunks.
const collisionWorld = new CollisionWorld();
scenery.colliders.circles.forEach((c) => collisionWorld.addCircle(c.x, c.z, c.r));
scenery.colliders.rects.forEach((r) => collisionWorld.addRect(r));

const minimapBase = createMinimapBase(180);

loadingEl.hidden = true;
overlay.hidden = false;

/* ---------------------------------------------------------------------- */
/* Settings                                                                */
/* ---------------------------------------------------------------------- */

const settings = {
  quality: DEFAULT_QUALITY,
  renderScale: 1,
  adaptive: true,
  shadows: true,
  grass: true,
  showFps: true,
  fov: 75,
  sensitivity: 0.0022,
  invertY: false,
  volume: 0.6,
  musicVolume: 0.5,
  musicEnabled: true,
};

let adaptiveScale = 1; // extra multiplier the auto-resolution applies

function basePixelRatio() {
  return Math.min(window.devicePixelRatio, QUALITY[settings.quality].maxPR);
}

function applyResolution() {
  const q = QUALITY[settings.quality];
  const ratio = basePixelRatio() * q.scale * settings.renderScale * adaptiveScale;
  renderer.setPixelRatio(THREE.MathUtils.clamp(ratio, 0.35, 3));
}

function refreshMaterials() {
  scene.traverse((o) => {
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => { m.needsUpdate = true; });
    }
  });
}

function applyQuality() {
  const q = QUALITY[settings.quality];

  const shadowsOn = settings.shadows && q.shadows;
  if (renderer.shadowMap.enabled !== shadowsOn) {
    renderer.shadowMap.enabled = shadowsOn;
    refreshMaterials();
  }
  sky.setShadowQuality(shadowsOn, q.shadowSize);

  const grassCount = settings.grass ? Math.min(q.grass, scenery.grass.userData.maxCount) : 0;
  scenery.grass.count = grassCount;
  scenery.grass.visible = grassCount > 0;
  scenery.flowers.visible = settings.grass && q.grass > 0;
  scenery.fireflies.visible = q.fireflies;

  scene.fog.far = q.fogFar;
  scene.fog.near = q.fogFar * 0.35;
  camera.far = q.fogFar + 420;
  camera.updateProjectionMatrix();

  adaptiveScale = 1;
  applyResolution();

  document.querySelectorAll("[data-quality]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.quality === settings.quality);
  });
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  viewModel.setAspect(w / h);
  renderer.setSize(w, h);
  applyResolution();
}
window.addEventListener("resize", resize);

/* ---------------------------------------------------------------------- */
/* Menu + settings UI                                                      */
/* ---------------------------------------------------------------------- */

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("is-active"));
    document.querySelectorAll(".pane").forEach((p) => p.classList.remove("is-active"));
    tab.classList.add("is-active");
    document.querySelector(`[data-pane="${tab.dataset.tab}"]`).classList.add("is-active");
  });
});

document.querySelectorAll("[data-quality]").forEach((btn) => {
  btn.addEventListener("click", () => {
    settings.quality = btn.dataset.quality;
    applyQuality();
  });
});

function bindRange(id, valueId, format, onChange) {
  const el = $(id);
  const out = $(valueId);
  const update = () => {
    const v = parseFloat(el.value);
    out.textContent = format(v);
    onChange(v);
  };
  el.addEventListener("input", update);
  update();
}

bindRange("opt-fov", "val-fov", (v) => `${v}°`, (v) => {
  settings.fov = v;
  camera.fov = v;
  camera.updateProjectionMatrix();
});

bindRange("opt-render", "val-render", (v) => `${Math.round(v * 100)}%`, (v) => {
  settings.renderScale = v;
  applyResolution();
});

bindRange("opt-sens", "val-sens", (v) => v.toFixed(1), (v) => {
  settings.sensitivity = v * 0.001;
});

bindRange("opt-vol", "val-vol", (v) => `${Math.round(v * 100)}%`, (v) => {
  settings.volume = v;
  audio.setVolume(v);
});

bindRange("opt-music", "val-music", (v) => `${Math.round(v * 100)}%`, (v) => {
  settings.musicVolume = v;
  audio.setMusicVolume(v);
});

function bindCheck(id, onChange) {
  const el = $(id);
  el.addEventListener("change", () => onChange(el.checked));
}

bindCheck("opt-adaptive", (v) => { settings.adaptive = v; if (!v) { adaptiveScale = 1; applyResolution(); } });
bindCheck("opt-shadows", (v) => { settings.shadows = v; applyQuality(); });
bindCheck("opt-grass", (v) => { settings.grass = v; applyQuality(); });
bindCheck("opt-fps", (v) => { settings.showFps = v; chipFps.hidden = !v; });
bindCheck("opt-invert", (v) => { settings.invertY = v; });
bindCheck("opt-music-on", (v) => { settings.musicEnabled = v; audio.setMusicEnabled(v); });

/* ---------------------------------------------------------------------- */
/* Pointer lock + game state                                               */
/* ---------------------------------------------------------------------- */

let isLocked = false;
let hasStarted = false;
let mapOpen = false;

function requestLock() {
  audio.init();
  audio.setVolume(settings.volume);
  audio.setMusicVolume(settings.musicVolume);
  audio.setMusicEnabled(settings.musicEnabled);
  audio.startMusic();
  canvas.requestPointerLock();
}

btnPrimary.addEventListener("click", requestLock);
btnRespawn.addEventListener("click", () => {
  player.respawn();
  requestLock();
});
canvas.addEventListener("click", () => { if (!isLocked) requestLock(); });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

document.addEventListener("pointerlockchange", () => {
  isLocked = document.pointerLockElement === canvas;

  hudEl.classList.toggle("is-visible", isLocked);
  crosshair.classList.toggle("is-visible", isLocked);

  if (isLocked) {
    hasStarted = true;
    overlay.hidden = true;
  } else {
    player.clearKeys();
    closeDialog();
    mapOpen = false;
    bigmapEl.hidden = true;
    overlay.hidden = false;
    menuTitle.textContent = hasStarted ? "DIJEDA" : "PULAU SUNYI";
    menuSub.textContent = hasStarted
      ? "Ambil napas sebentar. Semua pengaturan bisa diubah di sini."
      : "Open world kecil yang ringan — satu pulau, satu rumah, satu penghuni.";
    btnPrimary.textContent = hasStarted ? "LANJUTKAN" : "MULAI";
    btnRespawn.hidden = !hasStarted;
  }
});

/* ---------------------------------------------------------------------- */
/* Input                                                                   */
/* ---------------------------------------------------------------------- */

let lookDeltaX = 0;
let lookDeltaY = 0;

document.addEventListener("mousemove", (e) => {
  if (!isLocked || mapOpen) return;
  const dy = settings.invertY ? -e.movementY : e.movementY;
  player.look(e.movementX, dy, settings.sensitivity);
  lookDeltaX += e.movementX * settings.sensitivity;
  lookDeltaY += dy * settings.sensitivity;
});

window.addEventListener("mousedown", (e) => {
  if (!isLocked || mapOpen) return;
  if (dialogOpen) { if (e.button === 0) advanceDialog(); return; }
  if (e.button === 0) attack();
  else if (e.button === 2) throwAxe();
});

window.addEventListener("keydown", (e) => {
  if (e.code === "KeyF" && isLocked) {
    mapOpen = !mapOpen;
    bigmapEl.hidden = !mapOpen;
    return;
  }
  if (e.code === "KeyE" && isLocked) {
    e.preventDefault();
    interact();
    return;
  }
  if (e.code === "KeyG" && isLocked) {
    e.preventDefault();
    dropCurrentWeapon();
    return;
  }
  if (!isLocked) return;
  player.handleKey(e.code, true);
  if (e.code === "Space") e.preventDefault();
});

window.addEventListener("keyup", (e) => player.handleKey(e.code, false));
window.addEventListener("blur", () => player.clearKeys());

/* ---------------------------------------------------------------------- */
/* Toast + dialog                                                          */
/* ---------------------------------------------------------------------- */

let toastTimer = 0;
function showToast(text, seconds = 2.6) {
  toastEl.textContent = text;
  toastEl.classList.add("is-visible");
  toastTimer = seconds;
}

let dialogOpen = false;
let dialogIndex = 0;

function openDialog() {
  dialogOpen = true;
  dialogIndex = 0;
  dialogName.textContent = npc.name;
  dialogText.textContent = DIALOG_LINES[0];
  dialogEl.classList.add("is-visible");
  audio.talk();
}

function advanceDialog() {
  dialogIndex++;
  if (dialogIndex >= DIALOG_LINES.length) {
    closeDialog();
    return;
  }
  dialogText.textContent = DIALOG_LINES[dialogIndex];
  audio.talk();
}

function closeDialog() {
  dialogOpen = false;
  dialogEl.classList.remove("is-visible");
}

/* ---------------------------------------------------------------------- */
/* Weapons: equip / drop / throw                                           */
/* ---------------------------------------------------------------------- */

const WEAPON_LABELS = { fist: "Tangan Kosong", sword: "Pedang Tua", axe: "Kapak" };
const WEAPON_ICONS = { fist: "✊ ", sword: "🗡 ", axe: "🪓 " };

function setWeaponHud(type) {
  hudWeapon.textContent = WEAPON_LABELS[type];
  weaponChipIcon.textContent = WEAPON_ICONS[type];
}

let heldPickup = null; // the WeaponPickup currently equipped, or null when barehanded

function dropCurrentWeapon() {
  if (!heldPickup) return;
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const dropPos = player.position.clone().addScaledVector(dir, 0.9);
  dropPos.y -= 0.25;
  const vel = new THREE.Vector3(
    dir.x * 2.4 + player.velocity.x,
    2.8,
    dir.z * 2.4 + player.velocity.z
  );
  heldPickup.release(dropPos, vel);
  heldPickup = null;
  viewModel.unequip();
  setWeaponHud("fist");
  audio.itemDrop();
  showToast("Senjata dilepaskan — akan muncul lagi di tempat lain sebentar lagi.", 2.8);
}

function throwAxe() {
  if (viewModel.weapon !== "axe") return;
  if (!viewModel.startThrow()) return;
  audio.itemThrow();
}

function releaseAxeAsProjectile() {
  camera.updateMatrixWorld();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const origin = camera.position.clone().addScaledVector(dir, 0.55);
  const THROW_SPEED = 25;
  const vel = dir.clone().multiplyScalar(THROW_SPEED);
  vel.y += 2.2;
  axePickup.release(origin, vel);
  heldPickup = null;
  setWeaponHud("fist");
}

/* ---------------------------------------------------------------------- */
/* Interaction + combat                                                    */
/* ---------------------------------------------------------------------- */

const PICKUP_REACH = 3.0;
const GOLEM_PEACE_RANGE = 6.5;
const DOOR_REACH = 2.8;

function currentInteraction() {
  if (viewModel.weapon === "fist") {
    if (swordPickup.state === "available" && swordPickup.distanceTo(player.position) < PICKUP_REACH) {
      return { kind: "sword", label: "Ambil Pedang Tua" };
    }
    if (axePickup.state === "available" && axePickup.distanceTo(player.position) < PICKUP_REACH) {
      return { kind: "axe", label: "Ambil Kapak" };
    }
  }
  if (golem.isHostile && golem.distanceTo(player.position) < GOLEM_PEACE_RANGE) {
    return { kind: "golem-peace", label: `Minta Damai kepada ${golem.name}` };
  }
  const door = scenery.house.userData.door;
  if (door.worldPos.distanceTo(player.position) < DOOR_REACH) {
    return { kind: "door", label: door.state.targetOpen > 0.5 ? "Tutup Pintu" : "Buka Pintu" };
  }
  if (npc.distanceTo(player.position) < 4.5 && npc.canTalk) {
    return { kind: "npc", label: `Bicara dengan ${npc.name}` };
  }
  return null;
}

function interact() {
  if (dialogOpen) { advanceDialog(); return; }
  const act = currentInteraction();
  if (!act) return;

  if (act.kind === "sword") {
    swordPickup.take();
    heldPickup = swordPickup;
    viewModel.equip("sword");
    audio.pickup();
    setWeaponHud("sword");
    showToast("Pedang Tua didapat — klik kiri mengayun, G melepaskan.", 3.4);
  } else if (act.kind === "axe") {
    axePickup.take();
    heldPickup = axePickup;
    viewModel.equip("axe");
    audio.pickup();
    setWeaponHud("axe");
    showToast("Kapak didapat — klik kiri mengayun, klik kanan melempar, G melepaskan.", 3.6);
  } else if (act.kind === "npc") {
    openDialog();
  } else if (act.kind === "golem-peace") {
    if (golem.requestPeace()) {
      audio.peaceAccepted();
      showToast(`${golem.name} tenang kembali. Damai.`, 3);
    }
  } else if (act.kind === "door") {
    const door = scenery.house.userData.door;
    door.toggle();
    if (door.state.targetOpen > 0.5) audio.doorOpen();
    else audio.doorClose();
  }
}

const raycaster = new THREE.Raycaster();

function attack() {
  if (!viewModel.startAttack()) return;
  if (viewModel.weapon === "sword") audio.slashWhoosh();
  else if (viewModel.weapon === "axe") audio.chopWhoosh();
  else audio.punchWhoosh();
}

function playHitSound(kind) {
  if (kind === "slash") audio.slashHit();
  else if (kind === "chop" || kind === "axe") audio.chopHit();
  else audio.punchHit();
}

const IMPACT_COLORS = { punch: 0xfff3c4, slash: 0xdff1ff, chop: 0xdff1ff, axe: 0xdff1ff };

function applyGolemDamage(kind, point) {
  const wasHostileBefore = golem.isHostile;
  const result = golem.takeDamage(kind);
  impacts.spawn(point, 0xd9d4c4);
  audio.rockHit();

  if (result.justDefeated) {
    audio.golemDefeated();
    showToast(`${golem.name} tumbang! Akan bangkit lagi setelah beberapa saat...`, 3.6);
  } else if (!wasHostileBefore) {
    audio.golemRoar();
    showToast(`${golem.name} marah! Tekan E untuk minta damai.`, 3.4);
  }
}

function applyNpcHit(point) {
  const line = npc.reactToHit();
  closeDialog();
  showToast(`${npc.name}: "${line}"`, 2.4);
  impacts.spawn(point, 0xff8f6b);
}

/** Melee (punch/slash/chop) — a short raycast from the camera. */
function resolveMeleeHit(kind) {
  camera.updateMatrixWorld();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  raycaster.set(camera.position, dir);
  raycaster.near = 0;
  raycaster.far = viewModel.reach;

  const hits = raycaster.intersectObjects(hittable, false);
  if (hits.length === 0) return;

  const hit = hits[0];
  if (hit.object.userData.isNpc) {
    applyNpcHit(hit.point);
    playHitSound(kind);
  } else if (hit.object.userData.isGolem) {
    applyGolemDamage(kind, hit.point);
  } else {
    impacts.spawn(hit.point, IMPACT_COLORS[kind] ?? 0xfff3c4);
    playHitSound(kind);
  }
}

/** The axe mid-flight passing near the golem or NPC. */
function flyingWeaponHitTest(pos) {
  if (!golem.isDefeated) {
    const dy = Math.abs(pos.y - (golem.position.y + 2.3));
    if (dy < 2.4 && Math.hypot(pos.x - golem.position.x, pos.z - golem.position.z) < 2.1) {
      return { type: "golem", point: pos.clone() };
    }
  }
  if (npc.canTalk) {
    const dy = Math.abs(pos.y - (npc.position.y + 1.1));
    if (dy < 1.6 && Math.hypot(pos.x - npc.position.x, pos.z - npc.position.z) < 1.0) {
      return { type: "npc", point: pos.clone() };
    }
  }
  return null;
}

/** Fired by the ViewModel at the moment a swing/throw connects or releases. */
function handleWeaponAction(kind) {
  if (kind === "throw") releaseAxeAsProjectile();
  else resolveMeleeHit(kind);
}

/* ---------------------------------------------------------------------- */
/* Collision                                                               */
/* ---------------------------------------------------------------------- */

const _collisionPos2 = new THREE.Vector3();

function resolvePlayerCollision() {
  _collisionPos2.set(player.position.x, 0, player.position.z);
  collisionWorld.resolve(_collisionPos2, PLAYER_RADIUS, player.velocity);
  player.position.x = _collisionPos2.x;
  player.position.z = _collisionPos2.z;
}

/* ---------------------------------------------------------------------- */
/* Minimap                                                                 */
/* ---------------------------------------------------------------------- */

minimapEl.width = 300;
minimapEl.height = 300;
const mmCtx = minimapEl.getContext("2d");
bigmapCanvas.width = 700;
bigmapCanvas.height = 700;
const bmCtx = bigmapCanvas.getContext("2d");

function worldToMap(x, z, size) {
  return [(x / WORLD_SIZE + 0.5) * size, (z / WORLD_SIZE + 0.5) * size];
}

function drawMarker(ctx, x, z, size, color, radius) {
  const [mx, mz] = worldToMap(x, z, size);
  ctx.beginPath();
  ctx.arc(mx, mz, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = radius * 0.4;
  ctx.strokeStyle = "rgba(0,0,0,0.6)";
  ctx.stroke();
}

function drawPlayerArrow(ctx, size, scale) {
  const [px, pz] = worldToMap(player.position.x, player.position.z, size);
  ctx.save();
  ctx.translate(px, pz);
  ctx.rotate(player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -9 * scale);
  ctx.lineTo(6 * scale, 6 * scale);
  ctx.lineTo(0, 3 * scale);
  ctx.lineTo(-6 * scale, 6 * scale);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 1.6 * scale;
  ctx.strokeStyle = "#12160f";
  ctx.stroke();
  ctx.restore();
}

function drawMap(ctx, size, scale) {
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(minimapBase, 0, 0, size, size);
  drawMarker(ctx, HOUSE_SPOT.x, HOUSE_SPOT.z, size, "#e8b04b", 4.5 * scale);
  drawMarker(ctx, npc.position.x, npc.position.z, size, "#5fc9f0", 3.5 * scale);
  if (swordPickup.state === "available") {
    drawMarker(ctx, swordPickup.position.x, swordPickup.position.z, size, "#dff1ff", 3.5 * scale);
  }
  if (axePickup.state === "available") {
    drawMarker(ctx, axePickup.position.x, axePickup.position.z, size, "#ffb070", 3.5 * scale);
  }
  drawMarker(
    ctx, golem.position.x, golem.position.z, size,
    golem.isHostile ? "#ff5a3c" : golem.isDefeated ? "#666666" : "#8a7a5a",
    4.2 * scale
  );
  drawPlayerArrow(ctx, size, scale);
}

/* ---------------------------------------------------------------------- */
/* Main loop                                                               */
/* ---------------------------------------------------------------------- */

const FIXED_DT = 1 / 120;
const clock = new THREE.Clock();
let accumulator = 0;
let elapsed = 0;

let fpsEma = 60;
let adaptiveTimer = 0;
let golemStepAccumulator = 0;
let hasBeenSlammed = false;

// Camera shake: a golem slam nudges the view without needing a player HP system.
let shakeAmount = 0;
function addShake(amount) { shakeAmount = Math.max(shakeAmount, amount); }
function applyShake(delta) {
  shakeAmount *= Math.exp(-delta * 12);
  if (shakeAmount < 0.0008) { shakeAmount = 0; return; }
  camera.position.x += (Math.random() - 0.5) * shakeAmount;
  camera.position.y += (Math.random() - 0.5) * shakeAmount;
  camera.position.z += (Math.random() - 0.5) * shakeAmount;
}

resize();
applyQuality();

// Handy for tinkering from the browser console (e.g. __game.player.position).
window.__game = {
  scene, camera, renderer, player, npc, golem, swordPickup, axePickup, viewModel, sky,
  scenery, collisionWorld, audio, settings, interact, attack, throwAxe, dropCurrentWeapon,
  resolveMeleeHit, showToast,
};

function frame() {
  requestAnimationFrame(frame);

  const rawDelta = clock.getDelta();
  const delta = Math.min(rawDelta, 0.1);
  elapsed += delta;

  fpsEma += ((1 / Math.max(rawDelta, 1e-4)) - fpsEma) * 0.06;

  // --- fixed-step physics ------------------------------------------------
  accumulator += delta;
  let steps = 0;
  const frozen = !isLocked || mapOpen;
  while (accumulator >= FIXED_DT && steps < 8) {
    player.step(FIXED_DT, frozen);
    resolvePlayerCollision();
    accumulator -= FIXED_DT;
    steps++;
    if (player.justStepped) audio.step();
    if (player.justJumped) audio.jump();
    if (player.justLanded) audio.land();
  }
  if (steps === 8) accumulator = 0; // never spiral on a long stall

  player.applyTo(camera);

  // --- world -------------------------------------------------------------
  sky.update(delta, player.position);
  updateHouseLights(scenery.house, sky.dayFactor);
  scenery.house.userData.door.update(delta);
  if (scenery.fireflies.visible) updateFireflies(scenery.fireflies, elapsed, sky.dayFactor);

  swordPickup.update(delta);
  const axeHit = axePickup.update(delta, flyingWeaponHitTest);
  if (axeHit) {
    if (axeHit.type === "golem") applyGolemDamage("axe", axeHit.point);
    else if (axeHit.type === "npc") applyNpcHit(axeHit.point);
  }
  if (swordPickup.justRelocated || axePickup.justRelocated) {
    audio.itemRespawn();
  }

  npc.update(delta, player.position, dialogOpen);
  golem.update(delta, player.position);
  impacts.update(delta);

  if (golem.justRespawned) {
    audio.golemRise();
    showToast(`${golem.name} bangkit lagi dari reruntuhan batu!`, 3.4);
  }

  // The golem swung and connected. The player has no HP system yet, so this
  // is pure feedback: a slam sound, a screen kick, and a shove away from it.
  if (golem.justAttacked) {
    audio.golemSlam();
    addShake(0.16);
    const dx = player.position.x - golem.position.x;
    const dz = player.position.z - golem.position.z;
    const d = Math.hypot(dx, dz) || 1;
    const KNOCKBACK = 7;
    player.velocity.x += (dx / d) * KNOCKBACK;
    player.velocity.z += (dz / d) * KNOCKBACK;

    if (!hasBeenSlammed) {
      hasBeenSlammed = true;
      showToast("Terpukul! (kamu belum punya health — cuma terdorong)", 3.2);
    }
  }
  if (golem.state === "aggro" && golem.speed > 0.2) {
    golemStepAccumulator += golem.speed * delta;
    if (golemStepAccumulator > 1.6) {
      golemStepAccumulator = 0;
      audio.golemStep();
    }
  }

  const waterShader = waterMesh.material.userData.shader;
  if (waterShader) waterShader.uniforms.uTime.value = elapsed;
  const grassShader = scenery.grass.material.userData.shader;
  if (grassShader) grassShader.uniforms.uTime.value = elapsed;

  // --- view model --------------------------------------------------------
  viewModel.update(
    delta,
    {
      moving: player.isMoving && player.onGround,
      speed: player.horizontalSpeed,
      lookDeltaX,
      lookDeltaY,
      dayFactor: sky.dayFactor,
    },
    handleWeaponAction
  );
  lookDeltaX = 0;
  lookDeltaY = 0;

  // --- HUD ---------------------------------------------------------------
  hudTime.textContent = sky.clockText;
  if (settings.showFps) hudFps.textContent = Math.round(fpsEma);

  if (isLocked && !dialogOpen && !mapOpen) {
    const act = currentInteraction();
    if (act) {
      promptText.textContent = act.label;
      promptEl.classList.add("is-visible");
    } else {
      promptEl.classList.remove("is-visible");
    }
  } else {
    promptEl.classList.remove("is-visible");
  }

  // Walking away ends the conversation.
  if (dialogOpen && npc.distanceTo(player.position) > 7) closeDialog();

  if (toastTimer > 0) {
    toastTimer -= delta;
    if (toastTimer <= 0) toastEl.classList.remove("is-visible");
  }

  drawMap(mmCtx, minimapEl.width, 2);
  if (mapOpen) drawMap(bmCtx, bigmapCanvas.width, 4);

  // --- adaptive resolution ----------------------------------------------
  if (settings.adaptive && isLocked) {
    adaptiveTimer += delta;
    if (adaptiveTimer > 1.2) {
      adaptiveTimer = 0;
      if (fpsEma < 48 && adaptiveScale > 0.55) {
        adaptiveScale = Math.max(0.55, adaptiveScale - 0.1);
        applyResolution();
      } else if (fpsEma > 58 && adaptiveScale < 1) {
        adaptiveScale = Math.min(1, adaptiveScale + 0.05);
        applyResolution();
      }
    }
  }

  applyShake(delta);

  // --- render ------------------------------------------------------------
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(viewModel.scene, viewModel.camera);
}

frame();
