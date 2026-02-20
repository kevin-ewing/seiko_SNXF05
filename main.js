import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.161.0/build/three.module.js";
import { OrbitControls } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/loaders/RGBELoader.js";
import { DRACOLoader } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/postprocessing/RenderPass.js";
import { SMAAPass } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/postprocessing/SMAAPass.js";
import { OutputPass } from "https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/postprocessing/OutputPass.js";
import { gsap } from "https://esm.sh/gsap@3.12.5";

const MODEL_URL = "./assets/seiko_SNXF05.glb";
// Add one or more local HDR paths here when you place files in assets/.
const OPTIONAL_HDR_CANDIDATES = [];
const HINT_IDLE_MS = 15000;
const GLASS_MATERIAL_NAME = "GLASS REPLACEMENT";
const GLASS_MATERIAL_KEY = GLASS_MATERIAL_NAME.trim().toLowerCase();
const GLASS_ENV_INTENSITY_MULTIPLIER = 0.95;
const ENV_REFLECTION_ROTATION = new THREE.Euler(-0.32, -0.9, 0, "XYZ");
const WATCH_HAND_NAMES = ["HOUR_HAND", "MINUTE_HAND", "SECOND_HAND"];
const WATCH_HAND_AXIS_LOCAL = new THREE.Vector3(0, 1, 0);
const WATCH_HAND_DIRECTION = -1;
const SECOND_HAND_STEPS_PER_SECOND = 6;
const DAY_NODE_NAME = "DAY";
const DATE_NODE_NAME = "DATE";
const DAY_ABBREVIATION_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const CALENDAR_TEXTURE_WIDTH = 2048;
const CALENDAR_TEXTURE_HEIGHT = 1024;
const CALENDAR_BACKGROUND_COLOR = "#f7f7f2";
const CALENDAR_TEXT_COLOR = "#111111";
const DAY_FONT_STRETCH_X = 1.34;
const DATE_FONT_STRETCH_X = 1.92;
const DAY_FONT_SIZE_RATIO = 0.640625;
const DATE_FONT_SIZE_RATIO = 0.7421875;
const CALENDAR_TEXT_OFFSET_Y_PX = 15;
const DAY_FONT_WEIGHT = 600;
const DATE_FONT_WEIGHT = 600;
const DAY_FONT_FAMILY = "Arial, Helvetica, sans-serif";
const DATE_FONT_FAMILY = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const WATCH_HAND_OFFSETS = {
  HOUR_HAND: 0,
  MINUTE_HAND: 0,
  SECOND_HAND: 0,
};
const MIN_ZOOM_MULTIPLIER = 1.6;
const MAX_ZOOM_DISTANCE = 30;

const dom = {
  canvas: document.getElementById("viewer-canvas"),
  loadingOverlay: document.getElementById("loading-overlay"),
  loadingLogoFill: document.getElementById("loading-logo-fill"),
  progressText: document.getElementById("progress-text"),
  hintText: document.getElementById("hint-text"),
};

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.02, 50);
const clock = new THREE.Clock();

