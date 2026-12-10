import type { Item } from "@owlbear-rodeo/sdk";
import type { BlendModeName, Placement } from "./shared";

export const ENVIRONMENT_KEY = "com.example.dynamic-auras-lights/environment";
export const ENVIRONMENT_DRAFT_KEY = "com.example.dynamic-auras-lights/environment-draft";

export type EnvironmentId =
  | "smoke" | "fog" | "light-rays" | "leaves" | "dust" | "embers"
  | "fireflies" | "snow" | "rain" | "bubbles";

export type EnvironmentDef = {
  label: string;
  emoji: string;
  description: string;
  // "particles": o slider controla a QUANTIDADE (1..maxQuantity). "field": o slider controla a DENSIDADE (0.2..2.5).
  kind: "particles" | "field";
  maxQuantity: number;
  directionLabel: string;
  color: string;
  intensity: number;
  speed: number;
  density: number;
  quantity: number;
  radius: number;
  scale: number;
  direction: number;
  blendMode: BlendModeName;
  placement: Placement;
};

export const ENVIRONMENTS: Record<EnvironmentId, EnvironmentDef> = {
  smoke: {
    label: "Fumaça", emoji: "🌫️", kind: "field", maxQuantity: 48, directionLabel: "Direção do vento",
    description: "Fumaça expelida do centro: sobe, ganha volume e se curva conforme o vento.",
    color: "#b9b9b2", intensity: 0.94, speed: 0.62, density: 1.42, scale: 1.38,
    direction: 270, blendMode: "SRC_OVER", placement: "above", quantity: 24, radius: 3
  },
  fog: {
    label: "Neblina", emoji: "☁️", kind: "field", maxQuantity: 48, directionLabel: "Direção da neblina",
    description: "Neblina volumétrica que rola pelo chão, com bancos densos, véus finos e sombreamento.",
    color: "#d3dbe0", intensity: 0.82, speed: 0.38, density: 1.25, scale: 1.2,
    direction: 0, blendMode: "SRC_OVER", placement: "above", quantity: 24, radius: 3
  },
  "light-rays": {
    label: "Raios de Luz", emoji: "🌤️", kind: "field", maxQuantity: 48, directionLabel: "Direção da luz",
    description: "Raios de luz volumétricos que partem de uma fonte, com poeira brilhando dentro dos feixes.",
    color: "#ffe3a6", intensity: 0.78, speed: 0.30, density: 1.1, scale: 1.1,
    direction: 90, blendMode: "SCREEN", placement: "above", quantity: 24, radius: 3
  },
  leaves: {
    label: "Folhas", emoji: "🍃", kind: "particles", maxQuantity: 44, directionLabel: "Direção do vento",
    description: "Folhas em camadas de profundidade que tombam, giram e deixam sombra enquanto caem.",
    color: "#c88b43", intensity: 0.95, speed: 0.8, density: 1, scale: 1,
    direction: 90, blendMode: "SRC_OVER", placement: "above", quantity: 24, radius: 3
  },
  dust: {
    label: "Poeira", emoji: "✨", kind: "particles", maxQuantity: 50, directionLabel: "Corrente de ar",
    description: "Partículas em três profundidades, com brilho cintilante e desfoque de lente nas mais próximas.",
    color: "#e4d4ad", intensity: 0.85, speed: 0.35, density: 1.1, scale: 1,
    direction: 0, blendMode: "SCREEN", placement: "above", quantity: 28, radius: 3
  },
  embers: {
    label: "Brasa", emoji: "🔥", kind: "particles", maxQuantity: 48, directionLabel: "Trajetória das fagulhas",
    description: "Brasas que esfriam de branco-quente a vermelho, com bloom, rastros e calor no ar.",
    color: "#ff6a24", intensity: 1.14, speed: 0.90, density: 1.08, scale: 1.12,
    direction: 270, blendMode: "PLUS", placement: "above", quantity: 36, radius: 3
  },
  fireflies: {
    label: "Vaga-lumes", emoji: "🪲", kind: "field", maxQuantity: 48, directionLabel: "Deriva",
    description: "Pontos de luz que vagam e piscam em ritmos próprios, com halo suave e profundidade.",
    color: "#c9ff5c", intensity: 1.1, speed: 0.8, density: 1.1, scale: 1,
    direction: 270, blendMode: "SCREEN", placement: "above", quantity: 24, radius: 3
  },
  snow: {
    label: "Neve", emoji: "❄️", kind: "field", maxQuantity: 48, directionLabel: "Direção da neve",
    description: "Flocos em três profundidades, com desfoque de lente nos mais próximos e névoa de nevasca.",
    color: "#eef5ff", intensity: 0.95, speed: 0.6, density: 1.2, scale: 1,
    direction: 80, blendMode: "SRC_OVER", placement: "above", quantity: 24, radius: 3
  },
  rain: {
    label: "Chuva", emoji: "🌧️", kind: "field", maxQuantity: 48, directionLabel: "Inclinação da chuva",
    description: "Chuva em camadas com parallax, respingos em anel no chão e névoa de temporal.",
    color: "#a9c7ff", intensity: 0.9, speed: 1.0, density: 1.3, scale: 1,
    direction: 84, blendMode: "SRC_OVER", placement: "above", quantity: 24, radius: 3
  },
  bubbles: {
    label: "Bolhas", emoji: "🫧", kind: "field", maxQuantity: 48, directionLabel: "Direção da subida",
    description: "Bolhas iridescentes que sobem balançando, com reflexo, borda brilhante e estouro.",
    color: "#9fe8ff", intensity: 1, speed: 0.6, density: 1, scale: 1,
    direction: 270, blendMode: "SCREEN", placement: "above", quantity: 24, radius: 3
  }
};

