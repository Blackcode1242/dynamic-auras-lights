// Shaders contínuos de ambientação. Cada efeito tem movimento e composição próprios.
import type { EnvironmentId } from "./environment";
import type { Quality } from "./shared";

const COMMON = `
  uniform vec2 size;
  uniform float time;
  uniform float intensity;
  uniform float speed;
  uniform float density;
  uniform float envScale;
  uniform float direction;
  uniform float seed;
  uniform vec3 envColor;

  float hash(float n) {
    n = mod(n, 4096.0);
    float x = fract(n * 0.1031);
    x *= x + 33.33;
    x *= x + x;
    return fract(x);
  }
  float hash2(vec2 q) { return hash(q.x + q.y * 57.0); }
  float vnoise(vec2 q) {
    vec2 i = floor(q);
    vec2 f = fract(q);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash2(i);
    float b = hash2(i + vec2(1.0, 0.0));
    float c = hash2(i + vec2(0.0, 1.0));
    float d = hash2(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 q) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(q);
      q = q * 2.03 + vec2(17.1, 9.7);
      a *= 0.5;
    }
    return v;
  }
  vec3 voro(vec2 q) {
    vec2 i = floor(q);
    vec2 f = fract(q);
    float f1 = 8.0;
    float f2 = 8.0;
    float id = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = vec2(hash2(i + g + vec2(3.1, 7.7)), hash2(i + g + vec2(11.3, 2.9)));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < f1) { f2 = f1; f1 = d; id = hash2(i + g); }
        else if (d < f2) { f2 = d; }
      }
    }
    return vec3(sqrt(f1), sqrt(f2), id);
  }
`;