const renderer = new THREE.WebGLRenderer({
  canvas: dom.canvas,
  antialias: false,
  powerPreference: "high-performance",
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.physicallyCorrectLights = true;
renderer.setClearColor(0xffffff, 1);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setPixelRatio(1);
scene.background = new THREE.Color(0xffffff);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.rotateSpeed = 0.8;
controls.zoomSpeed = 0.95;
controls.enablePan = false;
controls.minDistance = 0.45;
controls.maxDistance = MAX_ZOOM_DISTANCE;
controls.autoRotate = false;
controls.autoRotateSpeed = 0;

camera.position.set(0, 2.6, 0);
controls.target.set(0, 0, 0);
controls.update();

const state = {
  model: null,
  homePosition: new THREE.Vector3().copy(camera.position),
  homeTarget: new THREE.Vector3().copy(controls.target),
  pmremGenerator: new THREE.PMREMGenerator(renderer),
  environmentRT: null,
  composer: null,
  smaaPass: null,
  dynamicDpr: 1,
  targetDpr: 1.5,
  minDpr: 0.85,
  tierLabel: "Auto",
  envIntensity: 0.85,
  perfSampleSeconds: 1.8,
  perfTime: 0,
  perfFrames: 0,
  loaded: false,
  lastMotionAt: performance.now(),
  hintVisible: false,
  glassMaterialCache: new Map(),
  watchHands: new Map(),
  handRotationScratch: new THREE.Quaternion(),
  calendarDisplays: new Map(),
  calendarStamp: "",
};

const qualityProfiles = {
  Ultra: {
    targetDpr: Math.min(window.devicePixelRatio, 2),
    minDpr: 1,
    exposure: 0.96,
    envIntensity: 0.95,
  },
  Balanced: {
    targetDpr: Math.min(window.devicePixelRatio, 1.6),
    minDpr: 0.8,
    exposure: 0.9,
    envIntensity: 0.85,
  },
  Efficient: {
    targetDpr: Math.min(window.devicePixelRatio, 1.25),
    minDpr: 0.7,
    exposure: 0.85,
    envIntensity: 0.72,
  },
};

scene.add(new THREE.HemisphereLight(0xffffff, 0x1b2c3f, 0.2));
addStudioLights();
applyRoomEnvironment();

buildPostFX();
await detectQualityTier();
setupInactivityHint();

const [environmentStatus, modelStatus] = await Promise.allSettled([loadHdrEnvironment(), loadModel()]);
if (environmentStatus.status === "rejected") {
  console.warn("HDR environment fallback active:", environmentStatus.reason);
}

if (modelStatus.status === "rejected") {
  const reason = modelStatus.reason instanceof Error ? modelStatus.reason.message : String(modelStatus.reason);
  failLoading(`Model load failed: ${reason}`);
  console.error("Model load failed:", modelStatus.reason);
  animate();
} else {
  showExperience();
  animate();
}

function addStudioLights() {
  const key = new THREE.DirectionalLight(0xffffff, 1.0);
  key.position.set(4.2, 1.85, 2.4);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xbfd6f2, 0.45);
  fill.position.set(-3.4, 1.6, 1.2);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xe5eef9, 0.5);
  rim.position.set(-1.2, 2.9, -3.6);
  scene.add(rim);
}

function applyRoomEnvironment() {
  const room = new RoomEnvironment(renderer);
  room.rotation.copy(ENV_REFLECTION_ROTATION);
  room.updateMatrixWorld(true);
  const cleanupReflectionCards = addReflectionCards(room);
  const roomRT = state.pmremGenerator.fromScene(room);
  updateEnvironment(roomRT);
  cleanupReflectionCards();
  room.dispose();
}

function addReflectionCards(root) {
  const cardGeo = new THREE.PlaneGeometry(7.5, 2.25);
  const createdCards = [];

  const makeCard = ({ colorHex, intensity, position, rotation, scale }) => {
    const color = new THREE.Color(colorHex);
    color.multiplyScalar(intensity);
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    const card = new THREE.Mesh(cardGeo, material);
    card.position.set(position[0], position[1], position[2]);
    card.rotation.set(rotation[0], rotation[1], rotation[2]);
    card.scale.set(scale[0], scale[1], scale[2]);
    root.add(card);
    createdCards.push(card);
  };

  makeCard({
    colorHex: 0xffffff,
    intensity: 2.25,
    position: [-1.35, 2.05, -4.5],
    rotation: [0, Math.PI * 0.08, 0],
    scale: [1.8, 0.82, 1.0],
  });
  makeCard({
    colorHex: 0xf5fbff,
    intensity: 2.6,
    position: [-3.35, 1.7, -1.8],
    rotation: [0, Math.PI * 0.38, 0],
    scale: [1.3, 0.8, 1.0],
  });
  makeCard({
    colorHex: 0xfffaf2,
    intensity: 2.1,
    position: [3.6, 1.55, -1.3],
    rotation: [0, -Math.PI * 0.46, 0],
    scale: [1.25, 0.72, 1.0],
  });
  makeCard({
    colorHex: 0xeaf4ff,
    intensity: 1.2,
    position: [2.4, 3.75, -2.6],
    rotation: [-Math.PI * 0.3, -Math.PI * 0.15, 0],
    scale: [1.05, 0.45, 1.0],
  });
  makeCard({
    colorHex: 0xf0f7ff,
    intensity: 1.55,
    position: [0, 0.42, 4.1],
    rotation: [0, Math.PI, 0],
    scale: [1.75, 0.5, 1.0],
  });

  return () => {
    for (const card of createdCards) {
      card.parent?.remove(card);
      card.material.dispose();
    }
    cardGeo.dispose();
  };
}

