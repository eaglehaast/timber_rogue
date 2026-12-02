import * as THREE from 'three';
import { windUniforms } from './wind.js';

// Та же сетка воды: depth — метры до дна, flow — координаты вдоль русла и поперёк него.
export function watercolorWater() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      windTime: windUniforms.windTime,
      shallows: { value: new THREE.Color(0xa1a27b) },
      jade: { value: new THREE.Color(0x518e8f) },
      blue: { value: new THREE.Color(0x416f94) },
      pigment: { value: new THREE.Color(0x386a70) },
      skyWash: { value: new THREE.Color(0xb8d1d5) },
      lightStroke: { value: new THREE.Color(0xdce7cf) },
    },
    vertexShader: `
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
    `,
    fragmentShader: `
      uniform float windTime;
      uniform vec3 shallows, jade, blue, pigment, skyWash, lightStroke;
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

      void main() {
        if (vDepth <= 0.0) discard;
        float deep = smoothstep(0.04, 0.43, vDepth);
        vec2 flow = vFlow - vec2(0.34 * windTime, 0.0);
        // Перетекающие заливки разных размеров и тёмные кромки скопившегося пигмента.
        float pool = wash(vFlow * vec2(0.20, 0.43) + vec2(61.0, 11.0));
        float bloom = wash(vFlow * vec2(0.47, 0.76) + vec2(pool * 2.3, 35.0));
        float bluePool = smoothstep(0.18, 0.82, 0.60 * pool + 0.40 * bloom);
        vec3 color = mix(shallows, mix(jade, blue, bluePool), deep);
        float edge = smoothstep(0.39, 0.53, bloom) * (1.0 - smoothstep(0.56, 0.65, bloom));
        color = mix(color, pigment, (0.14 + 0.25 * deep) * edge * pool);

        // Небо даёт широкие светлые пятна, заметнее при взгляде вдоль поверхности.
        float eyeHeight = abs(dot(normalize(vEye), normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0))));
        float reflection = pow(1.0 - min(1.0, eyeHeight), 3.0);
        color = mix(color, skyWash, reflection * (0.16 + 0.36 * pool));

        // Короткие светлые мазки плывут по руслу. Мелкие детали уходят, когда вода далеко.
        vec2 grain = vFlow * 18.0;
        float paper = (wash(grain) - 0.5) * (1.0 - smoothstep(0.35, 1.25, length(fwidth(grain))));
        vec2 brush = flow * vec2(0.92, 4.7);
        float breaks = wash(flow * vec2(0.56, 1.6) + vec2(1.0, 27.0));
        float bristle = wash(brush + vec2(24.0, breaks * 0.85)) + 0.18 * paper;
        float strokes = smoothstep(0.62, 0.86, bristle) * smoothstep(0.24, 0.72, breaks);
        float brushSoftness = 1.0 - smoothstep(0.28, 1.05, length(fwidth(brush)));
        color = mix(color, lightStroke, strokes * brushSoftness * (0.24 + 0.30 * reflection) * (0.48 + 0.52 * deep));
        color *= 1.0 + paper * 0.30;

        // Камни и дно читаются у берега, к центру заливка набирает плотность.
        float alpha = mix(0.14 + 0.20 * reflection, 0.90 + 0.08 * reflection, deep);
        gl_FragColor = vec4(color, alpha * smoothstep(0.0, 0.035, vDepth));
        #include <colorspace_fragment>
      }
    `,
  });
}
