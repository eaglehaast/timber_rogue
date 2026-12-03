import * as THREE from 'three';
import { windUniforms } from './wind.js';

const GAME_RIVER = { speed: 1.5, darkness: 49 };

// Та же сетка воды: depth — метры до дна, flow — координаты вдоль русла и поперёк него.
const VERTEX = `
  attribute float depth;
  attribute vec2 flow;
  varying float vDepth;
  varying vec2 vFlow;
  varying vec3 vEye;

  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vEye = -view.xyz;
    vDepth = depth;
    vFlow = flow;
    gl_Position = projectionMatrix * view;
  }
`;

const FRAGMENT = `
  uniform float flowDistance, flowSpeed, windTime, darkness;
  varying float vDepth;
  varying vec2 vFlow;
  varying vec3 vEye;

  float fleck(vec2 p) {
    p = fract(p * vec2(0.1031, 0.11369));
    p += dot(p, p.yx + 19.19);
    return fract(p.x * p.y);
  }

  float wash(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fleck(i), fleck(i + vec2(1, 0)), f.x),
      mix(fleck(i + vec2(0, 1)), fleck(i + vec2(1, 1)), f.x), f.y);
  }

  float visibleDetail(vec2 p, float near, float far) {
    return 1.0 - smoothstep(near, far, length(fwidth(p)));
  }

  float grain(vec2 p) {
    return (wash(p) - 0.5) * visibleDetail(p, 0.35, 1.25);
  }
`;

function surface(palette, painting) {
  const colors = Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, { value: new THREE.Color(color) }]));
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      flowDistance: { value: 0 }, flowSpeed: { value: 0 }, windTime: windUniforms.windTime,
      darkness: { value: 0.5 }, ...colors,
    },
    vertexShader: VERTEX,
    fragmentShader: `
      uniform vec3 ${Object.keys(palette).join(', ')};
      ${FRAGMENT}
      ${painting}

      void main() {
        if (vDepth <= 0.0) discard;
        vec3 eye = normalize(vEye);
        vec3 up = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
        float reflection = pow(1.0 - min(1.0, abs(dot(eye, up))), 3.0);
        vec3 reflectedRay = transpose(mat3(viewMatrix)) * reflect(-eye, up);
        float traveled = flowDistance + windTime * flowSpeed;
        vec4 sampleWater = paint(vFlow - vec2(traveled, 0.0), reflection, reflectedRay);
        sampleWater.rgb *= exp2(2.0 * (0.5 - darkness));
        sampleWater.a *= smoothstep(0.0, 0.035, vDepth);
        gl_FragColor = sampleWater;
        #include <colorspace_fragment>
      }
    `,
  });
}

function watercolor() {
  return surface({
    silt: 0xa3a08a, green: 0x6b8278, blue: 0x607782,
    pigment: 0x4e6962, skyWash: 0xb5c4c6, lightStroke: 0xc2cec4,
  }, `
    vec4 paint(vec2 flow, float reflection, vec3 reflectedRay) {
      float deep = smoothstep(0.04, 0.43, vDepth);
      // Сине-зелёные заливки и тёмные кромки скопившегося пигмента.
      float pool = wash(vFlow * vec2(0.20, 0.43) + vec2(61.0, 11.0));
      float bloom = wash(vFlow * vec2(0.47, 0.76) + vec2(pool * 2.3, 35.0));
      float bluePool = smoothstep(0.18, 0.82, 0.60 * pool + 0.40 * bloom);
      vec3 color = mix(silt, mix(green, blue, bluePool), deep);
      float edge = smoothstep(0.39, 0.53, bloom) * (1.0 - smoothstep(0.56, 0.65, bloom));
      color = mix(color, pigment, (0.12 + 0.22 * deep) * edge * pool);
      color = mix(color, skyWash, reflection * (0.16 + 0.29 * pool));

      // Короткие светлые мазки с неровными краями.
      float paper = grain(vFlow * 18.0);
      vec2 brush = flow * vec2(0.92, 4.7);
      float gaps = wash(flow * vec2(0.56, 1.6) + vec2(1.0, 27.0));
      float bristle = wash(brush + vec2(24.0, gaps * 0.85)) + 0.12 * paper;
      float strokes = smoothstep(0.61, 0.88, bristle) * smoothstep(0.31, 0.77, gaps);
      color = mix(color, lightStroke, strokes * visibleDetail(brush, 0.28, 1.05) * (0.19 + 0.25 * reflection) * (0.48 + 0.52 * deep));
      color *= 1.0 + paper * 0.22;
      return vec4(color, mix(0.14 + 0.20 * reflection, 0.90 + 0.08 * reflection, deep));
    }
  `);
}