async function loadHdrEnvironment() {
  if (OPTIONAL_HDR_CANDIDATES.length === 0) {
    return;
  }

  const rgbeLoader = new RGBELoader();
  for (const url of OPTIONAL_HDR_CANDIDATES) {
    try {
      const hdrTexture = await rgbeLoader.loadAsync(url);
      const hdrRT = state.pmremGenerator.fromEquirectangular(hdrTexture);
      hdrTexture.dispose();
      updateEnvironment(hdrRT);
      retuneMaterials();
      return;
    } catch (error) {
      console.warn("Optional HDR load skipped:", url, error);
    }
  }
}

function updateEnvironment(newRT) {
  if (state.environmentRT) {
    state.environmentRT.dispose();
  }
  state.environmentRT = newRT;
  scene.environment = newRT.texture;
}

function buildPostFX() {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const smaaPass = new SMAAPass(window.innerWidth, window.innerHeight);
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(smaaPass);
  composer.addPass(outputPass);

  state.composer = composer;
  state.smaaPass = smaaPass;
}

async function detectQualityTier() {
  let profileKey = "Balanced";
  const isMobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  const lowCpu = (navigator.hardwareConcurrency || 8) <= 4;

  if (isMobile || lowCpu) {
    profileKey = "Efficient";
  }

  try {
    const detectGpuModule = await import("https://esm.sh/detect-gpu@5.0.40");
    const tierResult = await detectGpuModule.getGPUTier({
      glContext: renderer.getContext(),
      mobileTiers: [0, 1, 2, 3],
      desktopTiers: [1, 2, 3, 4],
      benchmarksURL: "https://unpkg.com/detect-gpu@5.0.40/dist/benchmarks",
    });
    if (tierResult.tier >= 3) {
      profileKey = "Ultra";
    } else if (tierResult.tier <= 1) {
      profileKey = "Efficient";
    } else {
      profileKey = "Balanced";
    }
  } catch (error) {
    console.warn("GPU tier detection unavailable, using fallback profile.", error);
  }

  applyQualityProfile(profileKey);
}

function applyQualityProfile(profileKey) {
  const profile = qualityProfiles[profileKey];
  state.tierLabel = profileKey;
  state.targetDpr = profile.targetDpr;
  state.dynamicDpr = profile.targetDpr;
  state.minDpr = profile.minDpr;
  state.envIntensity = profile.envIntensity;

  renderer.toneMappingExposure = profile.exposure;

  setPixelRatio(state.dynamicDpr);
}

function setPixelRatio(nextDpr) {
  state.dynamicDpr = THREE.MathUtils.clamp(nextDpr, state.minDpr, state.targetDpr);
  renderer.setPixelRatio(state.dynamicDpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (state.composer) {
    state.composer.setPixelRatio(state.dynamicDpr);
    state.composer.setSize(window.innerWidth, window.innerHeight);
  }
}

function setupInactivityHint() {
  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      clock.getDelta();
      markMotion();
    }
  });

  controls.addEventListener("start", markMotion);
  controls.addEventListener("change", markMotion);
  dom.canvas.addEventListener("pointerdown", markMotion, { passive: true });
  dom.canvas.addEventListener("wheel", markMotion, { passive: true });
  dom.canvas.addEventListener("touchstart", markMotion, { passive: true });
  window.addEventListener("keydown", markMotion);
}

function markMotion() {
  state.lastMotionAt = performance.now();
  if (state.hintVisible) {
    state.hintVisible = false;
    dom.hintText.classList.remove("hint-visible");
    dom.hintText.classList.add("hint-hidden");
  }
}

function updateHintVisibility() {
  if (!state.loaded) {
    return;
  }

  const idleForMs = performance.now() - state.lastMotionAt;
  if (idleForMs >= HINT_IDLE_MS) {
    if (!state.hintVisible) {
      state.hintVisible = true;
      dom.hintText.classList.remove("hint-hidden");
      dom.hintText.classList.add("hint-visible");
    }
    return;
  }

  if (state.hintVisible) {
    state.hintVisible = false;
    dom.hintText.classList.remove("hint-visible");
    dom.hintText.classList.add("hint-hidden");
  }
}

