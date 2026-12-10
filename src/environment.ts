import type { Item } from "@owlbear-rodeo/sdk";
import type { BlendModeName, Placement } from "./shared";

export const ENVIRONMENT_KEY = "com.example.dynamic-auras-lights/environment";
export const ENVIRONMENT_DRAFT_KEY = "com.example.dynamic-auras-lights/environment-draft";

export type EnvironmentId =
  | "smoke"
  | "light-rays"
  | "leaves"
  | "dust"
  | "embers"
  | "caustics"
  | "foliage-shadows";

export type EnvironmentDef = {
  label: string;
  description: string;
  color: string;
  intensity: number;
  speed: number;
  density: number;
  scale: number;
  direction: number;
  blendMode: BlendModeName;
  placement: Placement;
};

export const ENVIRONMENTS: Record<EnvironmentId, EnvironmentDef> = {
  smoke: {
    label: "Fumaça subindo",
    description: "Colunas de fumaça orgânica, com redemoinhos e transparência variável.",
    color: "#b9b9b2", intensity: 0.72, speed: 0.75, density: 1.1, scale: 1,
    direction: 270, blendMode: "SRC_OVER", placement: "above"
  },
  "light-rays": {
    label: "Raios de luz",
    description: "Feixes volumétricos com bordas suaves e oscilações sutis.",
    color: "#ffe3a6", intensity: 0.72, speed: 0.22, density: 1.15, scale: 1,
    direction: 90, blendMode: "SCREEN", placement: "above"
  },
  leaves: {
    label: "Folhas caindo",
    description: "Folhas individuais girando e derivando em correntes de vento.",
    color: "#c88b43", intensity: 0.88, speed: 0.8, density: 1, scale: 1,
    direction: 18, blendMode: "SRC_OVER", placement: "above"
  },
  dust: {
    label: "Poeira suspensa",
    description: "Partículas pequenas flutuando em camadas e diferentes profundidades.",
    color: "#e4d4ad", intensity: 0.62, speed: 0.28, density: 1, scale: 1,
    direction: 0, blendMode: "SCREEN", placement: "above"
  },
  embers: {
    label: "Brasas e fagulhas",
    description: "Pontos incandescentes que sobem com rastros curtos e brilho pulsante.",
    color: "#ff782e", intensity: 0.92, speed: 1.1, density: 1, scale: 1,
    direction: 270, blendMode: "PLUS", placement: "above"
  },
  caustics: {
    label: "Reflexos aquáticos",
    description: "Redes luminosas ondulantes, como luz refratada sob a água.",
    color: "#65c9e8", intensity: 0.58, speed: 0.55, density: 1, scale: 1,
    direction: 0, blendMode: "SCREEN", placement: "above"
  },
  "foliage-shadows": {
    label: "Sombras de folhagens",
    description: "Silhuetas de folhas e galhos balançando sobre o cenário.",
    color: "#26351e", intensity: 0.52, speed: 0.2, density: 1.1, scale: 1,
    direction: 0, blendMode: "MULTIPLY", placement: "above"
  }
};

export const ENVIRONMENT_IDS = Object.keys(ENVIRONMENTS) as EnvironmentId[];

export type EnvironmentConfig = {
  effect: EnvironmentId;
  color: string;
  intensity: number;
  speed: number;
  density: number;
  scale: number;
  direction: number;
  blendMode: BlendModeName;
  placement: Placement;
};

export function defaultEnvironment(effect: EnvironmentId = "smoke"): EnvironmentConfig {
  const def = ENVIRONMENTS[effect];
  return { effect, ...def };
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
    scale: numberIn(r.scale, def.scale, 0.35, 3),
    direction: numberIn(r.direction, def.direction, 0, 360),
    blendMode: typeof r.blendMode === "string" && BLENDS.has(r.blendMode as BlendModeName)
      ? r.blendMode as BlendModeName : def.blendMode,
    placement: r.placement === "below" ? "below" : "above"
  };
}

export function getEnvironment(item: Item): EnvironmentConfig | null {
  const raw = item.metadata?.[ENVIRONMENT_KEY];
  return raw && typeof raw === "object" ? normalizeEnvironment(raw) : null;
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
