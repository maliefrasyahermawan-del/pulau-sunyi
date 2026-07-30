// Tuning constants shared across modules.

export const WORLD_SIZE = 200;      // size of the terrain plane
export const ISLAND_RADIUS = 78;    // land ends here, water beyond
export const SEGMENTS = 168;        // terrain resolution
export const HEIGHT_SCALE = 16;
export const WATER_LEVEL = -2;

export const EYE_HEIGHT = 1.7;
export const PLAYER_RADIUS = 0.38;
export const GRAVITY = -26;
export const JUMP_SPEED = 8.4;
export const WALK_SPEED = 5.6;
export const SPRINT_SPEED = 9.8;
export const ACCEL = 55;            // ground acceleration
export const AIR_ACCEL = 12;
export const FRICTION = 11;

export const DAY_LENGTH_SECONDS = 300;
export const MAX_GRASS = 24000;     // built once; quality only changes draw count

// Quality presets. `scale` multiplies device pixel ratio (capped by maxPR).
export const QUALITY = {
  rendah: {
    label: "Rendah",
    scale: 0.6, maxPR: 1, shadows: false, shadowSize: 512,
    grass: 0, fogFar: 110, fireflies: false,
  },
  sedang: {
    label: "Sedang",
    scale: 0.8, maxPR: 1.25, shadows: true, shadowSize: 1024,
    grass: 8000, fogFar: 150, fireflies: true,
  },
  tinggi: {
    label: "Tinggi",
    scale: 1, maxPR: 1.5, shadows: true, shadowSize: 2048,
    grass: 16000, fogFar: 190, fireflies: true,
  },
  ultra: {
    label: "Ultra",
    scale: 1, maxPR: 2, shadows: true, shadowSize: 4096,
    grass: MAX_GRASS, fogFar: 230, fireflies: true,
  },
};

export const DEFAULT_QUALITY = "tinggi";