async function loadModel() {
  const manager = new THREE.LoadingManager();
  manager.onStart = () => updateLoadingProgress(0);
  manager.onProgress = (_url, loaded, total) => {
    const ratio = total > 0 ? loaded / total : 0;
    updateLoadingProgress(ratio);
  };
  manager.onError = () => failLoading("Error while fetching model resources.");

  const gltfLoader = new GLTFLoader(manager);

  const dracoLoader = new DRACOLoader(manager);
  dracoLoader.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");
  gltfLoader.setDRACOLoader(dracoLoader);

  const ktx2Loader = new KTX2Loader(manager);
  ktx2Loader
    .setTranscoderPath("https://cdn.jsdelivr.net/npm/three@0.161.0/examples/jsm/libs/basis/")
    .detectSupport(renderer);
  gltfLoader.setKTX2Loader(ktx2Loader);
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  const gltf = await gltfLoader.loadAsync(MODEL_URL);
  const root = gltf.scene || gltf.scenes?.[0];
  if (!root) {
    throw new Error("GLB has no renderable scene.");
  }

  state.model = root;
  state.model.traverse((node) => {
    if (!node.isMesh || !node.material) {
      return;
    }

    node.castShadow = false;
    node.receiveShadow = false;
    node.frustumCulled = true;

    if (Array.isArray(node.material)) {
      node.material = node.material.map((material) => tuneMaterial(material));
    } else {
      node.material = tuneMaterial(node.material);
    }
  });

  cacheWatchHands(state.model);
  updateWatchHandsToCurrentTime();
  cacheCalendarDisplays(state.model);
  updateCalendarDisplays();

  scene.add(state.model);
  safeFrameModel(state.model);

  dracoLoader.dispose();
  ktx2Loader.dispose();
  updateLoadingProgress(1);
}

function tuneMaterial(material) {
  if (!material) {
    return material;
  }

  if (isGlassReplacementMaterial(material)) {
    return buildGlassMaterial(material);
  }

  if (material.map) {
    material.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  if ("envMapIntensity" in material) {
    material.envMapIntensity = state.envIntensity;
  }
  if ("envMapRotation" in material && material.envMapRotation?.isEuler) {
    material.envMapRotation.copy(ENV_REFLECTION_ROTATION);
  }
  material.needsUpdate = true;
  return material;
}

function buildGlassMaterial(sourceMaterial) {
  if (state.glassMaterialCache.has(sourceMaterial.uuid)) {
    const cached = state.glassMaterialCache.get(sourceMaterial.uuid);
    if ("envMapIntensity" in cached) {
      cached.envMapIntensity = state.envIntensity * GLASS_ENV_INTENSITY_MULTIPLIER;
    }
    if ("envMapRotation" in cached && cached.envMapRotation?.isEuler) {
      cached.envMapRotation.copy(ENV_REFLECTION_ROTATION);
    }
    return cached;
  }

  const glass = buildFallbackGlassMaterial(sourceMaterial);

  glass.name = sourceMaterial.name;
  glass.side = sourceMaterial.side ?? THREE.FrontSide;
  if ("envMapIntensity" in glass) {
    glass.envMapIntensity = state.envIntensity * GLASS_ENV_INTENSITY_MULTIPLIER;
  }
  if ("envMapRotation" in glass && glass.envMapRotation?.isEuler) {
    glass.envMapRotation.copy(ENV_REFLECTION_ROTATION);
  }
  if (sourceMaterial.normalMap) {
    glass.normalMap = sourceMaterial.normalMap;
  }
  if (sourceMaterial.map) {
    glass.map = sourceMaterial.map;
  }
  if (sourceMaterial.roughnessMap) {
    glass.roughnessMap = sourceMaterial.roughnessMap;
  }
  if (sourceMaterial.metalnessMap) {
    glass.metalnessMap = sourceMaterial.metalnessMap;
  }
  if (sourceMaterial.aoMap) {
    glass.aoMap = sourceMaterial.aoMap;
  }

  glass.needsUpdate = true;
  state.glassMaterialCache.set(sourceMaterial.uuid, glass);
  return glass;
}

function buildFallbackGlassMaterial(sourceMaterial) {
  return new THREE.MeshPhysicalMaterial({
    name: sourceMaterial.name,
    color: sourceMaterial.color?.clone?.() ?? new THREE.Color(0xffffff),
    roughness: 0.003,
    metalness: 0,
    transmission: 1,
    thickness: 0.004,
    ior: 1.02,
    reflectivity: 0.05,
    clearcoat: 0,
    clearcoatRoughness: 0,
    attenuationDistance: 1000,
    attenuationColor: new THREE.Color(0xffffff),
    transparent: true,
    opacity: 1,
    side: sourceMaterial.side ?? THREE.FrontSide,
  });
}

function retuneMaterials() {
  if (!state.model) {
    return;
  }
  state.model.traverse((node) => {
    if (!node.isMesh || !node.material) {
      return;
    }
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if ("envMapIntensity" in material) {
        material.envMapIntensity = isGlassReplacementMaterial(material)
          ? state.envIntensity * GLASS_ENV_INTENSITY_MULTIPLIER
          : state.envIntensity;
      }
      if ("envMapRotation" in material && material.envMapRotation?.isEuler) {
        material.envMapRotation.copy(ENV_REFLECTION_ROTATION);
      }
      material.needsUpdate = true;
    }
  });
}

