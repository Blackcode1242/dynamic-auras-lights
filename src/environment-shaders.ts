// Shaders contínuos de ambientação: movimento direcional, transparência e dissipação de borda.
// Todos os efeitos usam coordenadas em "casas do grid" (gridPx), então o tamanho das partículas
// não muda com o raio da região, e a quantidade cresce com a área.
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

  // Tamanho de uma casa do grid em pixels (derivado do fade, que é 1.15 * dpi).
  // Todas as coordenadas "wp" abaixo estão em casas do grid: o tamanho das partículas
  // continua o mesmo ao mudar o raio da região, e a quantidade cresce com a área.
  float gridPx() { return max(envFeather / 1.15, 8.0); }
  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  // Cor pré-multiplicada válida (rgb nunca maior que alpha).
  half4 finish(vec3 premult, float a) {
    float aa = clamp(a, 0.0, 1.0);
    return half4(min(premult, vec3(aa)), aa);
  }
  // Campo de partículas flutuantes em células. Retorna (brilho, brilho em cruz).
  vec2 moteField(vec2 wp, float sc, float rad, float t, float lseed, float presence, vec2 drift, float soft) {
    vec2 p = wp * sc - drift * (t * sc);
    vec2 base = floor(p);
    vec2 f = fract(p);
    float glow = 0.0;
    float glint = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cell = base + nb + vec2(lseed, lseed * 1.7);
        vec2 h = hash22(cell);
        float present = step(1.0 - presence, hash12(cell + vec2(11.3, 4.1)));
        float ph = h.x * 6.2831;
        vec2 pos = vec2(0.5) + vec2(0.30 * sin(t * (0.35 + h.y * 0.5) + ph),
          0.30 * cos(t * (0.28 + h.x * 0.5) + ph * 1.7));
        vec2 d = nb + pos - f;
        float r = min(rad * (0.45 + 0.9 * h.y), 0.22);
        float dd = dot(d, d);
        float core = 1.0 - smoothstep(r * (1.0 - soft), r, sqrt(dd));
        float halo = exp(-dd / max(r * r * 6.0, 0.00001)) * 0.22;
        float tw = 0.25 + 0.75 * (0.5 + 0.5 * sin(t * (0.8 + h.x * 1.6) + ph * 3.0));
        glow += present * tw * (core + halo);
        float gx = exp(-abs(d.x) / max(r * 0.22, 0.00001)) * exp(-abs(d.y) / max(r * 2.2, 0.00001));
        float gy = exp(-abs(d.y) / max(r * 0.22, 0.00001)) * exp(-abs(d.x) / max(r * 2.2, 0.00001));
        glint += present * (gx + gy) * tw * tw * tw * step(0.78, h.y);
      }
    }
    return vec2(glow, glint);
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
    edgeSum += stemEdge * stemLife * 0.12;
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
  fog: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    float sc = 0.34 / max(envScale, 0.3);
    vec2 p = wp * sc + vec2(seed * 0.013, seed * 0.007);
    vec2 flow = axis * t * 0.055;
    // Domain warping: a neblina rola e se dobra sobre si mesma.
    vec2 q = vec2(fbm(p + flow), fbm(p + vec2(5.2, 1.3) - flow * 0.7));
    vec2 w = p + (q - 0.5) * 2.2;
    float f1 = fbm(w - flow * 1.3);
    float f2 = fbm(w * 1.9 + vec2(3.7, 8.1) + flow * 0.8 + (q - 0.5));
    float dens = f1 * 0.72 + f2 * 0.34;
    float lo = 0.52 - 0.10 * density;
    float hi = 0.78 - 0.04 * density;
    float body = smoothstep(lo, hi, dens);
    // Sombreamento: luz vinda do alto/esquerda faz os bancos parecerem ter volume.
    float lit = 0.0;
    if (QLEVEL > 1.5) {
      float f1b = fbm(w - flow * 1.3 + vec2(0.07, 0.07));
      lit = clamp((f1 - f1b) * 8.0, -1.0, 1.0);
    }
    // Véus finos que correm em sentido oposto.
    float wisps = 0.0;
    if (QLEVEL > 1.5) wisps = smoothstep(0.56, 0.90, fbm(w * 2.6 + flow * -2.4 + vec2(9.0, 2.0))) * 0.32;
    vec3 fogCol = envColor * (0.88 + 0.26 * lit) + vec3(0.05) * body;
    float a = clamp(body * 0.80 + wisps * (1.0 - body * 0.6), 0.0, 1.0) * intensity;
    float k = regionFade(uv);
    return finish(fogCol * (a * k), a * k);
  }`,

  "light-rays": `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    vec2 centered = uv - 0.5;
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    vec2 side = vec2(-axis.y, axis.x);
    float t = mod(time, 4096.0) * speed;
    // A fonte fica fora da região, "atrás" da direção da luz; os feixes se abrem em leque.
    vec2 v = centered - (-axis * 0.80);
    float along = dot(v, axis);
    float lat = dot(v, side);
    float ang = lat / max(along, 0.05);
    float dist = length(v);
    float freq = 6.5 * (0.70 + 0.30 * density) / max(envScale, 0.3);
    float n1 = fbm(vec2(ang * freq + seed * 0.011, t * 0.06));
    float n2 = vnoise(vec2(ang * freq * 3.3 + 4.7, t * 0.10 + 1.3));
    float n3 = vnoise(vec2(ang * freq * 9.0 + 2.1, t * 0.17 + 6.0));
    float shafts = smoothstep(0.36, 0.58, n1 * 0.65 + n2 * 0.35);
    shafts = shafts * (0.60 + 0.40 * n3);
    float breathe = 0.82 + 0.18 * sin(t * 0.55 + ang * 3.0 + seed * 0.02);
    float reach = exp(-max(along - 0.30, 0.0) * 0.65);
    float lead = smoothstep(0.26, 0.58, along);
    float beam = shafts * breathe * reach * lead;
    // Poeira brilhando dentro dos feixes (aparece só onde há luz).
    vec2 motes = moteField(wp, 2.3, 0.05 * envScale, t, 7.0, 0.55, axis * 0.05, 0.6);
    vec2 motes2 = moteField(wp, 4.2, 0.04 * envScale, t, 23.0, 0.45, axis * 0.03, 0.5);
    float inBeam = clamp(beam * 2.6, 0.0, 1.0);
    float dustLit = (motes.x * 0.55 + motes2.x * 0.35) * inBeam + motes.y * inBeam * 0.9;
    vec3 warm = vec3(1.0, 0.96, 0.84);
    vec3 tone = mix(warm, envColor, smoothstep(0.25, 1.35, dist));
    float haze = exp(-dist * dist * 2.4) * 0.05;
    float a = (beam * 0.95 + dustLit * 0.60 + haze) * (0.55 + 0.45 * density) * intensity;
    float k = regionFade(uv);
    return finish(tone * (a * k), a * k);
  }`,

  leaves: `
  vec2 leafShape(vec2 q, float h1, float h2, float h3) {
    float along = abs(q.x);
    float taper = sqrt(max(0.0, 1.0 - along * along));
    float edgeRipple = sin(q.x * 30.0 + h1 * 6.283) * 0.026 + sin(q.x * 51.0 + h2 * 6.283) * 0.012;
    float halfWidth = taper * (0.36 + h3 * 0.10) + (1.0 - min(along, 1.0)) * 0.055 + edgeRipple;
    float sil = (1.0 - smoothstep(halfWidth - 0.04, halfWidth + 0.04, abs(q.y)))
      * (1.0 - smoothstep(0.86, 1.0, along));
    float midrib = (1.0 - smoothstep(0.018, 0.05, abs(q.y))) * (1.0 - smoothstep(0.55, 0.94, along));
    float sideA = abs(q.y - (0.075 + along * 0.20));
    float sideB = abs(q.y + (0.075 + along * 0.20));
    float veins = (1.0 - smoothstep(0.012, 0.034, min(sideA, sideB))) * (1.0 - smoothstep(0.20, 0.85, along));
    return vec2(sil, clamp(midrib * 0.9 + veins * 0.45, 0.0, 1.0) * sil);
  }
  void leafLayer(vec2 wp, float sc, float fall, float rad, float presence, float lseed, float t,
                 float dim, inout vec4 acc, inout float shadowAcc) {
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    vec2 side = vec2(-axis.y, axis.x);
    vec2 p = wp * sc - axis * (t * fall * sc);
    vec2 base = floor(p);
    vec2 f = fract(p);
    vec3 toneA = envColor;
    vec3 toneB = vec3(envColor.r * 1.12, envColor.g * 0.60, envColor.b * 0.55);
    vec3 toneC = vec3(envColor.r * 0.78, envColor.g * 1.03, envColor.b * 0.62);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cell = base + nb + vec2(lseed, lseed * 1.3);
        vec2 h = hash22(cell);
        float h3 = hash12(cell + vec2(7.7, 2.9));
        float present = step(1.0 - presence, hash12(cell + vec2(3.1, 13.7)));
        float ph = h.x * 6.2831;
        // Planeio lateral: a folha balança de um lado para o outro enquanto cai.
        vec2 pos = vec2(0.5) + (h - 0.5) * 0.30
          + side * (sin(t * (0.9 + h.y * 0.8) + ph) * 0.22)
          + axis * (cos(t * (0.7 + h.x * 0.6) + ph) * 0.08);
        vec2 d = f - (nb + pos);
        float spin = sin(t * (0.5 + h.y * 0.7) + ph) * 1.6 + (h3 - 0.5) * 3.0 + t * 0.15 * (h.x - 0.5);
        float cs = cos(spin);
        float sn = sin(spin);
        vec2 r = vec2(d.x * cs - d.y * sn, d.x * sn + d.y * cs);
        // Tombo em 3D: a folha afina quando fica de lado e escurece/clareia ao virar.
        float flip = cos(t * (0.8 + h.x * 1.1) + ph * 2.0);
        float squash = 0.32 + 0.68 * abs(flip);
        float lr = min(rad * (0.7 + 0.6 * h3), 0.34);
        vec2 q = vec2(r.x / lr, r.y / (lr * 0.95 * squash));
        vec2 ls = leafShape(q, h.x, h.y, h3);
        // Sombra projetada, deslocada na tela.
        vec2 ds = d - vec2(0.45, 0.60) * lr;
        vec2 rs = vec2(ds.x * cs - ds.y * sn, ds.x * sn + ds.y * cs);
        float sh = leafShape(vec2(rs.x / lr, rs.y / (lr * 0.95 * squash)), h.x, h.y, h3).x;
        vec3 tone = mix(mix(toneA, toneB, clamp(h3 * 2.0, 0.0, 1.0)), toneC, clamp(h3 * 2.0 - 1.0, 0.0, 1.0));
        float shade = 0.62 + 0.38 * (0.5 + 0.5 * flip);
        vec3 col = tone * shade;
        col = mix(col, col * 1.35 + vec3(0.06), ls.y * 0.5);
        float al = ls.x * present * (0.75 + 0.25 * h.x) * dim;
        acc.rgb += col * al;
        acc.a += al;
        shadowAcc += sh * present * dim;
      }
    }
  }
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    float pres = clamp(particleCount * 0.85 + 0.03, 0.03, 0.95);
    vec4 acc = vec4(0.0);
    float shadowAcc = 0.0;
    leafLayer(wp, 1.30, 0.50, 0.20 * envScale, pres, 11.0, t, 0.75, acc, shadowAcc);
    if (QLEVEL > 1.5) leafLayer(wp, 0.85, 0.75, 0.25 * envScale, pres * 0.8, 31.0, t, 1.0, acc, shadowAcc);
    if (QLEVEL > 2.5) leafLayer(wp, 0.60, 1.10, 0.31 * envScale, pres * 0.5, 53.0, t, 0.65, acc, shadowAcc);
    float a = clamp(acc.a, 0.0, 1.0);
    vec3 col = acc.rgb / max(acc.a, 0.0001);
    float sh = clamp(shadowAcc, 0.0, 1.0) * 0.30;
    float k = intensity * regionFade(uv);
    float aOut = min((a + sh * (1.0 - a)) * k, 1.0);
    return finish(col * (a * k), aOut);
  }`,

  dust: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    vec2 drift = normalize(envDirection + vec2(0.0001, 0.0001)) * 0.10;
    float pres = clamp(particleCount * 0.9 + 0.04, 0.04, 0.95);
    // Três profundidades: fundo (pontinhos), meio (cintilam em cruz) e frente (desfoque de lente).
    vec2 dFar = moteField(wp, 3.4, 0.060 * envScale, t, 3.0, pres, drift * 0.6, 0.55);
    vec2 dMid = vec2(0.0);
    vec2 dNear = vec2(0.0);
    if (QLEVEL > 1.5) dMid = moteField(wp, 1.9, 0.085 * envScale, t, 17.0, pres * 0.85, drift, 0.50);
    if (QLEVEL > 2.5) dNear = moteField(wp, 0.9, 0.170 * envScale, t, 41.0, pres * 0.45, drift * 1.5, 0.92);
    float glow = dFar.x * 0.55 + dMid.x * 0.85 + dNear.x * 0.30;
    float sparkle = dFar.y * 0.35 + dMid.y * 0.95;
    float a = (glow + sparkle) * intensity;
    vec3 tone = mix(envColor, vec3(1.0), 0.16 + clamp(sparkle, 0.0, 1.0) * 0.55);
    float k = regionFade(uv);
    return finish(tone * (a * k), a * k);
  }`,

  embers: `
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    float t = mod(time, 4096.0) * speed;
    vec2 riseDir = normalize(vec2(0.0, -1.0) + envDirection * 0.42);
    vec2 trailDir = -riseDir;
    vec2 sideDir = vec2(-riseDir.y, riseDir.x);
    float rgbWeight = 0.0;
    float visFrac = clamp(2.0 * envRadius / max(size.x, 1.0) * 1.04, 0.25, 1.0);
    vec3 rgbSum = vec3(0.0);
    float alphaSum = 0.0;
    // Brasas maiores: gotas, lascas e grãos irregulares em tamanhos variados.
    for (int i = 0; i < EMBER_I; i++) {
      float fi = float(i);
      float h1 = hash(fi * 5.13 + seed);
      float h2 = hash(fi * 11.73 + seed + 6.0);
      float h3 = hash(fi * 17.91 + seed + 13.0);
      float active = step(fi + 0.5, particleCount * EMBER_F);
      float rate = 0.085 + h1 * 0.095;
      float age = fract(t * rate + h2);
      float lifeEnd = 0.48 + h3 * 0.48;
      float travelDistance = 0.20 + h2 * 0.42;
      float sway = sin(t * (0.16 + h2 * 0.24) + fi * 3.1) * (0.008 + h3 * 0.016);
      vec2 pos = fract(vec2(h1, h2) + riseDir * (age * travelDistance) + sideDir * sway * age);
      pos = vec2(0.5) + (pos - vec2(0.5)) * visFrac;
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
      float halo = exp(-dot(d, d) / max(r * r * 28.0, 0.00001)) * 0.30
        + exp(-dot(d, d) / max(r * r * 170.0, 0.00001)) * 0.16;
      float flicker = 0.62 + 0.38 * sin(t * (3.0 + h1 * 4.0) + fi * 8.1);
      float particle = clamp((core * 1.25 + trail * 0.95 + halo * 1.20) * flicker, 0.0, 1.0) * active * lifeFade;
      vec3 warmTone = envColor * (0.95 + 0.45 * h2);
      vec3 coolTone = envColor * (0.50 + 0.40 * h2) * vec3(1.0, 0.70, 0.52);
      vec3 hot = mix(mix(vec3(1.0, 0.92, 0.62), warmTone, smoothstep(0.0, 0.35, age)),
        coolTone, smoothstep(0.35, 0.95, age));
      hot = mix(hot, vec3(1.0, 0.90, 0.58), core * 0.40 * (1.0 - age));
      rgbSum += hot * particle;
      alphaSum += particle;
      rgbWeight += particle;
    }
    // Fagulhas menores e rápidas, com trajetórias próprias e rastros curtos.
    for (int j = 0; j < SPARK_I; j++) {
      float fj = float(j);
      float h1 = hash(fj * 13.7 + seed + 31.0);
      float h2 = hash(fj * 8.9 + seed + 53.0);
      float h3 = hash(fj * 6.3 + seed + 71.0);
      float active = step(fj + 0.5, particleCount * SPARK_F);
      float rate = 0.18 + h1 * 0.18;
      float age = fract(t * rate + h2);
      float lifeEnd = 0.38 + h3 * 0.58;
      float travelDistance = 0.12 + h2 * 0.48;
      vec2 pos = fract(vec2(h1, h2) + riseDir * (age * travelDistance)
        + sideDir * sin(t * (0.5 + h2) + fj * 4.0) * 0.022 * age);
      pos = vec2(0.5) + (pos - vec2(0.5)) * visFrac;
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
    float heatBase = clamp(dot(uv - vec2(0.5), -riseDir) * 1.5 + 0.55, 0.0, 1.0);
    float heat = heatBase * heatBase * (0.82 + 0.18 * fbm(uv * 4.0 + vec2(0.0, t * 0.6))) * 0.050;
    rgbSum += envColor * heat;
    alphaSum += heat;
    rgbWeight += heat;
    float region = regionFade(uv);
    float aOut = clamp(alphaSum * intensity * 0.25, 0.0, 0.98) * region;
    vec3 c = rgbSum / max(rgbWeight + 0.0001, 0.0001);
    return half4(c * aOut, aOut);
  }`,

  fireflies: `
  vec4 flyLayer(vec2 wp, float sc, float rad, float presence, float lseed, float t) {
    vec2 p = wp * sc + vec2(lseed * 1.3, lseed * 0.7);
    vec2 base = floor(p);
    vec2 f = fract(p);
    vec3 rgb = vec3(0.0);
    float al = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cell = base + nb;
        vec2 h = hash22(cell + vec2(lseed, lseed * 0.43));
        float h3 = hash12(cell + vec2(9.1, 3.7));
        float present = step(1.0 - presence, hash12(cell + vec2(lseed + 6.1, 1.9)));
        float ph = h.x * 6.2831;
        vec2 pos = vec2(0.5) + vec2(
          0.26 * sin(t * (0.20 + h.y * 0.22) + ph) + 0.12 * sin(t * (0.55 + h3 * 0.40) + ph * 2.3),
          0.26 * cos(t * (0.17 + h.x * 0.20) + ph * 1.4) + 0.12 * cos(t * (0.50 + h.y * 0.40) + ph));
        // Três jeitos de piscar: pulso suave, pisca longo e pisca duplo.
        float ty = floor(h3 * 3.0);
        float c1 = fract(t * (0.16 + h.y * 0.08) + h.x);
        float c2 = fract(t * (0.14 + h.y * 0.06) + h.x);
        float e0 = 0.18 + 0.82 * pow(max(0.5 + 0.5 * sin(t * (0.9 + h.y * 0.6) + ph), 0.0), 3.0);
        float e1 = smoothstep(0.0, 0.06, c1) * (1.0 - smoothstep(0.22, 0.42, c1));
        float e2 = max(smoothstep(0.0, 0.03, c2) * (1.0 - smoothstep(0.07, 0.13, c2)),
          smoothstep(0.18, 0.21, c2) * (1.0 - smoothstep(0.25, 0.32, c2)));
        float env = mix(mix(e0, e1, step(1.0, ty)), e2, step(2.0, ty));
        vec2 d = nb + pos - f;
        float dd = dot(d, d);
        float r = min(rad * (0.7 + 0.6 * h.y), 0.16);
        float core = exp(-dd / max(r * r * 0.55, 0.00001));
        float halo = exp(-dd / max(r * r * 14.0, 0.00001)) * 0.38;
        float b = env * present;
        vec3 tint = mix(envColor, vec3(1.0, 0.97, 0.70), core * 0.55);
        rgb += tint * (core * 1.1 + halo) * b;
        al += (core + halo) * b;
      }
    }
    return vec4(rgb, al);
  }
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    float pr = clamp(density * 0.36, 0.04, 0.90);
    vec4 s = flyLayer(wp, 2.6, 0.105 * envScale, pr, 3.0, t);
    if (QLEVEL > 1.5) s += flyLayer(wp, 1.4, 0.125 * envScale, pr * 0.8, 19.0, t);
    if (QLEVEL > 2.5) s += flyLayer(wp, 0.9, 0.170 * envScale, pr * 0.5, 47.0, t) * 0.55;
    float k = intensity * regionFade(uv);
    return finish(s.rgb * k, s.a * k);
  }`,

  snow: `
  float flakeLayer(vec2 wp, float sc, float fall, float rad, float soft, float rim,
                   float presence, float lseed, float t) {
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    vec2 side = vec2(-axis.y, axis.x);
    vec2 p = wp * sc - axis * (t * fall * sc);
    vec2 base = floor(p);
    vec2 f = fract(p);
    float acc = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cell = base + nb + vec2(lseed, lseed * 1.9);
        vec2 h = hash22(cell);
        float present = step(1.0 - presence, hash12(cell + vec2(5.7, 19.1)));
        float ph = h.x * 6.2831;
        vec2 pos = vec2(0.5) + (h - 0.5) * 0.34
          + side * (sin(t * (0.55 + h.y * 0.9) + ph) * 0.20)
          + axis * (sin(t * (0.9 + h.x * 0.7) + ph * 2.0) * 0.05);
        vec2 d = nb + pos - f;
        float r = min(rad * (0.5 + 0.9 * h.y), 0.30);
        float dist = length(d);
        float core = 1.0 - smoothstep(r * (1.0 - soft), r, dist);
        // Anel de bokeh: as mais próximas da "câmera" ficam desfocadas e com borda.
        float ring = smoothstep(r * 0.55, r * 0.94, dist) * (1.0 - smoothstep(r * 0.94, r * 1.04, dist));
        float tw = 0.72 + 0.28 * sin(t * (1.6 + h.x * 2.4) + ph * 3.0);
        acc += (core * (1.0 - 0.45 * rim) + ring * rim * 0.9) * present * tw;
      }
    }
    return acc;
  }
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    float pr = clamp(density * 0.50, 0.05, 0.95);
    float lyF = flakeLayer(wp, 4.2, 0.42, 0.105 * envScale, 0.55, 0.0, pr, 3.0, t);
    float lyM = 0.0;
    float lyN = 0.0;
    if (QLEVEL > 1.5) lyM = flakeLayer(wp, 2.4, 0.70, 0.140 * envScale, 0.45, 0.0, pr * 0.9, 17.0, t);
    if (QLEVEL > 2.5) lyN = flakeLayer(wp, 1.10, 1.15, 0.260 * envScale, 0.85, 0.7, pr * 0.60, 41.0, t);
    // Névoa de nevasca: só aparece com densidade alta.
    float haze = 0.0;
    if (QLEVEL > 1.5) {
      float hz = fbm(wp * 0.22 + axis * (t * 0.20) + vec2(seed * 0.01, 3.0));
      haze = smoothstep(0.42, 0.85, hz) * clamp((density - 1.2) * 0.5, 0.0, 0.6);
    }
    vec3 snowCol = mix(envColor, vec3(1.0), 0.55);
    float aF = clamp(lyF, 0.0, 1.0) * 0.70;
    float aM = clamp(lyM, 0.0, 1.0) * 0.95;
    float aN = clamp(lyN, 0.0, 1.0) * 0.75;
    float aH = haze * 0.5;
    float a = aF + aM + aN + aH;
    vec3 rgb = snowCol * (aF + aM) + mix(snowCol, envColor, 0.35) * aN + envColor * aH;
    float k = intensity * regionFade(uv);
    return finish(rgb * k, a * k);
  }`,

  rain: `
  float rainLayer(vec2 wp, float cols, float rows, float spd, float lenG, float wG,
                  float presence, float lseed, float t) {
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    vec2 side = vec2(-axis.y, axis.x);
    float qx = dot(wp, side) * cols;
    float colId = floor(qx);
    float colOff = hash12(vec2(colId, lseed)) * 13.0;
    float qy = (dot(wp, axis) - t * spd) * rows + colOff;
    vec2 cell = vec2(colId, floor(qy));
    vec2 f = vec2(fract(qx), fract(qy));
    vec2 h = hash22(cell + vec2(lseed, lseed * 0.37));
    float present = step(1.0 - presence, hash12(cell + vec2(lseed + 3.3, 8.1)));
    float xPos = 0.2 + 0.6 * h.x;
    float len = min(lenG * rows * (0.55 + 0.45 * h.y), 0.92);
    float y0 = (1.0 - len) * hash12(cell + vec2(41.7, lseed));
    float a = (f.y - y0) / max(len, 0.001);
    float inside = smoothstep(0.0, 0.10, a) * (1.0 - smoothstep(0.90, 1.0, a));
    float dx = abs(f.x - xPos) / cols;
    float line = 1.0 - smoothstep(wG * 0.35, wG, dx);
    float aa = clamp(a, 0.0, 1.0);
    float tail = aa * sqrt(aa);
    return line * inside * tail * present;
  }
  // Anéis de respingo no chão.
  float rippleLayer(vec2 wp, float sc, float rate, float presence, float lseed, float t) {
    vec2 p = wp * sc + vec2(lseed * 1.7, lseed * 0.9);
    vec2 base = floor(p);
    vec2 f = fract(p);
    float acc = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cell = base + nb;
        vec2 h = hash22(cell + vec2(lseed, lseed * 0.7));
        float present = step(1.0 - presence, hash12(cell + vec2(lseed + 2.2, 6.6)));
        float ph = fract(t * rate * (0.65 + 0.7 * h.x) + h.y);
        vec2 c = vec2(0.5) + (hash22(cell + vec2(2.1, 9.3)) - 0.5) * 0.4;
        float d = length(nb + c - f);
        float r = ph * 0.36;
        float w = 0.018 + 0.03 * ph;
        float x1 = (d - r) / w;
        float ringA = exp(-x1 * x1) * (1.0 - ph) * (1.0 - ph);
        float x2 = (d - r * 0.62) / (w * 0.8);
        float ringB = exp(-x2 * x2) * (1.0 - ph) * 0.5 * smoothstep(0.15, 0.4, ph);
        acc += (ringA + ringB) * present;
      }
    }
    return acc;
  }
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    float pr = clamp(density * 0.55, 0.06, 0.97);
    float w = envScale;
    float lyF = rainLayer(wp, 6.0, 2.6, 4.6, 0.26, 0.012 * w, pr, 7.0, t);
    float lyM = 0.0;
    float lyN = 0.0;
    if (QLEVEL > 1.5) lyM = rainLayer(wp, 3.6, 1.7, 6.8, 0.42, 0.016 * w, pr * 0.95, 23.0, t);
    if (QLEVEL > 2.5) lyN = rainLayer(wp, 2.0, 1.1, 9.5, 0.68, 0.022 * w, pr * 0.8, 59.0, t);
    float rip = rippleLayer(wp, 2.2, 0.9, clamp(density * 0.35, 0.05, 0.9), 5.0, t) * 0.55;
    if (QLEVEL > 1.5) rip += rippleLayer(wp, 1.3, 0.7, clamp(density * 0.25, 0.04, 0.8), 29.0, t) * 0.45;
    float mist = 0.0;
    if (QLEVEL > 1.5) {
      mist = smoothstep(0.45, 0.90, fbm(wp * 0.30 + axis * (t * 0.35) + vec2(seed * 0.01, 4.0)))
        * clamp(0.18 + (density - 0.9) * 0.35, 0.0, 0.6);
    }
    vec3 streakCol = mix(envColor, vec3(1.0), 0.35);
    float aS = lyF * 0.55 + lyM * 0.80 + lyN * 1.00;
    float aR = clamp(rip, 0.0, 1.0) * 0.55;
    float aM = mist * 0.50;
    float a = aS + aR + aM;
    vec3 rgb = streakCol * aS + mix(envColor, vec3(1.0), 0.5) * aR + envColor * 0.55 * aM;
    float k = intensity * regionFade(uv);
    return finish(rgb * k, a * k);
  }`,

  bubbles: `
  vec4 bubbleLayer(vec2 wp, float sc, float rise, float rad, float presence, float lseed, float t) {
    vec2 axis = normalize(envDirection + vec2(0.0001, 0.0001));
    vec2 side = vec2(-axis.y, axis.x);
    vec2 p = wp * sc - axis * (t * rise * sc);
    vec2 base = floor(p);
    vec2 f = fract(p);
    vec3 rgb = vec3(0.0);
    float al = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cell = base + nb + vec2(lseed, lseed * 1.5);
        vec2 h = hash22(cell);
        float h3 = hash12(cell + vec2(4.4, 8.8));
        float present = step(1.0 - presence, hash12(cell + vec2(2.3, 15.9)));
        float ph = h.x * 6.2831;
        // Ciclo de vida: nasce pequena, cresce um pouco e estoura (anel que se expande e some).
        float life = fract(t * (0.06 + h.y * 0.05) + h.x);
        float born = smoothstep(0.0, 0.12, life);
        float pop = smoothstep(0.88, 1.0, life);
        float grow = 0.6 + 0.4 * born;
        vec2 pos = vec2(0.5) + (h - 0.5) * 0.20
          + side * (sin(t * (0.7 + h.y * 0.8) + ph) * 0.22)
          + axis * (sin(t * (0.5 + h.x * 0.6) + ph * 1.7) * 0.06);
        vec2 d = nb + pos - f;
        float r = min(rad * (0.55 + 0.9 * h3), 0.34) * grow * (1.0 + 0.45 * pop);
        float dist = length(d);
        float rimM = smoothstep(r * 0.70, r * 0.97, dist) * (1.0 - smoothstep(r * 0.97, r * 1.05, dist));
        float fill = (1.0 - smoothstep(r * 0.80, r, dist)) * 0.11;
        vec2 hp = d - vec2(0.36) * r;
        float spec = exp(-dot(hp, hp) / max(r * r * 0.022, 0.00001)) * (1.0 - smoothstep(r * 0.90, r, dist));
        float ang = atan(-d.y + 0.00001, -d.x + 0.00001);
        vec3 irid = vec3(0.5) + 0.5 * cos(vec3(0.0, 2.094, 4.188) + ang
          + (dist / max(r, 0.001)) * 4.0 + t * 0.35 + h.x * 6.2831);
        vec3 tint = mix(envColor, irid, 0.70);
        float lightSide = 0.55 + 0.45 * clamp(dot(normalize(-d + vec2(0.0001, 0.0001)), vec2(-0.7, -0.7)), -1.0, 1.0);
        float vis = (1.0 - pop) * born * present;
        float rimA = rimM * lightSide * 1.15 * (1.0 - pop * 0.5);
        rgb += (tint * (rimA + fill) + vec3(1.0) * spec * 0.9) * vis;
        al += (rimA + fill + spec * 0.9) * vis;
      }
    }
    return vec4(rgb, al);
  }
  half4 main(float2 coord) {
    vec2 uv = coord / size;
    vec2 wp = coord / gridPx();
    float t = mod(time, 4096.0) * speed;
    float pr = clamp(density * 0.38, 0.05, 0.90);
    vec4 s = bubbleLayer(wp, 1.6, 0.50, 0.175 * envScale, pr, 5.0, t);
    if (QLEVEL > 1.5) s += bubbleLayer(wp, 1.0, 0.38, 0.210 * envScale, pr * 0.8, 21.0, t);
    if (QLEVEL > 2.5) s += bubbleLayer(wp, 0.65, 0.28, 0.250 * envScale, pr * 0.6, 43.0, t);
    float k = intensity * regionFade(uv);
    return finish(s.rgb * k, s.a * k);
  }`,
};

// Quanto cada qualidade desenha: camadas de profundidade e tamanho dos pools de brasa/fagulha.
const QUALITY_TOKENS: Record<Quality, Record<string, string>> = {
  high:   { QLEVEL: "3.0", EMBER_I: "48", EMBER_F: "48.0", SPARK_I: "20", SPARK_F: "20.0" },
  medium: { QLEVEL: "2.0", EMBER_I: "34", EMBER_F: "34.0", SPARK_I: "14", SPARK_F: "14.0" },
  low:    { QLEVEL: "1.0", EMBER_I: "22", EMBER_F: "22.0", SPARK_I: "9",  SPARK_F: "9.0" }
};

export function environmentShader(effect: EnvironmentId, quality: Quality = "high"): string {
  let body = EFFECTS[effect] ?? EFFECTS.smoke;
  const tokens = QUALITY_TOKENS[quality] ?? QUALITY_TOKENS.high;
  for (const [token, value] of Object.entries(tokens)) body = body.split(token).join(value);
  return `${COMMON}\n${body}`;
}