const EFFECTS: Record<EnvironmentId, string> = {
  // Fumaça: várias colunas com bordas fragmentadas, redemoinhos e cauda que se desfaz no alto.
  smoke: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = time * speed;
    float total = 0.0;
    float detail = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float h = hash(fi * 17.3 + seed);
      float source = mix(0.16, 0.84, hash(fi * 29.1 + seed));
      float rise = 1.0 - uv.y;
      float sway = sin(rise * 5.0 - t * 0.65 + fi * 2.1) * 0.045
        + sin(rise * 11.0 - t * 1.15 + fi) * 0.018;
      float center = source + sway * (0.4 + rise);
      float width = (0.025 + rise * 0.095) * envScale * (0.8 + h * 0.5);
      float n = fbm(vec2((uv.x - center) * 9.0 + fi * 7.0, uv.y * 3.4 - t * 0.22 + fi * 4.0));
      float wisps = 0.72 + 0.28 * sin(uv.y * 20.0 + n * 8.0 - t * 0.8 + fi);
      float plume = 1.0 - smoothstep(width, width + 0.055 * envScale, abs(uv.x - center) + (n - 0.5) * 0.06);
      float base = smoothstep(0.0, 0.12, uv.y);
      float dissolve = 1.0 - smoothstep(0.62, 1.0, rise + (n - 0.5) * 0.16);
      total += plume * (0.28 + 0.72 * n) * wisps * base * dissolve;
      detail += plume * (1.0 - smoothstep(0.65, 0.95, n)) * 0.12;
    }
    float a = clamp((total * 0.16 + detail) * density * intensity, 0.0, 0.78);
    vec3 c = mix(envColor, vec3(1.0), clamp(detail * 0.5, 0.0, 0.24));
    return half4(c * a, a);
  }`,

  // Raios: leques paralelos sobrepostos, com penumbra larga e oscilação de intensidade.
  "light-rays": `
  half4 main(float2 coord) {
    vec2 uv = coord / size - 0.5;
    float a = direction * 0.01745329252;
    vec2 axis = vec2(cos(a), sin(a));
    vec2 side = vec2(-axis.y, axis.x);
    float along = dot(uv, axis);
    float lateral = dot(uv, side);
    float sum = 0.0;
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float lane = (fi - 3.0) * 0.105 / max(density, 0.25);
      float wobble = sin(along * 5.0 + time * speed * 0.6 + fi * 1.7) * 0.018;
      float width = (0.025 + 0.015 * hash(fi + seed)) * envScale;
      float beam = 1.0 - smoothstep(width, width + 0.07, abs(lateral - lane - wobble));
      float fade = smoothstep(-0.52, -0.16, along) * (1.0 - smoothstep(0.22, 0.58, along));
      float grain = 0.86 + 0.14 * fbm(vec2(lateral * 12.0 + fi, along * 4.0 - time * speed * 0.08));
      sum += beam * fade * grain * (0.72 + 0.28 * sin(time * speed + fi * 2.0));
    }
    float aOut = clamp(sum * density * intensity * 0.16, 0.0, 0.82);
    vec3 c = mix(envColor, vec3(1.0), 0.22);
    return half4(c * aOut, aOut);
  }`,

  // Folhas: folhas individuais com nervura, rotação própria e deriva lateral.
  leaves: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = time * speed;
    float alpha = 0.0;
    float veinAlpha = 0.0;
    for (int i = 0; i < 36; i++) {
      float fi = float(i);
      float h1 = hash(fi * 7.13 + seed);
      float h2 = hash(fi * 19.71 + seed + 2.0);
      float rate = (0.055 + h1 * 0.085) * density;
      float y = fract(h2 + t * rate);
      float wind = (direction / 360.0 - 0.5) * 0.65;
      float x = fract(h1 + wind * t * 0.08 + sin(t * 0.55 + fi) * 0.045);
      vec2 q = uv - vec2(x, y);
      float spin = t * (0.55 + h2 * 1.4) + fi * 2.4;
      float cs = cos(spin), sn = sin(spin);
      q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
      q *= vec2(1.0 / (0.018 * envScale), 1.0 / (0.042 * envScale));
      float edge = abs(q.y) - (0.36 - abs(q.x) * 0.30);
      float leaf = (1.0 - smoothstep(-0.03, 0.07, edge)) * (1.0 - smoothstep(0.75, 1.0, abs(q.x)));
      float vein = (1.0 - smoothstep(0.0, 0.035, abs(q.y))) * (1.0 - smoothstep(0.55, 0.8, abs(q.x)));
      alpha += leaf * (0.55 + 0.45 * h1);
      veinAlpha += vein * leaf;
    }
    float aOut = clamp(alpha * density * intensity * 0.28, 0.0, 0.9);
    vec3 c = mix(envColor, vec3(1.0), clamp(veinAlpha * 0.08, 0.0, 0.18));
    return half4(c * aOut, aOut);
  }`,

  // Poeira: partículas em profundidades diferentes, cada uma com halo muito suave.
  dust: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = time * speed;
    float sum = 0.0;
    for (int i = 0; i < 42; i++) {
      float fi = float(i);
      float h1 = hash(fi * 3.71 + seed);
      float h2 = hash(fi * 8.17 + seed + 4.0);
      float depth = 0.25 + h1 * 0.75;
      float drift = sin(t * (0.25 + h2 * 0.35) + fi) * 0.025;
      float x = fract(h1 + drift);
      float y = fract(h2 + t * (0.008 + h1 * 0.012) * density);
      vec2 d = uv - vec2(x, y);
      d.x = min(abs(d.x), 1.0 - abs(d.x));
      float r = (0.0022 + h2 * 0.0025) * envScale * depth;
      float core = 1.0 - smoothstep(r * 0.35, r, length(d));
      float halo = exp(-dot(d, d) / max(r * r * 14.0, 0.00001)) * 0.22;
      sum += (core + halo) * depth;
    }
    float aOut = clamp(sum * density * intensity * 0.42, 0.0, 0.72);
    return half4(envColor * aOut, aOut);
  }`,

  // Brasas: núcleo quente, halo e pequenos rastros apontados para baixo enquanto a partícula sobe.
  embers: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = time * speed;
    float sum = 0.0;
    float sparks = 0.0;
    for (int i = 0; i < 30; i++) {
      float fi = float(i);
      float h1 = hash(fi * 5.13 + seed);
      float h2 = hash(fi * 11.73 + seed + 6.0);
      float rise = fract(h2 + t * (0.035 + h1 * 0.07) * density);
      float sway = sin(t * (0.7 + h1) + fi) * 0.035 + (direction / 360.0 - 0.5) * 0.10;
      float x = fract(h1 + sway);
      vec2 d = uv - vec2(x, rise);
      d.x = min(abs(d.x), 1.0 - abs(d.x));
      float r = (0.003 + h1 * 0.004) * envScale;
      float core = 1.0 - smoothstep(r * 0.35, r, length(d));
      float tail = exp(-dot(vec2(d.x * 1.4, d.y * 0.35), vec2(d.x * 1.4, d.y * 0.35)) / max(r * r * 70.0, 0.00001));
      float flicker = 0.55 + 0.45 * sin(t * 5.0 + fi * 9.0);
      sum += (core + tail * 0.34) * flicker;
      sparks += core;
    }
    float aOut = clamp(sum * density * intensity * 0.32, 0.0, 0.92);
    vec3 c = mix(envColor, vec3(1.0, 0.82, 0.48), clamp(sparks * 0.5, 0.0, 0.8));
    return half4(c * aOut, aOut);
  }`,

  // Refração aquática: células deformadas criam redes de luz que se contraem e se cruzam.
  caustics: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = time * speed;
    vec2 q = uv * (5.0 * envScale) + vec2(sin(t * 0.31), cos(t * 0.27)) * 0.45;
    q += vec2(fbm(q * 1.6 + t * 0.12), fbm(q * 1.7 - t * 0.10)) * 0.75;
    vec3 v = voro(q);
    float ridge = 1.0 - smoothstep(0.018, 0.12, v.y - v.x);
    float shimmer = 0.72 + 0.28 * sin(t * 1.4 + v.z * 31.0);
    float body = fbm(uv * 4.0 * envScale + t * 0.18);
    float aOut = clamp((ridge * 0.82 + body * 0.12) * density * intensity * shimmer, 0.0, 0.85);
    vec3 c = mix(envColor, vec3(1.0), ridge * 0.3);
    return half4(c * aOut, aOut);
  }`,

  // Sombras: manchas de folhas sobrepostas e galhos finos, balançando com correntes de ar.
  "foliage-shadows": `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = time * speed;
    vec2 q = uv * vec2(4.0, 3.0) * envScale;
    q += vec2(sin(t * 0.23) * 0.18, cos(t * 0.19) * 0.13);
    float canopy = fbm(q * 2.2 + vec2(sin(t * 0.11), cos(t * 0.13)));
    float clusters = smoothstep(0.42, 0.69, canopy);
    float branchA = 1.0 - smoothstep(0.015, 0.07, abs(sin(q.x * 3.1 + sin(q.y * 2.0 + t * 0.18) * 0.6)));
    float branchB = 1.0 - smoothstep(0.01, 0.045, abs(sin(q.y * 4.2 - q.x * 1.7 + t * 0.12)));
    float gaps = 0.5 + 0.5 * sin(q.x * 8.0 + sin(q.y * 7.0 + t * 0.2) * 2.0);
    float shade = clamp(clusters * 0.66 + branchA * 0.2 + branchB * 0.16, 0.0, 0.88);
    shade *= 0.72 + 0.28 * gaps;
    float aOut = clamp(shade * intensity * (0.7 + 0.3 * density), 0.0, 0.85);
    return half4(envColor * aOut, aOut);
  }`
};

export function environmentShader(effect: EnvironmentId, quality: Quality = "high"): string {
  let body = EFFECTS[effect] ?? EFFECTS.smoke;
  const particleCounts = quality === "high"
    ? { rays: 7, leaves: 36, dust: 42, embers: 30 }
    : quality === "medium"
      ? { rays: 5, leaves: 24, dust: 28, embers: 20 }
      : { rays: 3, leaves: 14, dust: 16, embers: 14 };
  body = body
    .replace("i < 7", `i < ${particleCounts.rays}`)
    .replace("i < 36", `i < ${particleCounts.leaves}`)
    .replace("i < 42", `i < ${particleCounts.dust}`)
    .replace("i < 30", `i < ${particleCounts.embers}`);
  return `${COMMON}\n${body}`;
}
