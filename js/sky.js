import * as THREE from "three";
import { DAY_LENGTH_SECONDS } from "./config.js";

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uDayFactor;

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.72));

    float sun = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sun, 400.0) * 6.0;              // the disc itself
    col += uSunColor * pow(sun, 10.0) * 0.35 * uDayFactor; // soft halo

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Sky dome, star field, sun/moon lights and the day-night driver.
 * Everything that changes with time of day lives here.
 */
export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.time = 0.26; // just after sunrise

    this.uniforms = {
      uZenith: { value: new THREE.Color(0x3b7fd4) },
      uHorizon: { value: new THREE.Color(0xbfe0f2) },
      uSunColor: { value: new THREE.Color(0xfff2cc) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uDayFactor: { value: 1 },
    };

    const domeGeo = new THREE.SphereGeometry(1, 32, 20);
    const domeMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(domeGeo, domeMat);
    this.dome.scale.setScalar(600);
    this.dome.renderOrder = -1000;
    scene.add(this.dome);

    this.stars = this._createStars();
    scene.add(this.stars);

    // Intensities are scaled by ~PI: since r155 three.js no longer applies the
    // legacy PI factor, so "1.0" is roughly a third as bright as it used to be.
    this.hemi = new THREE.HemisphereLight(0xbfe4ff, 0x4a4433, 1.9);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff3d6, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    const cam = this.sun.shadow.camera;
    cam.near = 1;
    cam.far = 260;
    cam.left = -46;
    cam.right = 46;
    cam.top = 46;
    cam.bottom = -46;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.fillLight = new THREE.DirectionalLight(0x91b5ff, 0.4);
    scene.add(this.fillLight);

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.dayFactor = 1;
  }

  _createStars() {
    const count = 900;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Upper hemisphere only — nothing below the horizon is visible anyway.
      const u = Math.random();
      const v = Math.random() * 0.85 + 0.15;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(v);
      const r = 540;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2.4,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    const points = new THREE.Points(geo, mat);
    points.renderOrder = -999;
    return points;
  }

  setShadowQuality(enabled, size) {
    this.sun.castShadow = enabled;
    if (this.sun.shadow.mapSize.width !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
  }

  update(delta, playerPos) {
    this.time = (this.time + delta / DAY_LENGTH_SECONDS) % 1;

    const angle = (this.time - 0.25) * Math.PI * 2;
    this.sunDir.set(Math.cos(angle), Math.sin(angle), 0.32).normalize();

    // 0 at deep night, 1 at midday.
    const day = THREE.MathUtils.clamp((this.sunDir.y + 0.18) / 0.5, 0, 1);
    this.dayFactor = day;
    // Warm the light near the horizon for sunrise/sunset.
    const golden = 1 - Math.abs(this.sunDir.y) / 0.35;
    const goldenT = THREE.MathUtils.clamp(golden, 0, 1) * day;

    this.sun.position.copy(this.sunDir).multiplyScalar(120).add(playerPos);
    this.sun.target.position.copy(playerPos);
    this.sun.intensity = THREE.MathUtils.lerp(0.08, 3.5, day);
    this.sun.color.setHSL(
      THREE.MathUtils.lerp(0.13, 0.06, goldenT),
      THREE.MathUtils.lerp(0.25, 0.7, goldenT),
      0.62
    );

    this.fillLight.position.copy(this.sunDir).multiplyScalar(-100).add(playerPos);
    this.fillLight.intensity = THREE.MathUtils.lerp(0.7, 0.32, day);

    this.hemi.intensity = THREE.MathUtils.lerp(0.55, 2.0, day);
    this.hemi.color.setHSL(0.58, 0.6, THREE.MathUtils.lerp(0.25, 0.72, day));
    this.hemi.groundColor.setHSL(0.1, 0.3, THREE.MathUtils.lerp(0.06, 0.28, day));

    // Sky gradient: night blue -> golden horizon -> day blue.
    const zenith = new THREE.Color(0x05070f).lerp(new THREE.Color(0x3b7fd4), day);
    const horizon = new THREE.Color(0x0b1024)
      .lerp(new THREE.Color(0xbfe0f2), day)
      .lerp(new THREE.Color(0xff9c52), goldenT * 0.75);

    this.uniforms.uZenith.value.copy(zenith);
    this.uniforms.uHorizon.value.copy(horizon);
    this.uniforms.uSunDir.value.copy(this.sunDir);
    this.uniforms.uSunColor.value.copy(this.sun.color);
    this.uniforms.uDayFactor.value = day;

    this.stars.material.opacity = Math.pow(1 - day, 2.2);
    this.stars.rotation.y += delta * 0.004;

    this.dome.position.copy(playerPos);
    this.stars.position.copy(playerPos);

    if (this.scene.fog) this.scene.fog.color.copy(horizon);
  }

  /** "HH:MM" for the HUD. */
  get clockText() {
    const total = Math.floor(this.time * 24 * 60);
    const hh = String(Math.floor(total / 60) % 24).padStart(2, "0");
    const mm = String(total % 60).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  get isNight() {
    return this.dayFactor < 0.25;
  }
}