function isGlassReplacementMaterial(material) {
  return typeof material.name === "string" && material.name.trim().toLowerCase() === GLASS_MATERIAL_KEY;
}

function cacheWatchHands(root) {
  state.watchHands.clear();
  for (const name of WATCH_HAND_NAMES) {
    const node = root.getObjectByName(name);
    if (!node) {
      console.warn(`Watch hand not found: ${name}`);
      continue;
    }
    state.watchHands.set(name, {
      node,
      baseQuaternion: node.quaternion.clone(),
    });
  }
}

function cacheCalendarDisplays(root) {
  for (const entry of state.calendarDisplays.values()) {
    entry.texture?.dispose();
  }

  state.calendarDisplays.clear();
  state.calendarStamp = "";
  cacheCalendarDisplay(root, DAY_NODE_NAME, "day");
  cacheCalendarDisplay(root, DATE_NODE_NAME, "date");
}

function cacheCalendarDisplay(root, nodeName, key) {
  const node = root.getObjectByName(nodeName);
  if (!node || !node.isMesh || !node.material) {
    console.warn(`Calendar display not found or not renderable: ${nodeName}`);
    return;
  }

  const cloneMaterial = (sourceMaterial) => {
    if (!sourceMaterial?.clone) {
      return sourceMaterial;
    }
    const cloned = sourceMaterial.clone();
    if (cloned.color?.isColor) {
      cloned.color.set(0xffffff);
    }
    cloned.needsUpdate = true;
    return cloned;
  };

  if (Array.isArray(node.material)) {
    node.material = node.material.map((material) => cloneMaterial(material));
  } else {
    node.material = cloneMaterial(node.material);
  }

  state.calendarDisplays.set(key, {
    node,
    texture: null,
  });
}

function updateCalendarDisplays(now = new Date()) {
  if (state.calendarDisplays.size === 0) {
    return;
  }

  const stamp = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  if (stamp === state.calendarStamp) {
    return;
  }
  state.calendarStamp = stamp;

  const dayText = DAY_ABBREVIATION_FORMATTER.format(now).toUpperCase();
  const dateText = String(now.getDate()).padStart(2, "0");
  applyCalendarTexture(
    "day",
    dayText,
    Math.round(CALENDAR_TEXTURE_HEIGHT * DAY_FONT_SIZE_RATIO),
    DAY_FONT_STRETCH_X,
    DAY_FONT_WEIGHT,
    DAY_FONT_FAMILY,
  );
  applyCalendarTexture(
    "date",
    dateText,
    Math.round(CALENDAR_TEXTURE_HEIGHT * DATE_FONT_SIZE_RATIO),
    DATE_FONT_STRETCH_X,
    DATE_FONT_WEIGHT,
    DATE_FONT_FAMILY,
  );
}

function applyCalendarTexture(key, text, fontSizePx, stretchX, fontWeight, fontFamily) {
  const entry = state.calendarDisplays.get(key);
  if (!entry) {
    return;
  }

  const nextTexture = buildCalendarTexture(text, fontSizePx, stretchX, fontWeight, fontFamily);
  const materials = Array.isArray(entry.node.material) ? entry.node.material : [entry.node.material];
  for (const material of materials) {
    if (!material) {
      continue;
    }
    material.map = nextTexture;
    material.needsUpdate = true;
  }

  entry.texture?.dispose();
  entry.texture = nextTexture;
}

