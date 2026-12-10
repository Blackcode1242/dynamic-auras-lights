// Shaders contínuos de ambientação: movimento direcional, transparência e dissipação de borda.
import type { EnvironmentId } from "./environment";
import type { Quality } from "./shared";

const COMMON = `
  uniform vec2 size;
  uniform float time;
  uniform float intensity;
  uniform float speed;
  uniform float density;
  uniform float envScale;
  uniform float envFeather;
  uniform vec2 envDirection;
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
  // O efeito continua em uma área ligeiramente maior que o alvo. Esta máscara
  // quebra a leitura de retângulo e dissipa o alfa com uma borda irregular e macia.
  float regionFade(vec2 uv) {
    vec2 edgePx = min(uv, vec2(1.0) - uv) * size;
    float edgeDistance = min(edgePx.x, edgePx.y);
    float feather = max(18.0, envFeather);
    float breakup = 0.86 + 0.28 * fbm(uv * vec2(5.3, 4.7) + vec2(seed * 0.013, 7.1));
    return smoothstep(0.0, feather, edgeDistance * breakup);
  }
`;

const EFFECTS: Record<EnvironmentId, string> = {
  smoke: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = mod(time, 4096.0) * speed;
    vec2 field = uv - envDirection * (t * 0.006);
    float total = 0.0;
    float detail = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float h = hash(fi * 17.3 + seed);
      float source = mix(0.14, 0.86, hash(fi * 29.1 + seed));
      float rise = 1.0 - field.y;
      float sway = sin(rise * 5.0 - t * 0.65 + fi * 2.1) * 0.05
        + sin(rise * 11.0 - t * 1.1 + fi) * 0.02;
      float center = source + sway * (0.45 + rise);
      float width = (0.025 + rise * 0.105) * envScale * (0.8 + h * 0.5);
      float n = fbm(vec2((field.x - center) * 9.0 + fi * 7.0, field.y * 3.4 - t * 0.22 + fi * 4.0));
      float wisps = 0.70 + 0.30 * sin(field.y * 20.0 + n * 8.0 - t * 0.8 + fi);
      float plume = 1.0 - smoothstep(width, width + 0.06 * envScale, abs(field.x - center) + (n - 0.5) * 0.06);
      float base = smoothstep(0.0, 0.14, field.y);
      float dissolve = 1.0 - smoothstep(0.62, 1.0, rise + (n - 0.5) * 0.16);
      total += plume * (0.28 + 0.72 * n) * wisps * base * dissolve;
      detail += plume * (1.0 - smoothstep(0.65, 0.95, n)) * 0.12;
    }
    float a = clamp((total * 0.18 + detail) * density * intensity, 0.0, 0.78) * regionFade(uv);
    vec3 c = mix(envColor, vec3(1.0), clamp(detail * 0.5, 0.0, 0.24));
    return half4(c * a, a);
  }`,

  "light-rays": `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 centered = uv - 0.5;
    vec2 axis = normalize(envDirection);
    vec2 side = vec2(-axis.y, axis.x);
    float along = dot(centered, axis);
    float lateral = dot(centered, side);
    float t = mod(time, 4096.0) * speed;
    float sum = 0.0;
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float lane = (fi - 3.0) * 0.105 / max(density, 0.25);
      float wobble = sin(along * 5.0 + t * 0.6 + fi * 1.7) * 0.018;
      float width = (0.025 + 0.015 * hash(fi + seed)) * envScale;
      float beam = 1.0 - smoothstep(width, width + 0.07, abs(lateral - lane - wobble));
      float fade = smoothstep(-0.52, -0.16, along) * (1.0 - smoothstep(0.22, 0.58, along));
      float grain = 0.84 + 0.16 * fbm(vec2(lateral * 12.0 + fi, along * 4.0 - t * 0.08));
      sum += beam * fade * grain * (0.72 + 0.28 * sin(t + fi * 2.0));
    }
    float aOut = clamp(sum * density * intensity * 0.16, 0.0, 0.82) * regionFade(uv);
    vec3 c = mix(envColor, vec3(1.0), 0.22);
    return half4(c * aOut, aOut);
  }`,

  leaves: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = mod(time, 4096.0) * speed;
    float alpha = 0.0;
    float veinAlpha = 0.0;
    for (int i = 0; i < 44; i++) {
      float fi = float(i);
      float h1 = hash(fi * 7.13 + seed);
      float h2 = hash(fi * 19.71 + seed + 2.0);
      float rate = (0.045 + h1 * 0.075) * density;
      vec2 drift = envDirection * (t * (0.009 + h1 * 0.008));
      float fall = t * rate;
      vec2 pos = fract(vec2(h1, h2) + drift + vec2(0.0, fall));
      vec2 q = uv - pos;
      q -= floor(q + 0.5);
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
    float aOut = clamp(alpha * density * intensity * 0.25, 0.0, 0.88) * regionFade(uv);
    vec3 c = mix(envColor, vec3(1.0), clamp(veinAlpha * 0.08, 0.0, 0.18));
    return half4(c * aOut, aOut);
  }`,

  dust: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = mod(time, 4096.0) * speed;
    float sum = 0.0;
    for (int i = 0; i < 50; i++) {
      float fi = float(i);
      float h1 = hash(fi * 3.71 + seed);
      float h2 = hash(fi * 8.17 + seed + 4.0);
      float depth = 0.25 + h1 * 0.75;
      float drift = sin(t * (0.25 + h2 * 0.35) + fi) * 0.025;
      vec2 pos = fract(vec2(h1, h2) + envDirection * (t * (0.004 + depth * 0.006)) + vec2(drift, cos(t * 0.18 + fi) * 0.018));
      vec2 d = uv - pos;
      d -= floor(d + 0.5);
      float r = (0.0024 + h2 * 0.0028) * envScale * depth;
      float core = 1.0 - smoothstep(r * 0.25, r, length(d));
      float halo = exp(-dot(d, d) / max(r * r * 16.0, 0.00001)) * 0.24;
      sum += (core + halo) * depth;
    }
    float aOut = clamp(sum * density * intensity * 0.34, 0.0, 0.72) * regionFade(uv);
    return half4(envColor * aOut, aOut);
  }`,

  embers: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = mod(time, 4096.0) * speed;
    vec2 travelDir = normalize(envDirection);
    vec2 trailDir = -travelDir;
    vec2 sideDir = vec2(-trailDir.y, trailDir.x);
    float rgbWeight = 0.0;
    vec3 rgbSum = vec3(0.0);
    float alphaSum = 0.0;

    for (int i = 0; i < 34; i++) {
      float fi = float(i);
      float h1 = hash(fi * 5.13 + seed);
      float h2 = hash(fi * 11.73 + seed + 6.0);
      float rate = (0.018 + h1 * 0.018) * density;
      vec2 pos = fract(vec2(h1, h2) + travelDir * (t * rate));
      vec2 d = uv - pos;
      d -= floor(d + 0.5);

      float r = (0.0032 + h1 * 0.0068) * envScale;
      float core = 1.0 - smoothstep(r * 0.28, r, length(d));
      float along = dot(d, trailDir);
      float lateral = abs(dot(d, sideDir));
      float trailLength = r * (5.0 + h2 * 7.0);
      float trail = exp(-pow(lateral / max(r * 0.65, 0.0001), 2.0))
        * (1.0 - smoothstep(r * 0.25, trailLength, along))
        * step(0.0, along) * exp(-max(along, 0.0) / max(trailLength * 0.55, 0.0001));
      float halo = exp(-dot(d, d) / max(r * r * 15.0, 0.00001)) * 0.2;
      float flicker = 0.68 + 0.32 * sin(t * (3.2 + h1 * 3.0) + fi * 8.1);
      float particle = clamp((core * 0.92 + trail * 0.68 + halo) * flicker, 0.0, 1.0);
      vec3 hot = mix(envColor, vec3(1.0, 0.78, 0.42), core * 0.82);
      rgbSum += hot * particle;
      alphaSum += particle;
      rgbWeight += particle;
    }

    // Pequenas fagulhas secundárias: mais rápidas, curtas e menos luminosas.
    for (int j = 0; j < 14; j++) {
      float fj = float(j);
      float h1 = hash(fj * 13.7 + seed + 31.0);
      float h2 = hash(fj * 8.9 + seed + 53.0);
      float rate = (0.026 + h1 * 0.035) * density;
      vec2 pos = fract(vec2(h1, h2) + travelDir * (t * rate));
      vec2 d = uv - pos;
      d -= floor(d + 0.5);
      float r = (0.0014 + h1 * 0.0022) * envScale;
      float spark = 1.0 - smoothstep(r * 0.2, r, length(d));
      spark *= 0.45 + 0.55 * sin(t * 6.0 + fj * 11.0);
      rgbSum += vec3(1.0, 0.72, 0.36) * spark * 0.7;
      alphaSum += spark * 0.7;
      rgbWeight += spark * 0.7;
    }

    float region = regionFade(uv);
    float aOut = clamp(alphaSum * intensity * density * 0.17, 0.0, 0.92) * region;
    vec3 c = rgbSum / max(rgbWeight + 0.0001, 0.0001);
    return half4(c * aOut, aOut);
  }`
};

export function environmentShader(effect: EnvironmentId, quality: Quality = "high"): string {
  let body = EFFECTS[effect] ?? EFFECTS.smoke;
  const particleCounts = quality === "high"
    ? { leaves: 44, dust: 50, embers: 34, sparks: 14 }
    : quality === "medium"
      ? { leaves: 30, dust: 34, embers: 26, sparks: 10 }
      : { leaves: 18, dust: 22, embers: 18, sparks: 7 };
  body = body
    .replace("i < 44", `i < ${particleCounts.leaves}`)
    .replace("i < 50", `i < ${particleCounts.dust}`)
    .replace("i < 34", `i < ${particleCounts.embers}`)
    .replace("j < 14", `j < ${particleCounts.sparks}`);
  return `${COMMON}\n${body}`;
}
