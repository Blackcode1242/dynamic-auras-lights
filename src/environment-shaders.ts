// Shaders contínuos de ambientação: movimento direcional, transparência e dissipação de borda.
import type { EnvironmentId } from "./environment";
import type { Quality } from "./shared";

const COMMON = `
  uniform vec2 size;
  uniform float time;
  uniform float intensity;
  uniform float speed;
  uniform float density;
  uniform float particleCount;
  uniform float envScale;
  uniform float envRadius;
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
  // Máscara circular com borda irregular: o fade acontece ao redor de toda a área,
  // sem revelar os cantos da textura nem criar um limite quadrado.
  float regionFade(vec2 uv) {
    vec2 radialPx = (uv - vec2(0.5)) * size;
    float edgeDistance = envRadius - length(radialPx);
    float feather = max(24.0, envFeather);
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
    vec2 rise = vec2(0.0, -1.0);
    vec2 source = vec2(aspect * 0.5, 0.5);
    float plumeRadius = envRadius / max(size.y, 1.0);
    float plumeLength = plumeRadius * 0.84;
    float windSide = clamp(wind.x, -1.0, 1.0);
    float flowTime = t * 0.12;
    float bodySum = 0.0;
    float edgeSum = 0.0;
    float detailSum = 0.0;

    // Coluna contínua: nasce estreita no centro e alarga/ondula conforme ganha altura.
    float height = dot(source - p, rise) / max(plumeLength, 0.0001);
    float bend = windSide * pow(max(height, 0.0), 1.45) * plumeLength * 0.58;
    float lateral = (p.x - source.x) - bend;
    float stemWidth = plumeRadius * (0.055 + max(height, 0.0) * 0.145) * envScale;
    float stemNoise = fbm(vec2(lateral / max(stemWidth * 2.0, 0.0001) + seed * 0.013,
      height * 5.5 - flowTime + seed * 0.021));
    float stemEdge = 1.0 - smoothstep(stemWidth * (0.55 + stemNoise * 0.8),
      stemWidth * (1.45 + stemNoise), abs(lateral));
    float stemLife = smoothstep(0.015, 0.12, height) * (1.0 - smoothstep(0.84, 1.04, height));
    float stem = stemEdge * stemLife;
    bodySum += stem * (0.55 + stemNoise * 0.45);
    edgeSum += stemEdge * (1.0 - stemLife) * 0.12;
    detailSum += stem * stemNoise;

    // Bolsões de fumaça são emitidos sequencialmente da mesma origem e ganham volume.
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float h1 = hash(fi * 17.3 + seed);
      float h2 = hash(fi * 29.1 + seed + 5.7);
      float h3 = hash(fi * 41.7 + seed + 12.4);
      float age = fract(t * (0.062 + h1 * 0.018) + fi * 0.19 + h2 * 0.035);
      float life = smoothstep(0.0, 0.10, age) * (1.0 - smoothstep(0.82, 1.0, age));
      float riseDistance = age * plumeLength * (0.72 + h1 * 0.12);
      float driftDistance = pow(age, 1.38) * plumeLength * (0.20 + abs(windSide) * 0.38);
      float sway = sin(t * (0.17 + h3 * 0.12) + fi * 2.4 + age * 5.0) * plumeRadius * 0.045;
      vec2 center = source + rise * riseDistance + vec2(windSide * driftDistance + sway, 0.0);
      float puffSize = plumeRadius * (0.075 + age * 0.20) * envScale * (0.84 + h3 * 0.34);
      vec2 delta = p - center;
      vec2 local = vec2(delta.x / max(puffSize * (0.78 + age * 0.22), 0.0001),
        dot(delta, rise) / max(puffSize * (1.18 + h3 * 0.32), 0.0001));
      float warpTime = t * (0.035 + h1 * 0.018);
      vec2 warp = vec2(fbm(local * 1.35 + vec2(warpTime + h2 * 8.0, h1 * 13.0)),
        fbm(local * 1.35 + vec2(7.3 + h3 * 9.0, -warpTime + h2 * 11.0))) - vec2(0.5);
      vec2 warped = local + warp * (0.78 + age * 0.34);
      float broad = fbm(warped * 1.35 + vec2(t * 0.018 + fi * 6.1, h2 * 7.0));
      float medium = fbm(warped * 3.0 + vec2(-t * 0.032 + h1 * 12.0, fi * 4.7));
      float fine = fbm(warped * 5.9 + vec2(t * 0.055 + h3 * 8.0, fi * 9.2));
      float cloudField = broad * 0.56 + medium * 0.31 + fine * 0.13;
      float irregularRadius = length(warped) + (medium - 0.5) * 0.40
        + (broad - 0.5) * 0.22 + (fine - 0.5) * 0.12;
      float silhouette = 1.0 - smoothstep(0.82, 1.72, irregularRadius);
      float body = smoothstep(0.30, 0.61, cloudField) * silhouette;
      float outerBillow = smoothstep(0.22, 0.49, cloudField)
        * (1.0 - smoothstep(1.02, 1.82, irregularRadius));
      bodySum += body * life * (0.84 + h1 * 0.16);
      edgeSum += outerBillow * life * (0.25 + fine * 0.42);
      detailSum += body * (1.0 - smoothstep(0.42, 0.74, medium)) * life;
    }

    float sourceGlow = exp(-dot(p - source, p - source) / max(plumeRadius * plumeRadius * 0.014, 0.00001));
    float alpha = clamp((bodySum * 0.19 + edgeSum * 0.068 + sourceGlow * 0.035)
      * density * intensity, 0.0, 0.94);
    alpha *= regionFade(uv);
    float innerLight = clamp(detailSum * 0.045 + stem * 0.025, 0.0, 0.16);
    vec3 smokeColor = mix(envColor * 0.88, vec3(0.94, 0.94, 0.92), innerLight);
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
    float alphaSum = 0.0;
    vec3 colorSum = vec3(0.0);
    vec2 wind = normalize(envDirection + vec2(0.0001, 0.0001));
    vec2 crossWind = vec2(-wind.y, wind.x);
    for (int i = 0; i < 44; i++) {
      float fi = float(i);
      float h1 = hash(fi * 7.13 + seed);
      float h2 = hash(fi * 19.71 + seed + 2.0);
      float h3 = hash(fi * 29.17 + seed + 7.0);
      float active = step(fi + 0.5, particleCount * LEAF_PARTICLE_MAX);
      float phase = fract(t * (0.055 + h1 * 0.045) + h2);
      float fallDistance = phase * (0.22 + h3 * 0.12) * envScale;
      float sway = sin(phase * (5.5 + h1 * 2.7) + h2 * 6.283) * (0.035 + h3 * 0.035);
      sway += sin(phase * 17.0 + h1 * 18.0) * 0.012;
      vec2 pos = fract(vec2(h1, h2) + vec2(0.0, fallDistance)
        + wind * (phase * (0.06 + h3 * 0.10)) + crossWind * sway);
      vec2 d = uv - pos;
      d -= floor(d + 0.5);
      // Cada folha tomba e gira no próprio eixo enquanto cai.
      float spin = sin(phase * (5.0 + h1 * 3.0) + h2 * 6.283) * 1.65
        + cos(phase * 9.0 + h3 * 6.283) * 0.38 + (h1 - 0.5) * 0.65;
      float cs = cos(spin), sn = sin(spin);
      vec2 q = vec2(d.x * cs - d.y * sn, d.x * sn + d.y * cs);
      q *= vec2(1.0 / (0.022 * envScale), 1.0 / (0.0108 * envScale));
      // Lâmina lanceolada, estreita no centro e afilada nas duas pontas.
      float along = abs(q.x);
      float taper = sqrt(max(0.0, 1.0 - along * along));
      float edgeRipple = sin(q.x * 30.0 + h1 * 6.283) * 0.026
        + sin(q.x * 51.0 + h2 * 6.283) * 0.012;
      float halfWidth = taper * (0.33 + h3 * 0.09) + (1.0 - along) * 0.055 + edgeRipple;
      float silhouette = (1.0 - smoothstep(halfWidth - 0.035, halfWidth + 0.035, abs(q.y)))
        * (1.0 - smoothstep(0.88, 1.0, along));
      float leaf = silhouette * (1.0 - smoothstep(0.91, 1.0, along));
      // Nervura central e pequenas veias laterais.
      float midrib = (1.0 - smoothstep(0.018, 0.045, abs(q.y)))
        * (1.0 - smoothstep(0.55, 0.94, along));
      float sideA = abs(q.y - (0.075 + along * 0.20));
      float sideB = abs(q.y + (0.075 + along * 0.20));
      float veins = (1.0 - smoothstep(0.012, 0.032, min(sideA, sideB)))
        * (1.0 - smoothstep(0.20, 0.85, along)) * silhouette;
      float leafAlpha = leaf * active * (0.70 + 0.30 * h1);
      vec3 leafTone = envColor * (0.68 + 0.48 * h3);
      vec3 veinTone = mix(leafTone, vec3(0.88, 0.78, 0.42), 0.18);
      colorSum += leafTone * leafAlpha + veinTone * (midrib * 0.23 + veins * 0.10) * active;
      alphaSum += leafAlpha;
    }
    float aOut = clamp(alphaSum * intensity * 0.34, 0.0, 0.88) * regionFade(uv);
    vec3 c = colorSum / max(alphaSum + 0.0001, 0.0001);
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
      float active = step(fi + 0.5, particleCount * DUST_PARTICLE_MAX);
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
      sum += (core + halo) * depth * twinkle * active;
    }
    float aOut = clamp(sum * intensity * 0.34, 0.0, 0.72) * regionFade(uv);
    return half4(envColor * aOut, aOut);
  }`,

  embers: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = mod(time, 4096.0) * speed;
    vec2 riseDir = normalize(vec2(0.0, -1.0) + envDirection * 0.42);
    vec2 trailDir = -riseDir;
    vec2 sideDir = vec2(-riseDir.y, riseDir.x);
    float rgbWeight = 0.0;
    vec3 rgbSum = vec3(0.0);
    float alphaSum = 0.0;
    // Brasas maiores: gotas, lascas e grãos irregulares em tamanhos variados.
    for (int i = 0; i < 34; i++) {
      float fi = float(i);
      float h1 = hash(fi * 5.13 + seed);
      float h2 = hash(fi * 11.73 + seed + 6.0);
      float h3 = hash(fi * 17.91 + seed + 13.0);
      float active = step(fi + 0.5, particleCount * EMBER_PARTICLE_MAX);
      float rate = 0.085 + h1 * 0.095;
      float age = fract(t * rate + h2);
      float lifeEnd = 0.48 + h3 * 0.48;
      float travelDistance = 0.20 + h2 * 0.42;
      float sway = sin(t * (0.16 + h2 * 0.24) + fi * 3.1) * (0.008 + h3 * 0.016);
      vec2 pos = fract(vec2(h1, h2) + riseDir * (age * travelDistance) + sideDir * sway * age);
      float lifeFade = 1.0 - smoothstep(lifeEnd - 0.14, lifeEnd, age);
      vec2 d = uv - pos;
      d -= floor(d + 0.5);
      float sizeJitter = 0.58 + pow(h1, 1.35) * 1.70;
      float r = (0.0040 + h2 * 0.0080) * envScale * sizeJitter;
      vec2 axis = normalize(trailDir + sideDir * ((h3 - 0.5) * 0.72));
      vec2 acrossAxis = vec2(-axis.y, axis.x);
      float along = dot(d, axis) / max(r * (1.8 + h3 * 1.5), 0.0001);
      float across = dot(d, acrossAxis) / max(r * (0.48 + h2 * 0.52), 0.0001);
      float form = floor(h3 * 3.0);
      float roundForm = sqrt(max(0.0, 1.0 - along * along)) * 0.78;
      float shardForm = (1.0 - abs(along)) * 0.58 + 0.025;
      float flameForm = (1.0 - abs(along)) * (0.34 + 0.55 * max(along, 0.0)) + 0.025;
      float halfWidth = mix(roundForm, shardForm, step(1.0, form));
      halfWidth = mix(halfWidth, flameForm, step(2.0, form));
      float edgeNoise = sin(along * 13.0 + fi * 4.2) * 0.055 + sin(along * 27.0 + h1 * 9.0) * 0.026;
      float body = (1.0 - smoothstep(halfWidth - 0.08, halfWidth + 0.08, abs(across) + edgeNoise))
        * (1.0 - smoothstep(0.82, 1.0, abs(along)));
      float core = body * (0.72 + 0.28 * h1);
      float tailProgress = clamp(along + 0.12, 0.0, 1.0);
      float tailWidth = mix(0.24, 0.055, tailProgress) * (0.82 + 0.30 * sin(along * 18.0 + fi));
      float trail = exp(-pow(across / max(tailWidth, 0.02), 2.0) * 1.65)
        * (1.0 - smoothstep(0.05, 1.05, along))
        * step(0.02, along) * (1.0 - 0.35 * abs(sin(along * 21.0 + h2 * 8.0)));
      float halo = exp(-dot(d, d) / max(r * r * 28.0, 0.00001)) * 0.18;
      float flicker = 0.62 + 0.38 * sin(t * (3.0 + h1 * 4.0) + fi * 8.1);
      float particle = clamp((core * 1.25 + trail * 0.95 + halo * 1.20) * flicker, 0.0, 1.0) * active * lifeFade;
      vec3 hot = mix(envColor * (0.88 + 0.52 * h2), vec3(1.0, 0.84 + h3 * 0.12, 0.42), core * 0.92);
      rgbSum += hot * particle;
      alphaSum += particle;
      rgbWeight += particle;
    }
    // Fagulhas menores e rápidas, com trajetórias próprias e rastros curtos.
    for (int j = 0; j < 14; j++) {
      float fj = float(j);
      float h1 = hash(fj * 13.7 + seed + 31.0);
      float h2 = hash(fj * 8.9 + seed + 53.0);
      float h3 = hash(fj * 6.3 + seed + 71.0);
      float active = step(fj + 0.5, particleCount * SPARK_PARTICLE_MAX);
      float rate = 0.18 + h1 * 0.18;
      float age = fract(t * rate + h2);
      float lifeEnd = 0.38 + h3 * 0.58;
      float travelDistance = 0.12 + h2 * 0.48;
      vec2 pos = fract(vec2(h1, h2) + riseDir * (age * travelDistance)
        + sideDir * sin(t * (0.5 + h2) + fj * 4.0) * 0.022 * age);
      float lifeFade = 1.0 - smoothstep(lifeEnd - 0.12, lifeEnd, age);
      vec2 d = uv - pos;
      d -= floor(d + 0.5);
      float r = (0.0016 + pow(h1, 1.7) * 0.0034) * envScale;
      float angle = (h3 - 0.5) * 1.35;
      vec2 sparkAxis = normalize(trailDir + sideDir * angle);
      vec2 sparkSide = vec2(-sparkAxis.y, sparkAxis.x);
      float along = dot(d, sparkAxis) / max(r * 5.0, 0.0001);
      float across = dot(d, sparkSide) / max(r * 0.42, 0.0001);
      float width = (1.0 - abs(along)) * (0.35 + 0.35 * h2) + 0.025;
      float sparkBody = (1.0 - smoothstep(width - 0.08, width + 0.08, abs(across)))
        * (1.0 - smoothstep(0.78, 1.0, abs(along)));
      float spark = max(sparkBody, exp(-dot(d, d) / max(r * r * 2.6, 0.00001)) * 0.52);
      spark *= (0.48 + 0.52 * sin(t * (5.0 + h2 * 5.0) + fj * 11.0)) * active * lifeFade;
      rgbSum += vec3(1.0, 0.76 + h3 * 0.16, 0.34) * spark * 0.88;
      alphaSum += spark * 0.88;
      rgbWeight += spark * 0.88;
    }
    float region = regionFade(uv);
    float aOut = clamp(alphaSum * intensity * 0.25, 0.0, 0.98) * region;
    vec3 c = rgbSum / max(rgbWeight + 0.0001, 0.0001);
    return half4(c * aOut, aOut);
  }`,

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
    .replace("j < 14", `j < ${particleCounts.sparks}`)
    .replaceAll("LEAF_PARTICLE_MAX", `${particleCounts.leaves}.0`)
    .replaceAll("DUST_PARTICLE_MAX", `${particleCounts.dust}.0`)
    .replaceAll("EMBER_PARTICLE_MAX", `${particleCounts.embers}.0`)
    .replaceAll("SPARK_PARTICLE_MAX", `${particleCounts.sparks}.0`);
  return `${COMMON}\n${body}`;
}