export const ENVIRONMENT_IDS = Object.keys(ENVIRONMENTS) as EnvironmentId[];

export type EnvironmentConfig = {
  effect: EnvironmentId;
  color: string;
  intensity: number;
  speed: number;
  density: number;
  quantity: number;
  radius: number;
  scale: number;
  direction: number;
  blendMode: BlendModeName;
  placement: Placement;
};

export function isParticleEffect(effect: EnvironmentId) {
  return ENVIRONMENTS[effect].kind === "particles";
}

export function defaultEnvironment(effect: EnvironmentId = "smoke"): EnvironmentConfig {
  return { effect, ...ENVIRONMENTS[effect] };
}

const BLENDS = new Set<BlendModeName>([
  "SRC_OVER", "SOFT_LIGHT", "HARD_LIGHT", "OVERLAY", "SCREEN", "COLOR_DODGE",
  "PLUS", "MULTIPLY", "COLOR_BURN", "DARKEN", "LIGHTEN", "DIFFERENCE"
]);

function numberIn(value: unknown, fallback: number, min: number, max: number) {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeEnvironment(raw: unknown): EnvironmentConfig {
  const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const effect = typeof r.effect === "string" && r.effect in ENVIRONMENTS
    ? r.effect as EnvironmentId
    : "smoke";
  const def = ENVIRONMENTS[effect];
  const color = typeof r.color === "string" && /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : def.color;
  return {
    effect,
    color,
    intensity: numberIn(r.intensity, def.intensity, 0.05, 1.5),
    speed: numberIn(r.speed, def.speed, 0, 4),
    density: numberIn(r.density, def.density, 0.2, 2.5),
    quantity: numberIn(r.quantity, def.quantity, 1, 50),
    radius: numberIn(r.radius, def.radius, 0.5, 20),
    scale: numberIn(r.scale, def.scale, 0.35, 3),
    direction: numberIn(r.direction, def.direction, 0, 360),
    blendMode: typeof r.blendMode === "string" && BLENDS.has(r.blendMode as BlendModeName)
      ? r.blendMode as BlendModeName : def.blendMode,
    placement: r.placement === "below" ? "below" : "above"
  };
}

// Configurações de efeitos removidos não são reativadas silenciosamente como outro efeito.
// A UI ainda consegue reconhecê-las pelo metadado e removê-las da peça.
export function getEnvironment(item: Item): EnvironmentConfig | null {
  const raw = item.metadata?.[ENVIRONMENT_KEY];
  if (!raw || typeof raw !== "object") return null;
  const effect = (raw as Record<string, unknown>).effect;
  if (typeof effect !== "string" || !(effect in ENVIRONMENTS)) return null;
  return normalizeEnvironment(raw);
}

export function loadEnvironmentDraft(): EnvironmentConfig {
  try {
    return normalizeEnvironment(JSON.parse(localStorage.getItem(ENVIRONMENT_DRAFT_KEY) ?? "null"));
  } catch {
    return defaultEnvironment();
  }
}

export function saveEnvironmentDraft(config: EnvironmentConfig) {
  try { localStorage.setItem(ENVIRONMENT_DRAFT_KEY, JSON.stringify(config)); } catch { /* ignora */ }
}
