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
    float aspect = size.x / max(size.y, 1.0);
    vec2 p = uv * vec2(aspect, 1.0);
    float t = mod(time, 4096.0) * speed;
    vec2 wind = normalize(envDirection * vec2(aspect, 1.0) + vec2(0.0001, 0.0001));
    vec2 crossWind = vec2(-wind.y, wind.x);
    float bodySum = 0.0;
    float edgeSum = 0.0;
    float detailSum = 0.0;
    // Massas largas vistas de cima: elas crescem, deslizam e se fundem em nuvens.
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float h1 = hash(fi * 17.3 + seed);
      float h2 = hash(fi * 29.1 + seed + 5.7);
      float h3 = hash(fi * 41.7 + seed + 12.4);
      float age = fract(t * (0.038 + h1 * 0.022) + h2);
      float life = smoothstep(0.01, 0.13, age) * (1.0 - smoothstep(0.82, 1.0, age));
      vec2 origin = vec2(mix(aspect * 0.08, aspect * 0.92, h1), mix(0.08, 0.92, h2));
      float sway = sin(t * 0.15 + h3 * 6.283 + age * 4.0) * 0.032 + sin(age * 7.0 + h1 * 9.0) * 0.038;
      vec2 center = origin + wind * (age * 0.26 * envScale) + crossWind * sway;
      float puffSize = (0.055 + age * 0.18) * envScale * (0.82 + h3 * 0.34);
      vec2 delta = p - center;
      vec2 local = vec2(dot(delta, wind) / (puffSize * 1.48), dot(delta, crossWind) / (puffSize * 0.96));
      float flowTime = t * (0.035 + h1 * 0.018);
      vec2 warp = vec2(fbm(local * 1.35 + vec2(flowTime + h2 * 8.0, h1 * 13.0)),
        fbm(local * 1.35 + vec2(7.3 + h3 * 9.0, -flowTime + h2 * 11.0))) - vec2(0.5);
      vec2 warped = local + warp * (0.88 + age * 0.18);
      float broad = fbm(warped * 1.35 + vec2(t * 0.018 + fi * 6.1, h2 * 7.0));
      float medium = fbm(warped * 3.0 + vec2(-t * 0.032 + h1 * 12.0, fi * 4.7));
      float fine = fbm(warped * 5.9 + vec2(t * 0.055 + h3 * 8.0, fi * 9.2));
      float cloudField = broad * 0.56 + medium * 0.31 + fine * 0.13;
      float irregularRadius = length(warped) + (medium - 0.5) * 0.40 + (broad - 0.5) * 0.22 + (fine - 0.5) * 0.12;
      float silhouette = 1.0 - smoothstep(0.92, 1.78, irregularRadius);
      float body = smoothstep(0.31, 0.62, cloudField) * silhouette;
      float outerBillow = smoothstep(0.23, 0.50, cloudField) * (1.0 - smoothstep(1.08, 1.88, irregularRadius));
      bodySum += body * life * (0.84 + h1 * 0.16);
      edgeSum += outerBillow * life * (0.28 + fine * 0.40);
      detailSum += body * (1.0 - smoothstep(0.43, 0.74, medium)) * life;
    }
    vec2 hazePos = p - wind * (t * 0.008);
    float hazeField = fbm(hazePos * 2.8 + vec2(seed * 0.0017, t * 0.012));
    float haze = smoothstep(0.43, 0.78, hazeField) * 0.055;
    float alpha = clamp((bodySum * 0.23 + edgeSum * 0.072 + haze) * density * intensity, 0.0, 0.92);
    alpha *= regionFade(uv);
    float innerLight = clamp(detailSum * 0.04, 0.0, 0.14);
    vec3 smokeColor = mix(envColor * 0.92, vec3(0.94, 0.94, 0.92), innerLight);
    return half4(smokeColor * alpha, alpha);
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
      vec2 crossWind = vec2(-envDirection.y, envDirection.x);
      float flutter = sin(t * (0.38 + h2 * 0.7) + fi * 2.2) * (0.008 + h1 * 0.012);
      vec2 pos = fract(vec2(h1, h2) + drift + vec2(0.0, fall) + crossWind * flutter);
      vec2 q = uv - pos;
      q -= floor(q + 0.5);
      float spin = t * (0.55 + h2 * 1.4) + fi * 2.4;
      float cs = cos(spin), sn = sin(spin);
      q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
      q *= vec2(1.0 / (0.018 * envScale), 1.0 / (0.042 * envScale));
      float profile = mix(0.31, 0.43, h2);
      float serration = sin(q.x * 31.0 + fi * 1.7) * 0.018 * step(0.38, h1);
      float edge = abs(q.y) - (profile - abs(q.x) * (0.22 + h2 * 0.12) + serration);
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
      vec2 crossWind = vec2(-envDirection.y, envDirection.x);
      float lift = cos(t * (0.16 + h1 * 0.25) + fi * 2.1) * 0.018;
      vec2 pos = fract(vec2(h1, h2) + envDirection * (t * (0.004 + depth * 0.006)) + vec2(drift, lift) + crossWind * (drift * 0.52));
      vec2 d = uv - pos;
      d -= floor(d + 0.5);
      float r = (0.0024 + h2 * 0.0028) * envScale * depth;
      float core = 1.0 - smoothstep(r * 0.25, r, length(d));
      float halo = exp(-dot(d, d) / max(r * r * 16.0, 0.00001)) * 0.24;
      float twinkle = 0.58 + 0.42 * sin(t * (0.75 + h2 * 1.6) + fi * 7.0);
      sum += (core + halo) * depth * twinkle;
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

      float r = (0.0040 + h1 * 0.0078) * envScale;
      float core = 1.0 - smoothstep(r * 0.28, r, length(d));
      float along = dot(d, trailDir);
      float lateral = abs(dot(d, sideDir));
      float trailLength = r * (7.0 + h2 * 10.0);
      float tailWidth = r * mix(0.82, 0.30, clamp(along / max(trailLength, 0.0001), 0.0, 1.0));
      float trail = exp(-pow(lateral / max(tailWidth, 0.0001), 2.0) * 1.8)
        * (1.0 - smoothstep(r * 0.25, trailLength, along))
        * step(0.0, along) * exp(-max(along, 0.0) / max(trailLength * 0.55, 0.0001));
      float halo = exp(-dot(d, d) / max(r * r * 22.0, 0.00001)) * 0.26;
      float flicker = 0.68 + 0.32 * sin(t * (3.2 + h1 * 3.0) + fi * 8.1);
      float particle = clamp((core * 1.0 + trail * 0.94 + halo) * flicker, 0.0, 1.0);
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
      float sparkAlong = dot(d, trailDir);
      float sparkAcross = abs(dot(d, sideDir));
      float sparkTrail = exp(-pow(sparkAcross / max(r * 0.36, 0.0001), 2.0))
        * (1.0 - smoothstep(r, r * 5.0, sparkAlong)) * step(0.0, sparkAlong);
      spark = max(spark, sparkTrail * 0.42);
      spark *= 0.45 + 0.55 * sin(t * 6.0 + fj * 11.0);
      rgbSum += vec3(1.0, 0.72, 0.36) * spark * 0.7;
      alphaSum += spark * 0.7;
      rgbWeight += spark * 0.7;
    }

    float region = regionFade(uv);
    float aOut = clamp(alphaSum * intensity * density * 0.20, 0.0, 0.95) * region;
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
