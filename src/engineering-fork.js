import { Vector4 } from 'three';

// У сросшихся стволов одна сетка. Отделяем соседний по линии встречи
// стволов и просвечиваем только участок перед шиной. Редкий растр оставляет
// контур коры без второго прохода отрисовки и сортировки прозрачных граней.
export function forkWindow(materials, stems, base) {
  const focus = new Vector4(0,0,0,0), divider = new Vector4();
  for (const material of materials) {
    const prepare = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '-fork';
    material.onBeforeCompile = function(shader, renderer) {
      prepare.call(this, shader, renderer);
      shader.uniforms.forkFocus = {value:focus};
      shader.uniforms.forkDivider = {value:divider};
      shader.vertexShader = 'varying vec3 forkPosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        forkPosition = (modelMatrix * vec4(transformed,1.)).xyz;`);
      shader.fragmentShader = `varying vec3 forkPosition;
        uniform vec4 forkFocus, forkDivider;
      ` + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
        #include <clipping_planes_fragment>
        if (forkFocus.w > 0.) {
          vec3 offset = forkPosition - forkFocus.xyz;
          vec3 viewAxis = normalize(cameraPosition - forkFocus.xyz);
          float depth = dot(offset,viewAxis);
          float side = dot(vec4(forkPosition,1.),forkDivider);
          float dist = length(offset - depth * viewAxis);
          float cover = smoothstep(.0,.055,side) * smoothstep(-.02,.08,depth)
                      * (1. - smoothstep(.26,.56,dist));
          float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
          if (grain < .84 * cover) discard;
        }`);
    };
  }
  return point => {
    if (!point) { focus.w = 0; return; }
    const {stemIndex, y, world} = point;
    const a = stems[stemIndex], b = stems[1-stemIndex];
    const normal = b.center(y).sub(a.center(y)).normalize();
    const middle = h => a.center(h).lerp(b.center(h), a.radius/(a.radius+b.radius)).setY(h).add(base);
    const mid = middle(y);
    normal.y = -normal.dot(middle(y+.35).sub(middle(y-.35))) / .7;
    divider.set(normal.x,normal.y,normal.z,-normal.dot(mid));
    focus.set(world.x,world.y,world.z,1);
  };
}