function buildCalendarTexture(text, fontSizePx, stretchX, fontWeight, fontFamily) {
  const canvas = document.createElement("canvas");
  canvas.width = CALENDAR_TEXTURE_WIDTH;
  canvas.height = CALENDAR_TEXTURE_HEIGHT;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to create 2D context for calendar texture.");
  }

  ctx.fillStyle = CALENDAR_BACKGROUND_COLOR;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = CALENDAR_TEXT_COLOR;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`;
  ctx.save();
  ctx.translate(canvas.width * 0.5, canvas.height * 0.54 + CALENDAR_TEXT_OFFSET_Y_PX);
  ctx.scale(stretchX, 1);
  ctx.fillText(text, 0, 0);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.needsUpdate = true;
  return texture;
}

function updateWatchHandsToCurrentTime(now = new Date()) {
  if (state.watchHands.size === 0) {
    return;
  }

  const milliseconds = now.getMilliseconds();
  const seconds = now.getSeconds() + milliseconds / 1000;
  const steppedSeconds = Math.floor(seconds * SECOND_HAND_STEPS_PER_SECOND) / SECOND_HAND_STEPS_PER_SECOND;
  const minutes = now.getMinutes() + seconds / 60;
  const hours = (now.getHours() % 12) + minutes / 60;

  setWatchHandAngle("SECOND_HAND", (steppedSeconds / 60) * Math.PI * 2);
  setWatchHandAngle("MINUTE_HAND", (minutes / 60) * Math.PI * 2);
  setWatchHandAngle("HOUR_HAND", (hours / 12) * Math.PI * 2);
}

function setWatchHandAngle(name, angle) {
  const hand = state.watchHands.get(name);
  if (!hand) {
    return;
  }

  state.handRotationScratch.setFromAxisAngle(
    WATCH_HAND_AXIS_LOCAL,
    angle * WATCH_HAND_DIRECTION + (WATCH_HAND_OFFSETS[name] ?? 0),
  );
  hand.node.quaternion.copy(hand.baseQuaternion).multiply(state.handRotationScratch);
}

function frameModel(root) {
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());

  let largest = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(largest) || largest <= 0) {
    largest = 1;
    center.set(0, 0, 0);
  }

  const offset = largest * 2.2;
  camera.position.set(center.x, center.y + offset, center.z);
  camera.near = Math.max(largest / 200, 0.01);
  camera.far = largest * 60;
  camera.updateProjectionMatrix();

  controls.target.copy(center);
  controls.minDistance = largest * MIN_ZOOM_MULTIPLIER;
  controls.maxDistance = MAX_ZOOM_DISTANCE;
  controls.update();

  state.homePosition.copy(camera.position);
  state.homeTarget.copy(controls.target);
}

function safeFrameModel(root) {
  try {
    frameModel(root);
  } catch (error) {
    console.warn("Model framing failed, using default camera.", error);
    camera.position.set(0, 2.6, 0);
    controls.target.set(0, 0, 0);
    controls.minDistance = 8;
    controls.maxDistance = MAX_ZOOM_DISTANCE;
    controls.update();
    state.homePosition.copy(camera.position);
    state.homeTarget.copy(controls.target);
  }
}

function showExperience() {
  state.loaded = true;
  markMotion();
  gsap.to(dom.loadingOverlay, {
    opacity: 0,
    duration: 0.72,
    ease: "power2.out",
    onComplete: () => dom.loadingOverlay.classList.add("hidden"),
  });
}

function updateLoadingProgress(ratio) {
  const percent = Math.round(THREE.MathUtils.clamp(ratio, 0, 1) * 100);
  dom.loadingLogoFill.style.width = `${percent}%`;
  dom.progressText.textContent = `Loading ${percent}%`;
}

function failLoading(message) {
  dom.loadingLogoFill.style.width = "100%";
  dom.progressText.textContent = message;
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (state.composer) {
    state.composer.setSize(window.innerWidth, window.innerHeight);
  }
}

function adaptPixelRatio(deltaSeconds) {
  state.perfTime += deltaSeconds;
  state.perfFrames += 1;
  if (state.perfTime < state.perfSampleSeconds) {
    return;
  }

  const fps = state.perfFrames / state.perfTime;
  state.perfTime = 0;
  state.perfFrames = 0;

  if (fps < 36 && state.dynamicDpr > state.minDpr + 0.05) {
    setPixelRatio(state.dynamicDpr - 0.1);
  } else if (fps > 56 && state.dynamicDpr < state.targetDpr - 0.02) {
    setPixelRatio(state.dynamicDpr + 0.08);
  }
}

function animate() {
  requestAnimationFrame(animate);
  if (document.hidden) {
    return;
  }

  const deltaSeconds = Math.min(clock.getDelta(), 0.1);
  controls.update();
  adaptPixelRatio(deltaSeconds);
  const now = new Date();
  updateWatchHandsToCurrentTime(now);
  updateCalendarDisplays(now);
  updateHintVisibility();

  if (state.composer) {
    state.composer.render();
  } else {
    renderer.render(scene, camera);
  }
}