function warmShallows() {
  return surface({ sand: 0xc7af87, stone: 0xa99a82, water: 0x657d85, haze: 0x98a9ad, glint: 0xead8b7 }, `
    vec4 paint(vec2 flow, float reflection, vec3 reflectedRay) {
      float deep = smoothstep(0.13, 0.54, vDepth);
      float washBed = wash(vFlow * vec2(0.43, 0.81) + vec2(44.0, 0.0));
      vec3 channel = mix(water, haze, 0.14 + 0.30 * washBed + 0.18 * reflection);
      vec3 color = mix(mix(stone, sand, washBed), channel, deep);

      // Тёплый свет остаётся у дна. Рисунок бликов — редкие разомкнутые пятна.
      float drift = wash(flow * vec2(0.68, 1.35) + vec2(0.0, 31.0));
      vec2 ripple = flow * vec2(1.2, 3.7) + vec2(drift * 1.4, 13.0);
      float shape = wash(ripple) + 0.12 * grain(vFlow * 15.0);
      float sun = smoothstep(0.62, 0.86, shape) * smoothstep(0.34, 0.78, drift);
      float shelf = 1.0 - smoothstep(0.23, 0.51, vDepth);
      float glow = sun * visibleDetail(ripple, 0.32, 1.15) * mix(0.16, 1.0, shelf);
      color = mix(color, glint, (0.35 + 0.27 * shelf) * glow);
      float opacity = mix(0.24, 0.76, deep) + 0.07 * reflection + 0.11 * glow;
      return vec4(color, opacity);
    }
  `);
}

function inkWash() {
  return surface({ paper: 0xc6c7b5, grey: 0x929e92, ink: 0x5b6c64 }, `
    vec4 paint(vec2 flow, float reflection, vec3 reflectedRay) {
      float deep = smoothstep(0.035, 0.40, vDepth);
      float cloud = wash(vFlow * vec2(0.32, 0.75) + vec2(4.0, 13.0));
      float stain = smoothstep(0.24, 0.76, cloud);
      vec3 color = mix(paper, mix(grey, ink, stain), 0.53 + 0.41 * deep);

      // Разбавленные чернила ложатся короткими штрихами с мягкими краями.
      float tooth = grain(vFlow * 25.0);
      vec2 stroke = flow * vec2(0.78, 4.6);
      float dry = wash(stroke + vec2(cloud * 0.8, 8.0)) + 0.15 * tooth;
      float print = visibleDetail(stroke, 0.36, 1.05);
      float lines = smoothstep(0.59, 0.84, dry) * print;
      float holes = (1.0 - smoothstep(0.16, 0.36, dry)) * print * smoothstep(0.44, 0.74, cloud);
      color = mix(color, ink, lines * (0.32 + 0.32 * deep));
      color = mix(color, paper, holes * (0.35 + 0.18 * reflection));
      color *= 1.0 + 0.23 * tooth;
      return vec4(color, mix(0.21, 0.88, deep));
    }
  `);
}

function reflectedSky() {
  return surface({ cove: 0x628281, sky: 0x819bc6, haze: 0xb7c4da, cloud: 0xf2e8dd }, `
    vec4 paint(vec2 flow, float reflection, vec3 reflectedRay) {
      float deep = smoothstep(0.04, 0.37, vDepth);
      vec2 view = reflectedRay.xz / (0.27 + max(0.0, reflectedRay.y));
      // Длинные облачные пятна сохраняют форму, а мелкие волны дробят их края.
      float shift = wash(flow * vec2(0.78, 2.6) + vec2(5.0, 22.0)) - 0.5;
      vec2 ripple = flow * vec2(0.79, 5.2);
      float wrinkles = wash(ripple + vec2(16.0, shift * 1.3)) - 0.5;
      float rippleDetail = visibleDetail(ripple, 0.31, 1.08);
      vec2 cloudAt = view + vec2(0.22, 0.055) * shift + vec2(0.12, -0.09) * wrinkles * rippleDetail;
      float broad = wash(cloudAt * vec2(1.08, 1.52) + vec2(9.0, 28.0));
      float fringe = wash(cloudAt * 3.1 + vec2(44.0, 8.0));
      float cloudTone = 0.69 * broad + 0.31 * fringe;
      float fleece = smoothstep(0.45, 0.69, cloudTone);
      vec3 washSky = mix(mix(sky, haze, broad * 0.77), cloud, fleece * (0.58 + 0.37 * reflection));
      float cloudEdge = smoothstep(0.39, 0.54, cloudTone) * (1.0 - smoothstep(0.61, 0.74, cloudTone));
      float light = smoothstep(0.07, 0.37, wrinkles) * rippleDetail * (0.14 + 0.86 * cloudEdge);
      vec3 color = mix(cove, mix(washSky, cloud, 0.34 * light), deep);
      color *= 1.0 + 0.13 * grain(vFlow * 16.0);
      return vec4(color, mix(0.19 + 0.10 * reflection, 0.92 + 0.05 * reflection, deep));
    }
  `);
}

export function makeGameRiverWater() {
  const material = reflectedSky();
  material.uniforms.flowSpeed.value = GAME_RIVER.speed;
  material.uniforms.darkness.value = GAME_RIVER.darkness / 100;
  return material;
}

export function makeRiverWaterStyles() {
  return {
    painted: { material: watercolor(), speed: 0.34 },
    shallows: { material: warmShallows(), speed: 0.27 },
    ink: { material: inkWash(), speed: 0.49 },
    sky: { material: reflectedSky(), ...GAME_RIVER },
  };
}
