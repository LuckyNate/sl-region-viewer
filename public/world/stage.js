import * as THREE from '/vendor/three.module.js';
import { createSlFrame, toThree } from './coords.js';

// ---------------------------------------------------------------------------
// The picture: renderer, camera, sky and sun.
//
// Nothing here knows what an avatar is or what a press means. It is the surface
// the world is drawn on and the light it is drawn under, so the viewer's
// settings for frame budget and mood live in one place.
// ---------------------------------------------------------------------------

export function createStage({ canvas, meta }) {
  const env = meta.environment;
  const size = meta.size;

  // Frame budget first: this runs on phones. Multisampling a WebGL canvas costs
  // a multiple of the pixel count on mobile GPUs, and above ratio 1 the canvas is
  // already supersampled by the screen itself, so both buy nothing visible and
  // cost the frame. The terrain is vertex-coloured, so its silhouette is smooth
  // without them.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  // Capped at 1.5, not at the device pixel ratio: a phone at ratio 3 would draw
  // 2.9 million pixels a frame through a surface that is also sampling shadows.
  renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1), 1.5));
  renderer.shadowMap.enabled = true;
  // PCF, not PCF-soft: soft costs seventeen shadow lookups per pixel instead of
  // nine, on every lit fragment of a 131k-triangle terrain.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();

  // The world's own frame: a single quarter turn, applied at the root, so every
  // scene object is written in Second Life coordinates — metres, Z up, x east,
  // y north. The sky, the sun and the camera stay outside it, in three's space,
  // because they are the picture rather than the world.
  const world = createSlFrame();
  scene.add(world);

  const horizon = new THREE.Color(env.skyHorizon);
  // Fog is what hides the edge of the world. It starts half a region away and is
  // total at one and a half, so the far ground fades into the sky before you can
  // see where the terrain stops. Linear rather than exponential, because the two
  // distances are the specification and it should be the same at every angle.
  scene.fog = new THREE.Fog(horizon, size * 0.5, size * 1.5);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1200);

  // The canvas's own box is the picture, not the window: build mode docks its
  // tools in bands and the world's box is cut short by them, so what reshapes the
  // lens is a change to that box. Turning the phone changes what you can see, not
  // how the world is stretched: a wider surface shows more of the region rather
  // than the same picture pulled sideways.
  function resize() {
    const box = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(box.width));
    const height = Math.max(1, Math.round(box.height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(canvas);
  addEventListener('resize', resize);
  addEventListener('orientationchange', resize);
  resize();

  // Sky dome: a cheap vertical gradient, untouched by fog.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(env.skyTop) },
        horizonColor: { value: horizon.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        void main() {
          float t = clamp(vDir.y * 1.45 + 0.08, 0.0, 1.0);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  sky.frustumCulled = false;
  scene.add(sky);

  // A sky to reflect. Metalness with nothing to reflect reads as flat grey, so
  // the same gradient the dome draws is handed over as an equirectangular map —
  // three prefilters it into the environment the standard material samples, and
  // a metal surface now reflects the sky above it and the ground below.
  const envCanvas = document.createElement('canvas');
  envCanvas.width = 64;
  envCanvas.height = 32;
  const envCtx = envCanvas.getContext('2d');
  const envGrad = envCtx.createLinearGradient(0, 0, 0, 32);
  envGrad.addColorStop(0, env.skyTop);
  envGrad.addColorStop(0.55, env.skyHorizon);
  envGrad.addColorStop(0.56, '#6b6354');
  envGrad.addColorStop(1, '#2b2a26');
  envCtx.fillStyle = envGrad;
  envCtx.fillRect(0, 0, 64, 32);
  const environment = new THREE.CanvasTexture(envCanvas);
  environment.mapping = THREE.EquirectangularReflectionMapping;
  environment.colorSpace = THREE.SRGBColorSpace;
  scene.environment = environment;

  scene.add(new THREE.HemisphereLight(new THREE.Color(env.skyHorizon), new THREE.Color('#4a4433'), 1.0));

  // Keeps shadowed slopes readable instead of crushing to black.
  scene.add(new THREE.AmbientLight(new THREE.Color('#b9cdd6'), 0.28));

  // The sun is placed from the region's own azimuth and elevation, so daylight
  // is a property of the region file rather than of the renderer.
  const az = THREE.MathUtils.degToRad(env.sunAzimuth);
  const el = THREE.MathUtils.degToRad(env.sunElevation);
  const sunDirSl = {
    x: Math.cos(el) * Math.sin(az),
    y: Math.cos(el) * Math.cos(az),
    z: Math.sin(el),
  };
  const centerSl = { x: size / 2, y: size / 2, z: 0 };

  const sun = new THREE.DirectionalLight(new THREE.Color('#fff2d8'), 2.5);
  sun.position
    .copy(toThree(centerSl, new THREE.Vector3()))
    .add(new THREE.Vector3(sunDirSl.x, sunDirSl.z, -sunDirSl.y).multiplyScalar(420));
  sun.target.position.copy(toThree(centerSl, new THREE.Vector3()));
  sun.castShadow = true;
  // The only shadow caster is the avatar, so the map does not need to be huge or
  // to cover the whole region to be convincing.
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -110;
  sun.shadow.camera.right = 110;
  sun.shadow.camera.top = 110;
  sun.shadow.camera.bottom = -110;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 620;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.7;
  scene.add(sun);
  scene.add(sun.target);

  return { renderer, scene, world, camera, sky, sun, resize };
}
