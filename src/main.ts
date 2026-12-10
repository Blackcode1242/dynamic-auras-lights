import OBR, { isImage, isShape } from "@owlbear-rodeo/sdk";
import type { Image } from "@owlbear-rodeo/sdk";
import "./style.css";
import {
  AURA_KEY, BLEND_MODES, DIRECTIONS, EDITOR_ID, GROUP_LABELS, PRESETS,
  deletePreset, exportPresets, getAura, getSettings, hideDrawing, importPresets, isArea, isAuraTarget,
  isHidden, loadDraft, loadSavedPresets, normalizeConfig, readSharedSelection, readStatus, saveDraft,
  savePreset, SEL_KEY, setSettings, showDrawing, VERSION
} from "./shared";
import {
  MAX_RUNS, SPECIALS, SPECIAL_IDS, SPECIAL_RUNS_KEY, loadSpecialDraft, makeRun, normalizeSpecial, pruneRuns,
  readRuns, saveSpecialDraft, snapshotGeometry
} from "./special";
import type { SelectableSpecialId, SpecialConfig } from "./special";
import {
  ENVIRONMENT_KEY, ENVIRONMENT_IDS, ENVIRONMENTS, getEnvironment, loadEnvironmentDraft,
  normalizeEnvironment, saveEnvironmentDraft
} from "./environment";
import type { EnvironmentConfig, EnvironmentId } from "./environment";
import type { Area, AuraConfig, BlendModeName, Direction, Group, Placement, Preset, PresetDef, Quality, Schedule, Shape } from "./shared";

let selected: (Image | Area)[] = [];
let activeSelected: (Image | Area)[] = [];
let activeEnvironmentSelected: (Image | Area)[] = [];
let draft: AuraConfig = loadDraft();
let lastEdit = 0;
let manualIds: string[] = [];
let lastKey = "";
let pickerKey = "";
let writeTimer: number | undefined;

// Ordem do seletor de direção: grade 3x3 com o centro vazio.
const DIRECTION_PAD: (Direction | null)[] = ["upLeft", "up", "upRight", "left", null, "right", "downLeft", "down", "downRight"];

function directionPad() {
  return DIRECTION_PAD.map((id) => {
    if (!id) return `<span class="dir-center" aria-hidden="true"></span>`;
    const d = DIRECTIONS.find((x) => x.id === id)!;
    return `<button type="button" class="dir-btn" data-dir="${d.id}" title="${d.label}" aria-label="${d.label}" aria-pressed="false">${d.arrow}</button>`;
  }).join("");
}

function presetOptions() {
  return (Object.keys(GROUP_LABELS) as Group[]).map((group) => {
    const options = (Object.entries(PRESETS) as [Preset, (typeof PRESETS)[Preset]][])
      .filter(([, p]) => p.group === group)
      .map(([key, p]) => `<option value="${key}">${p.label}</option>`)
      .join("");
    return `<optgroup label="${GROUP_LABELS[group]}">${options}</optgroup>`;
  }).join("");
}

function specialOptions() {
  const group = (kind: "event" | "phenomenon", label: string) => {
    const options = SPECIAL_IDS.filter((id) => SPECIALS[id].group === kind)
      .map((id) => `<option value="${id}">${SPECIALS[id].label}</option>`).join("");
    return `<optgroup label="${label}">${options}</optgroup>`;
  };
  return group("event", "Acontecimentos") + group("phenomenon", "Fenômenos");
}

function environmentOptions() {
  return ENVIRONMENT_IDS.map((id) =>
    `<option value="${id}">${ENVIRONMENTS[id].label}</option>`
  ).join("");
}


const PRESET_EMOJIS: Record<Preset, string> = {
  torch: "🔥", candle: "🕯️", faulty: "💡", neon: "🟣", lightning: "⚡", static: "💡",
  pulse: "🟣", heartbeat: "❤️", spectral: "👻", ring: "⭕", beacon: "🚨",
  sonar: "📡", electric: "⚡", sparkle: "✨",
  poison: "☠️", burning: "🔥", frozen: "❄️", blessed: "✨", frightened: "👁️", stunned: "💫"
};
const ENVIRONMENT_EMOJIS: Record<EnvironmentId, string> = {
  smoke: "🌫️", "light-rays": "🌤️", leaves: "🍃", dust: "🌪️", embers: "🔥"
};
const SPECIAL_EMOJIS: Record<SelectableSpecialId, string> = {
  reveal: "👁️", impact: "💥", manifest: "🌀", rupture: "💢", discharge: "⚡",
  corruption: "☣️", crystal: "💎", eclipse: "🌑", seal: "🔮", distortion: "🫧", vigil: "👁️"
};

function presetGalleryMarkup() {
  return (Object.keys(GROUP_LABELS) as Group[]).map((group) => {
    const cards = (Object.entries(PRESETS) as [Preset, (typeof PRESETS)[Preset]][])
      .filter(([, preset]) => preset.group === group)
      .map(([id, preset]) => `
        <button type="button" class="gallery-card" data-preset="${id}" aria-pressed="false">
          <span class="gallery-emoji" aria-hidden="true">${PRESET_EMOJIS[id]}</span>
          <span class="gallery-name">${preset.label}</span>
        </button>`).join("");
    return `<section class="gallery-group"><h3>${GROUP_LABELS[group]}</h3><div class="gallery-grid">${cards}</div></section>`;
  }).join("");
}

function environmentGalleryMarkup() {
  return ENVIRONMENT_IDS.map((id) => {
    const effect = ENVIRONMENTS[id];
    return `
      <button type="button" class="gallery-card" data-environment="${id}" aria-pressed="false">
        <span class="gallery-emoji" aria-hidden="true">${ENVIRONMENT_EMOJIS[id]}</span>
        <span class="gallery-name">${effect.label}</span>
      </button>`;
  }).join("");
}

function specialGalleryMarkup() {
  return ([["event", "Acontecimentos"], ["phenomenon", "Fenômenos"]] as const).map(([group, label]) => {
    const cards = SPECIAL_IDS.filter((id) => SPECIALS[id].group === group).map((id) => {
      const effect = SPECIALS[id];
      return `
        <button type="button" class="gallery-card" data-special="${id}" aria-pressed="false">
          <span class="gallery-emoji" aria-hidden="true">${SPECIAL_EMOJIS[id]}</span>
          <span class="gallery-name">${effect.label}</span>
        </button>`;
    }).join("");
    return `<section class="gallery-group"><h3>${label}</h3><div class="gallery-grid">${cards}</div></section>`;
  }).join("");
}

function markGallerySelection(root: HTMLElement, attribute: string, selected: string) {
  root.querySelectorAll<HTMLButtonElement>(`button[${attribute}]`).forEach((button) => {
    const active = button.getAttribute(attribute) === selected;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function render() {
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = `
    <main>
      <header class="app-header">
        <div class="brand-lockup">
          <div class="brand-mark" aria-hidden="true">✦</div>
          <div class="brand-copy">
            <h1>Dynamic <span>Auras & Lights</span></h1>
          </div>
        </div>
        <button id="close" class="icon-btn" title="Fechar painel" aria-label="Fechar painel">✕</button>
      </header>

      <section id="empty" class="panel empty-state">
        <div class="empty-mark" aria-hidden="true">✧</div>
        <div class="empty-copy">
          <p class="eyebrow">CENTRAL DE EFEITOS</p>
          <h2 class="empty-title">Selecione algo no mapa</h2>
          <p class="hint">Selecione um token ou desenho no mapa.</p>
        </div>
        <div class="empty-picker">
          <label for="pick">OU ESCOLHA UM EFEITO ATIVO</label>
          <select id="pick"><option value="">— efeitos ativos —</option></select>
        </div>
      </section>

      <section id="editor" class="panel" hidden>
        <div class="selection-card">
          <div class="selection-mark" aria-hidden="true">◎</div>
          <div class="selection-copy">
            <span class="eyebrow">OBJETO EM FOCO</span>
            <div class="sel" id="selInfo"></div>
          </div>
          <span class="selection-indicator" aria-hidden="true"></span>
        </div>

        <nav class="editor-tabs" aria-label="Categorias de configuração">
          <button type="button" class="tab-button is-active" data-tab="effect" data-icon="✧">Efeitos</button>
          <button type="button" class="tab-button" data-tab="advanced" data-icon="⌘">Avançado</button>
          <button type="button" class="tab-button" data-tab="environment" data-icon="◌">Ambiente</button>
          <button type="button" class="tab-button" data-tab="special" data-icon="✦">Especiais</button>
        </nav>

        <section class="appearance-panel" aria-label="Aparência">
          <div class="appearance-heading">Aparência</div>
          <div class="appearance-controls">
            <div><label for="sharedColor">Cor</label><input id="sharedColor" type="color" /></div>
            <div><label for="sharedBlend">Mistura</label><select id="sharedBlend">${BLEND_MODES.map((m) => `<option value="${m.value}">${m.label}</option>`).join("")}</select></div>
            <div><label for="sharedPlacement">Posição</label><select id="sharedPlacement"><option value="below">Abaixo</option><option value="above">Acima</option></select></div>
            <div id="sharedRadiusField"><label for="radius" id="radiusLabel">Raio</label><input id="radius" type="number" min="0.5" max="20" step="0.5" /></div>
          </div>
          <label class="switch drawing-visibility" id="hideRow" hidden>
            <input id="hide" type="checkbox" />
            <span class="track"></span>
            <span class="switch-text">Ocultar desenho</span>
          </label>
        </section>

        <div class="config-layout">
          <section class="config-section gallery-section" data-tab-panel="effect">
            <div class="section-heading"><h2>Luzes e auras</h2></div>
            <div class="section-content gallery-content">
              <select id="preset" hidden>${presetOptions()}</select>
              <div id="presetGallery" class="effects-gallery">${presetGalleryMarkup()}</div>

            </div>
          </section>

          <section class="config-section advanced-gradient" data-tab-panel="advanced">
            <div class="section-heading"><h2>Gradiente</h2></div>
            <div class="section-content">
              <div class="row align-center">
                <div class="grow"><label class="switch"><input id="gradientEnabled" type="checkbox" /><span class="track"></span><span class="switch-text">Ativar gradiente</span></label></div>
                <div class="grow"><label for="gradientMode">Tipo</label><select id="gradientMode"><option value="linear">Linear</option><option value="radial">Radial</option></select></div>
              </div>
              <div class="row">
                <div class="grow"><label for="gradientColor">Cor final / borda</label><input id="gradientColor" type="color" /></div>
                <div class="grow" id="gradientMiddleColorField"><label for="gradientColor2">Cor intermediária</label><input id="gradientColor2" type="color" /></div>
              </div>
              <div class="row" id="gradientStop2Field"><div class="grow"><label for="gradientStop2">Posição da cor intermediária <output id="gradientStop2Value"></output></label><input id="gradientStop2" type="range" min="5" max="95" step="1" /></div></div>
              <div id="gradientAngleRow"><label for="gradientAngle">Direção do gradiente <output id="gradientAngleValue"></output></label><input id="gradientAngle" type="range" min="0" max="360" step="5" /></div>
            </div>
          </section>

          <section class="config-section advanced-geometry" data-tab-panel="advanced">
            <div class="section-heading"><h2>Geometria e direção</h2></div>
            <div class="section-content">
              <div class="row">
                <div class="grow" id="shapeField"><label for="shape">Formato</label><select id="shape"><option value="circle">Círculo</option><option value="square" id="shapeSquare">Quadrado</option><option value="cone">Cone</option><option value="line">Linha</option></select></div>
              </div>
              <div id="coneRow"><label for="angle">Abertura do cone <output id="angleValue"></output></label><input id="angle" type="range" min="10" max="170" step="1" /></div>
              <div id="lineRow"><label for="width">Largura da linha</label><input id="width" type="number" min="0.1" max="10" step="0.1" /></div>
              <div id="dirRow">
                <label>Direção <output id="directionValue"></output></label>
                <div class="dir-pad" id="dirPad" role="group" aria-label="Direção do cone ou da linha">${directionPad()}</div>
              </div>
            </div>
          </section>

          <section class="config-section advanced-movement" data-tab-panel="advanced">
            <div class="section-heading"><h2>Movimento</h2></div>
            <div class="section-content movement-content">
              <div><label for="softness">Suavidade <output id="softnessValue"></output></label><input id="softness" type="range" min="0" max="1" step="0.01" /></div>
              <div><label for="intensity">Intensidade <output id="intensityValue"></output></label><input id="intensity" type="range" min="0.1" max="1.5" step="0.01" /></div>
              <div><label for="speed">Velocidade <output id="speedValue"></output></label><input id="speed" type="range" min="0" max="8" step="0.1" /></div>
            </div>
          </section>

          <section class="config-section environment-section" data-tab-panel="environment">
            <div class="section-heading"><h2>Ambiente</h2></div>
            <div class="section-content env-content">
              <select id="envEffect" hidden>${environmentOptions()}</select>
              <div id="envGallery" class="effects-gallery environment-gallery">${environmentGalleryMarkup()}</div>
              <div class="env-control-card">
                <div class="env-control-heading"><h3>Comportamento</h3></div>
                <div class="env-slider-grid">
                  <div class="env-slider-field">
                    <label for="envIntensity">Intensidade <output id="envIntensityValue"></output></label>
                    <input id="envIntensity" type="range" min="0.05" max="1.5" step="0.01" />
                  </div>
                  <div class="env-slider-field">
                    <label for="envSpeed">Velocidade <output id="envSpeedValue"></output></label>
                    <input id="envSpeed" type="range" min="0" max="4" step="0.05" />
                  </div>
                  <div class="env-slider-field">
                    <label for="envAmount" id="envAmountLabel">Densidade <output id="envAmountValue"></output></label>
                    <input id="envAmount" type="range" min="0.2" max="2.5" step="0.05" />
                  </div>
                  <div class="env-slider-field">
                    <label for="envScale">Tamanho <output id="envScaleValue"></output></label>
                    <input id="envScale" type="range" min="0.35" max="3" step="0.05" />
                  </div>
                </div>
                <div class="env-direction-field" id="envDirectionRow">
                  <label for="envDirection"><span id="envDirectionLabel">Direção do movimento</span><output id="envDirectionValue"></output></label>
                  <input id="envDirection" type="range" min="0" max="360" step="5" />
                </div>
              </div>
              <div class="env-actions">
                <button type="button" id="envActivate" class="grow">Ativar ambiente</button>
                <button type="button" id="envRemove" class="grow" hidden>Remover ambiente</button>
              </div>
              <p id="envStatus" class="status" hidden></p>
            </div>
          </section>

          <section class="config-section" data-tab-panel="special">
            <div class="section-heading"><h2>Especiais</h2></div>
            <div class="section-content special-content">
              <select id="spEffect" hidden>${specialOptions()}</select>
              <div id="spGallery" class="effects-gallery special-gallery">${specialGalleryMarkup()}</div>
              <div class="special-settings-grid">
                <div><label for="spDuration">Duração <output id="spDurationValue"></output></label><input id="spDuration" type="range" min="0.5" max="20" step="0.5" /></div>
                <div><label for="spIntensity">Intensidade <output id="spIntensityValue"></output></label><input id="spIntensity" type="range" min="0.2" max="1.6" step="0.05" /></div>
                <div><label for="spSpeed">Velocidade <output id="spSpeedValue"></output></label><input id="spSpeed" type="range" min="0.2" max="4" step="0.1" /></div>
              </div>
              <div class="special-options-grid">
                <label class="switch"><input id="spPersist" type="checkbox" /><span class="track"></span><span class="switch-text">Permanece até desfazer</span></label>
                <label class="switch"><input id="spTrail" type="checkbox" /><span class="track"></span><span class="switch-text">Deixar rastro residual ao final</span></label>
                <label class="switch" id="spRevealRow"><input id="spReveal" type="checkbox" /><span class="track"></span><span class="switch-text">Revelar token invisível ao final da entrada</span></label>
              </div>
              <div class="row special-action-row">
                <button type="button" id="spFire" class="grow">▶ Disparar efeito</button>
                <button type="button" id="spStop" class="grow">■ Desfazer</button>
              </div>
              <button type="button" id="spClear" class="special-clear">Limpar efeitos da cena</button>
              <p id="spStatus" class="status" hidden></p>
            </div>
          </section>
        </div>

        <div id="scheduleRow" class="full-width" data-tab-panel="advanced">
          <label for="schedule">Quando acende (Dynamic Day Cycle)</label>
          <select id="schedule">
            <option value="always">Sempre acesa</option>
            <option value="night">Só à noite</option>
            <option value="day">Só de dia</option>
          </select>
        </div>

        <details class="mine full-width" data-tab-panel="advanced">
          <summary>Meus presets salvos</summary>
          <select id="mine"><option value="">— meus presets —</option></select>
          <div class="btnrow" style="margin-top:6px;">
            <button id="mineApply" type="button">Aplicar</button>
            <button id="mineDelete" type="button">Apagar</button>
          </div>
          <input id="mineName" type="text" maxlength="40" placeholder="Nome do preset" />
          <div class="btnrow">
            <button id="mineSave" type="button">Salvar atual</button>
            <button id="mineIO" type="button">Exportar/Importar</button>
          </div>
          <div id="ioBox" hidden>
            <textarea id="mineText" rows="4" spellcheck="false"></textarea>
            <button id="mineImport" type="button">Importar texto</button>
          </div>
        </details>

        <p id="status" class="status" hidden></p>
      </section>

      <section class="panel settings-panel">
        <details class="mine">
          <summary>Desempenho e Ajustes</summary>
          <div class="row" style="margin-top: 8px;">
            <div class="grow">
              <label for="quality">Qualidade</label>
              <select id="quality">
                <option value="high">Alta (todos)</option>
                <option value="medium">Média (simples)</option>
                <option value="low">Baixa (brilho simples)</option>
              </select>
            </div>
          </div>
        </details>
      </section>

      <details class="diag panel diagnostics-panel">
        <summary>Diagnóstico</summary>
        <pre id="diagText"></pre>
      </details>
      <footer>Dynamic Auras & Lights v${VERSION}</footer>
    </main>
  `;

  const $ = <T extends HTMLElement>(sel: string) => app.querySelector<T>(sel)!;
  const emptyEl = $<HTMLElement>("#empty");
  const editorEl = $<HTMLElement>("#editor");
  const selInfo = $<HTMLElement>("#selInfo");
  const presetEl = $<HTMLSelectElement>("#preset");
  const sharedColorEl = $<HTMLInputElement>("#sharedColor");
  const sharedBlendEl = $<HTMLSelectElement>("#sharedBlend");
  const sharedPlacementEl = $<HTMLSelectElement>("#sharedPlacement");
  const presetGalleryEl = $<HTMLElement>("#presetGallery");
  const envGalleryEl = $<HTMLElement>("#envGallery");
  const spGalleryEl = $<HTMLElement>("#spGallery");
  const colorEl = sharedColorEl;
  const gradientEnabledEl = $<HTMLInputElement>("#gradientEnabled");
  const gradientModeEl = $<HTMLSelectElement>("#gradientMode");
  const gradientColorEl = $<HTMLInputElement>("#gradientColor");
  const gradientColor2El = $<HTMLInputElement>("#gradientColor2");
  const gradientStop2El = $<HTMLInputElement>("#gradientStop2");
  const gradientAngleEl = $<HTMLInputElement>("#gradientAngle");
  const gradientAngleValue = $<HTMLOutputElement>("#gradientAngleValue");
  const gradientStop2Value = $<HTMLOutputElement>("#gradientStop2Value");
  const gradientAngleRow = $<HTMLElement>("#gradientAngleRow");
  const gradientMiddleColorField = $<HTMLElement>("#gradientMiddleColorField");
  const gradientStop2Field = $<HTMLElement>("#gradientStop2Field");
  const radiusEl = $<HTMLInputElement>("#radius");
  const shapeEl = $<HTMLSelectElement>("#shape");
  const placementEl = sharedPlacementEl;
  const blendEl = sharedBlendEl;
  const softnessEl = $<HTMLInputElement>("#softness");
  const intensityEl = $<HTMLInputElement>("#intensity");
  const speedEl = $<HTMLInputElement>("#speed");
  const softnessValue = $<HTMLOutputElement>("#softnessValue");
  const intensityValue = $<HTMLOutputElement>("#intensityValue");
  const speedValue = $<HTMLOutputElement>("#speedValue");
  const statusEl = $<HTMLElement>("#status");
  const radiusLabel = $<HTMLElement>("#radiusLabel");
  const hideRow = $<HTMLElement>("#hideRow");
  const sharedRadiusField = $<HTMLElement>("#sharedRadiusField");
  const specialOptionsGrid = $<HTMLElement>(".special-options-grid");
  const hideEl = $<HTMLInputElement>("#hide");
  const pickEl = $<HTMLSelectElement>("#pick");
  const diagEl = $<HTMLElement>("#diagText");
  const closeEl = $<HTMLButtonElement>("#close");
  const coneRow = $<HTMLElement>("#coneRow");
  const lineRow = $<HTMLElement>("#lineRow");
  const dirRow = $<HTMLElement>("#dirRow");
  const angleEl = $<HTMLInputElement>("#angle");
  const widthEl = $<HTMLInputElement>("#width");
  const dirPad = $<HTMLElement>("#dirPad");
  let direction: Direction = draft.direction;
  const scheduleEl = $<HTMLSelectElement>("#schedule");
  const angleValue = $<HTMLOutputElement>("#angleValue");
  const directionValue = $<HTMLOutputElement>("#directionValue");
  const mineEl = $<HTMLSelectElement>("#mine");
  const mineName = $<HTMLInputElement>("#mineName");
  const ioBox = $<HTMLElement>("#ioBox");
  const mineText = $<HTMLTextAreaElement>("#mineText");
  const qualityEl = $<HTMLSelectElement>("#quality");
  const spEffect = $<HTMLSelectElement>("#spEffect");
  const spColor = sharedColorEl;
  const spRadius = radiusEl;
  const spDuration = $<HTMLInputElement>("#spDuration");
  const spDurationValue = $<HTMLOutputElement>("#spDurationValue");
  const spIntensity = $<HTMLInputElement>("#spIntensity");
  const spIntensityValue = $<HTMLOutputElement>("#spIntensityValue");
  const spSpeed = $<HTMLInputElement>("#spSpeed");
  const spSpeedValue = $<HTMLOutputElement>("#spSpeedValue");
  const spPlacement = sharedPlacementEl;
  const spBlend = sharedBlendEl;
  const spPersist = $<HTMLInputElement>("#spPersist");
  const spTrail = $<HTMLInputElement>("#spTrail");
  const spReveal = $<HTMLInputElement>("#spReveal");
  const spRevealRow = $<HTMLElement>("#spRevealRow");
  const spFire = $<HTMLButtonElement>("#spFire");
  const spStop = $<HTMLButtonElement>("#spStop");
  const spClear = $<HTMLButtonElement>("#spClear");
  const spStatus = $<HTMLElement>("#spStatus");
  const envEffect = $<HTMLSelectElement>("#envEffect");
  const envColor = sharedColorEl;
  const envBlend = sharedBlendEl;
  const envIntensity = $<HTMLInputElement>("#envIntensity");
  const envSpeed = $<HTMLInputElement>("#envSpeed");
  const envAmount = $<HTMLInputElement>("#envAmount");
  const envAmountLabel = $<HTMLLabelElement>("#envAmountLabel");
  const envScale = $<HTMLInputElement>("#envScale");
  const envDirection = $<HTMLInputElement>("#envDirection");
  const envPlacement = sharedPlacementEl;
  const envIntensityValue = $<HTMLOutputElement>("#envIntensityValue");
  const envSpeedValue = $<HTMLOutputElement>("#envSpeedValue");
  const envAmountValue = $<HTMLOutputElement>("#envAmountValue");
  const envScaleValue = $<HTMLOutputElement>("#envScaleValue");
  const envDirectionValue = $<HTMLOutputElement>("#envDirectionValue");
  const envDirectionRow = $<HTMLElement>("#envDirectionRow");
  const envDirectionLabel = $<HTMLElement>("#envDirectionLabel");
  const envActivate = $<HTMLButtonElement>("#envActivate");
  const envRemove = $<HTMLButtonElement>("#envRemove");
  const envStatus = $<HTMLElement>("#envStatus");
  let currentTab: "effect" | "advanced" | "environment" | "special" = "effect";
  let lastActiveSelectionKey = "";
  let lastEnvironmentSelectionKey = "";
  let spDraft: SpecialConfig = loadSpecialDraft();
  let environmentDraft: EnvironmentConfig = loadEnvironmentDraft();
  let environmentWriteTimer: number | undefined;

  function writeSharedAppearance() {
    const config = currentTab === "environment" ? environmentDraft : currentTab === "special" ? spDraft : draft;
    sharedColorEl.value = config.color;
    sharedBlendEl.value = config.blendMode;
    sharedPlacementEl.value = config.placement;
    sharedRadiusField.hidden = false;
    radiusEl.value = String(config.radius);
    const areas = selected.filter(isArea);
    hideRow.hidden = areas.length === 0;
    if (areas.length) hideEl.checked = areas.every(isHidden);
    if (currentTab === "environment") {
      radiusLabel.textContent = "Raio do ambiente";
      radiusEl.min = "0.5";
      radiusEl.max = "20";
      radiusEl.step = "0.5";
    } else if (currentTab === "special") {
      const onlyAreas = selected.length > 0 && selected.every(isArea);
      radiusLabel.textContent = onlyAreas ? "Expansão" : "Raio (0 = tamanho da imagem)";
      radiusEl.min = "0";
      radiusEl.max = "30";
    } else {
      const onlyAreas = activeSelected.length > 0 && activeSelected.every(isArea);
      const directional = shapeEl.value === "cone" || shapeEl.value === "line";
      radiusLabel.textContent = onlyAreas ? (directional ? "Alcance" : "Expansão") : "Raio";
      radiusEl.min = onlyAreas && !directional ? "0" : "0.5";
      radiusEl.max = "20";
    }
  }

  function setTab(tab: "effect" | "advanced" | "environment" | "special") {
    currentTab = tab;
    app.querySelectorAll<HTMLButtonElement>(".tab-button").forEach((item) => {
      const selectedTab = item.dataset.tab === tab;
      item.classList.toggle("is-active", selectedTab);
      item.setAttribute("aria-selected", String(selectedTab));
    });
    app.querySelectorAll<HTMLElement>("[data-tab-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.tabPanel !== tab;
    });
    writeSharedAppearance();
    if (tab === "environment") writeEnvironmentUi(environmentDraft);
    else if (tab === "special") writeSpecialUi(spDraft);
    else if (activeSelected.length) writeUi(draft);
  }
  app.querySelectorAll<HTMLButtonElement>(".tab-button").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.tab;
      if (tab === "effect" || tab === "advanced" || tab === "environment" || tab === "special") {
        setTab(tab);
      }
    });
  });
  setTab("effect");

  closeEl.addEventListener("click", () => {
    OBR.popover.close(EDITOR_ID).catch(() => {});
    OBR.action.close().catch(() => {});
  });

  function showStatus(message: string) {
    statusEl.textContent = message;
    statusEl.hidden = !message;
  }

  function updateOutputs() {
    softnessValue.value = `${Math.round(Number(softnessEl.value) * 100)}%`;
    intensityValue.value = `${Math.round(Number(intensityEl.value) * 100)}%`;
    speedValue.value = speedEl.value;
    gradientAngleValue.value = `${gradientAngleEl.value}°`;
    gradientStop2Value.value = `${gradientStop2El.value}%`;
    angleValue.value = `${angleEl.value}°`;
    directionValue.value = DIRECTIONS.find((d) => d.id === direction)?.label ?? "";
    dirPad.querySelectorAll<HTMLButtonElement>(".dir-btn").forEach((button) => {
      const on = button.dataset.dir === direction;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", String(on));
    });
  }

  function updateRows() {
    const gradientMode = gradientModeEl.value;
    gradientAngleRow.hidden = gradientMode !== "linear";
    gradientMiddleColorField.hidden = gradientMode === "linear";
    gradientStop2Field.hidden = gradientMode === "linear";
    const onlyAreas = activeSelected.length > 0 && activeSelected.every(isArea);
    const shape = shapeEl.value;
    const directional = shape === "cone" || shape === "line";
    coneRow.hidden = shape !== "cone";
    // Desenhos usam largura própria também na base do cone; tokens mantêm a regra original.
    const showBeamWidth = shape === "line" || (onlyAreas && shape === "cone");
    lineRow.hidden = !showBeamWidth;
    const widthLabel = lineRow.querySelector("label");
    if (widthLabel) widthLabel.textContent = onlyAreas && shape === "cone"
      ? "Largura da base do cone"
      : "Largura da linha";
    dirRow.hidden = !directional;
    radiusLabel.textContent = onlyAreas ? (directional ? "Alcance" : "Expansão") : "Raio";
    spRevealRow.hidden = !selected.some((item) => isImage(item));
    radiusEl.min = onlyAreas && !directional ? "0" : "0.5";
  }

  function writeUi(cfg: AuraConfig) {
    presetEl.value = cfg.preset;
    if (currentTab !== "environment" && currentTab !== "special") {
      colorEl.value = cfg.color;
      blendEl.value = cfg.blendMode;
      placementEl.value = cfg.placement;
    }
    markGallerySelection(presetGalleryEl, "data-preset", cfg.preset);
    gradientEnabledEl.checked = cfg.gradientEnabled;
    gradientModeEl.value = cfg.gradientMode;
    gradientColorEl.value = cfg.gradientColor;
    gradientColor2El.value = cfg.gradientColor2;
    gradientAngleEl.value = String(cfg.gradientAngle);
    gradientStop2El.value = String(Math.round(cfg.gradientStop2 * 100));
    radiusEl.value = String(cfg.radius);
    shapeEl.value = cfg.shape;
    softnessEl.value = String(cfg.softness);
    intensityEl.value = String(cfg.intensity);
    speedEl.value = String(cfg.speed);
    angleEl.value = String(cfg.angle);
    widthEl.value = String(cfg.width);
    direction = cfg.direction;
    scheduleEl.value = cfg.schedule;
    updateOutputs();
    updateRows();
  }

  function readUi(): AuraConfig {
    return normalizeConfig({
      preset: presetEl.value as Preset,
      color: colorEl.value,
      gradientEnabled: gradientEnabledEl.checked,
      gradientMode: gradientModeEl.value as "linear" | "radial",
      gradientColor: gradientColorEl.value,
      gradientColor2: gradientColor2El.value,
      gradientAngle: Number(gradientAngleEl.value),
      gradientStop2: Number(gradientStop2El.value) / 100,
      radius: Number(radiusEl.value),
      shape: shapeEl.value as Shape,
      placement: placementEl.value as Placement,
      blendMode: blendEl.value as BlendModeName,
      softness: Number(softnessEl.value),
      intensity: Number(intensityEl.value),
      speed: Number(speedEl.value),
      angle: Number(angleEl.value),
      width: Number(widthEl.value),
      direction,
      schedule: scheduleEl.value as Schedule
    });
  }

  function updateView(syncControls: boolean) {
    const hasSelection = selected.length > 0;
    const hasActive = activeSelected.length > 0;
    const hasEnvironment = activeEnvironmentSelected.length > 0;
    emptyEl.hidden = hasSelection;
    editorEl.hidden = !hasSelection;
    if (!hasSelection) {
      lastActiveSelectionKey = "";
      lastEnvironmentSelectionKey = "";
      return;
    }

    const activeKey = activeSelected.map((item) => item.id).join(",");
    const environmentKey = activeEnvironmentSelected.map((item) => item.id).join(",");
    if (hasActive && activeKey !== lastActiveSelectionKey) setTab("effect");
    else if (!hasActive && hasEnvironment && environmentKey !== lastEnvironmentSelectionKey) setTab("environment");
    else if (!hasActive && !hasEnvironment && currentTab !== "environment" && currentTab !== "special") setTab("special");
    lastActiveSelectionKey = activeKey;
    lastEnvironmentSelectionKey = environmentKey;

    const environmentTab = app.querySelector<HTMLButtonElement>('[data-tab="environment"]')!;
    environmentTab.disabled = false;
    environmentTab.title = "Configurar elementos visuais contínuos do cenário.";
    app.querySelectorAll<HTMLButtonElement>(".tab-button").forEach((button) => {
      if (button.dataset.tab === "effect" || button.dataset.tab === "advanced") button.hidden = !hasActive;
      else button.hidden = false;
    });

    const displayItems = currentTab === "environment" && hasEnvironment ? activeEnvironmentSelected : hasActive ? activeSelected : hasEnvironment ? activeEnvironmentSelected : selected;
    selInfo.textContent = displayItems.length === 1
      ? (displayItems[0].name || (isArea(displayItems[0]) ? "Desenho sem nome" : "Token sem nome"))
      : `${displayItems.length} itens selecionados`;
    const areas = selected.filter(isArea);
    hideRow.hidden = areas.length === 0;
    hideEl.checked = areas.length > 0 && areas.every(isHidden);
    envActivate.hidden = selected.length > 0 && activeEnvironmentSelected.length === selected.length;
    envRemove.hidden = !hasEnvironment;
    if (currentTab === "environment") writeEnvironmentUi(environmentDraft);
    else if (currentTab === "special") writeSpecialUi(spDraft);
    else if (hasActive) {
      if (syncControls) writeUi(draft);
      else updateRows();
    }
  }

  async function writeAura(config: AuraConfig) {
    // Nunca cria efeitos por uma edição acidental: só atualiza itens que já possuem aura ativa.
    if (!activeSelected.length) return;
    try {
      await OBR.scene.items.updateItems(activeSelected, (items) => {
        for (const item of items) item.metadata[AURA_KEY] = { ...config };
      });
      showStatus("");
    } catch (error) {
      console.error(error);
      showStatus("Não foi possível salvar.");
    }
  }


  function showDiag(d: Record<string, string>) {
    diagEl.textContent = Object.entries(d).map(([k, v]) => `${k}: ${v}`).join("\n");
  }

  async function fillPicker() {
    const all = (await OBR.scene.items.getItems()).filter((item) => isAuraTarget(item) && Boolean(getAura(item)));
    const key = all.map((i) => i.id).join(",");
    if (key === pickerKey) return;
    pickerKey = key;
    pickEl.innerHTML = `<option value="">— escolher —</option>` + all.map((i) => {
      const label = (i.name || (isArea(i) ? "Desenho" : "Token")).replace(/[<>&"]/g, "");
      return `<option value="${i.id}">${label} · ${i.id.slice(0, 4)}</option>`;
    }).join("");
  }

  async function refresh(mode: "force" | "soft" | "poll") {
    const d: Record<string, string> = { versão: VERSION, qualidade: getSettings().quality };
    for (const [k, v] of Object.entries(readStatus())) d[k] = v;
    try {
      const ready = await OBR.scene.isReady();
      d["cena pronta"] = ready ? "sim" : "NÃO";
      if (!ready) {
        selected = [];
        activeSelected = [];
        activeEnvironmentSelected = [];
        updateView(true);
        showDiag(d);
        return;
      }

      let ids: string[] = [];
      let from = "nenhuma";
      try {
        const sel = await OBR.player.getSelection();
        d["seleção (painel)"] = String(sel?.length ?? 0);
        if (sel?.length) { ids = sel; from = "painel"; }
      } catch (error) {
        d["erro getSelection"] = String(error);
      }
      if (!ids.length) {
        const shared = readSharedSelection();
        d["seleção (fundo)"] = String(shared.length);
        if (shared.length) { ids = shared; from = "fundo"; }
      }
      if (!ids.length && manualIds.length) { ids = manualIds; from = "lista"; }
      d["fonte usada"] = from;

      const key = ids.join(",");
      if (mode === "poll" && key === lastKey) { showDiag(d); return; }
      lastKey = key;

      const items = ids.length ? await OBR.scene.items.getItems(ids) : [];
      d["itens encontrados"] = `${items.length} de ${ids.length}`;
      d["tipo/camada"] = items.map((i) => `${i.type}/${i.layer}`).join(", ") || "-";
      selected = items.filter(isAuraTarget);
      activeSelected = selected.filter((item) => Boolean(getAura(item)));
      activeEnvironmentSelected = selected.filter((item) => Boolean(item.metadata?.[ENVIRONMENT_KEY]));
      d["alvos válidos"] = String(selected.length);
      d["efeitos ativos selecionados"] = String(activeSelected.length);
      d["ambientes ativos selecionados"] = String(activeEnvironmentSelected.length);
      const source = activeSelected[0];
      const idle = Date.now() - lastEdit > 700;
      const sync = mode === "force" || mode === "poll" || idle;
      if (source && sync) draft = normalizeConfig(getAura(source));
      const environmentSource = activeEnvironmentSelected[0];
      if (environmentSource && sync) environmentDraft = normalizeEnvironment(getEnvironment(environmentSource));
      updateView(sync);
      if (!selected.length) await fillPicker();
    } catch (error) {
      console.error(error);
      d["erro"] = String(error);
    }
    showDiag(d);
  }

  function commit() {
    lastEdit = Date.now();
    saveDraft(draft);
    if (!activeSelected.length) return;
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => { writeAura(draft); }, 40);
  }

  // ---- Ambientes contínuos ----
  function writeEnvironmentUi(cfg: EnvironmentConfig) {
    envEffect.value = cfg.effect;
    if (currentTab === "environment") {
      envColor.value = cfg.color;
      envBlend.value = cfg.blendMode;
      envPlacement.value = cfg.placement;
    }
    markGallerySelection(envGalleryEl, "data-environment", cfg.effect);
    envIntensity.value = String(cfg.intensity);
    envSpeed.value = String(cfg.speed);
    radiusEl.value = String(cfg.radius);
    const particleEffect = cfg.effect === "leaves" || cfg.effect === "dust" || cfg.effect === "embers";
    envAmountLabel.firstChild!.textContent = particleEffect ? "Quantidade " : "Densidade ";
    envAmount.min = particleEffect ? "1" : "0.2";
    envAmount.max = particleEffect ? (cfg.effect === "leaves" ? "44" : cfg.effect === "dust" ? "50" : "48") : "2.5";
    envAmount.step = particleEffect ? "1" : "0.05";
    envAmount.value = String(particleEffect ? cfg.quantity : cfg.density);
    envScale.value = String(cfg.scale);
    envDirection.value = String(cfg.direction);
    envPlacement.value = cfg.placement;
    updateEnvironmentOutputs();
    envDirectionRow.hidden = false;
    const directionCopy: Record<EnvironmentId, { label: string }> = {
      smoke: { label: "Direção do vento" },
      "light-rays": { label: "Orientação dos feixes" },
      leaves: { label: "Direção do vento" },
      dust: { label: "Corrente de ar" },
      embers: { label: "Trajetória das fagulhas" }
    };
    envDirectionLabel.textContent = directionCopy[cfg.effect].label;
  }

  function readEnvironmentUi(): EnvironmentConfig {
    const effect = envEffect.value as EnvironmentId;
    const particleEffect = effect === "leaves" || effect === "dust" || effect === "embers";
    return normalizeEnvironment({
      effect,
      color: envColor.value,
      blendMode: envBlend.value,
      intensity: Number(envIntensity.value),
      speed: Number(envSpeed.value),
      density: particleEffect ? environmentDraft.density : Number(envAmount.value),
      quantity: particleEffect ? Number(envAmount.value) : environmentDraft.quantity,
      radius: Number(radiusEl.value),
      scale: Number(envScale.value),
      direction: Number(envDirection.value),
      placement: envPlacement.value
    });
  }

  function updateEnvironmentOutputs() {
    envIntensityValue.value = `${Math.round(Number(envIntensity.value) * 100)}%`;
    envSpeedValue.value = `${Number(envSpeed.value).toFixed(2)}×`;
    const particleEffect = ["leaves", "dust", "embers"].includes(envEffect.value);
    envAmountValue.value = particleEffect ? String(Math.round(Number(envAmount.value))) : `${Number(envAmount.value).toFixed(2)}×`;
    envScaleValue.value = `${Number(envScale.value).toFixed(2)}×`;
    const degrees = Number(envDirection.value);
    const arrows = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"];
    const arrow = arrows[Math.round(degrees / 45) % 8];
    envDirectionValue.value = `${arrow} ${Math.round(degrees)}°`;
  }

  function environmentMessage(message: string) {
    envStatus.textContent = message;
    envStatus.hidden = !message;
  }

  async function writeEnvironment(config: EnvironmentConfig) {
    if (!activeEnvironmentSelected.length) return;
    try {
      await OBR.scene.items.updateItems(activeEnvironmentSelected, (items) => {
        for (const item of items) {
          item.metadata[ENVIRONMENT_KEY] = { ...config };
        }
      });
      environmentMessage("");
    } catch (error) {
      console.error(error);
      environmentMessage("Não foi possível salvar o ambiente.");
    }
  }

  function commitEnvironment() {
    lastEdit = Date.now();
    saveEnvironmentDraft(environmentDraft);
    updateEnvironmentOutputs();
    if (!activeEnvironmentSelected.length) return;
    window.clearTimeout(environmentWriteTimer);
    environmentWriteTimer = window.setTimeout(() => { void writeEnvironment(environmentDraft); }, 70);
  }

  function onEnvironmentEdit() {
    environmentDraft = readEnvironmentUi();
    commitEnvironment();
  }

  function onEnvironmentEffect() {
    const effect = envEffect.value as EnvironmentId;
    const def = ENVIRONMENTS[effect];
    environmentDraft = normalizeEnvironment({
      ...readEnvironmentUi(),
      effect,
      color: def.color,
      intensity: def.intensity,
      speed: def.speed,
      density: def.density,
      quantity: def.quantity,
      radius: def.radius,
      scale: def.scale,
      direction: def.direction,
      blendMode: def.blendMode,
      placement: def.placement
    });
    writeEnvironmentUi(environmentDraft);
    commitEnvironment();
  }

  async function activateEnvironment() {
    if (!selected.length) { environmentMessage("Selecione um token ou desenho primeiro."); return; }
    try {
      const config = readEnvironmentUi();
      saveEnvironmentDraft(config);
      await OBR.scene.items.updateItems(selected, (items) => {
        for (const item of items) {
          item.metadata[ENVIRONMENT_KEY] = { ...config };
        }
      });
      environmentDraft = config;
      await refresh("force");
      setTab("environment");
      environmentMessage("");
    } catch (error) {
      console.error(error);
      environmentMessage("Não foi possível ativar o ambiente.");
    }
  }

  async function removeEnvironment() {
    if (!activeEnvironmentSelected.length) return;
    try {
      await OBR.scene.items.updateItems(activeEnvironmentSelected, (items) => {
        for (const item of items) delete item.metadata[ENVIRONMENT_KEY];
      });
      activeEnvironmentSelected = [];
      await refresh("force");
      environmentMessage("");
    } catch (error) {
      console.error(error);
      environmentMessage("Não foi possível remover o ambiente.");
    }
  }

  // ---- Efeitos especiais ----
  function writeSpecialUi(cfg: SpecialConfig) {
    spEffect.value = cfg.effect;
    if (currentTab === "special") {
      spColor.value = cfg.color;
      spBlend.value = cfg.blendMode;
      spPlacement.value = cfg.placement;
    }
    markGallerySelection(spGalleryEl, "data-special", cfg.effect);
    spRadius.value = String(cfg.radius);
    spDuration.value = String(cfg.duration);
    spIntensity.value = String(cfg.intensity);
    spSpeed.value = String(cfg.speed);
    spPersist.checked = cfg.persist;
    spTrail.checked = cfg.trail;
    spReveal.checked = cfg.revealToken;
    spRevealRow.hidden = !selected.some((item) => isImage(item));
    specialOptionsGrid.classList.toggle("without-reveal", spRevealRow.hidden);
    updateSpecialOutputs();
  }

  function readSpecialUi(): SpecialConfig {
    return normalizeSpecial({
      effect: spEffect.value as SelectableSpecialId,
      color: spColor.value,
      radius: Number(spRadius.value),
      duration: Number(spDuration.value),
      intensity: Number(spIntensity.value),
      speed: Number(spSpeed.value),
      placement: spPlacement.value,
      blendMode: spBlend.value,
      persist: spPersist.checked,
      trail: spTrail.checked,
      revealToken: spReveal.checked
    });
  }

  function updateSpecialOutputs() {
    spDurationValue.value = `${spDuration.value} s`;
    spIntensityValue.value = `${Math.round(Number(spIntensity.value) * 100)}%`;
    spSpeedValue.value = `${Number(spSpeed.value).toFixed(1)}×`;
  }

  function spMessage(text: string) {
    spStatus.textContent = text;
    spStatus.hidden = !text;
  }

  function onSpecialEdit() {
    spDraft = readSpecialUi();
    saveSpecialDraft(spDraft);
    updateSpecialOutputs();
  }

  // Trocar de efeito traz as sugestões dele (cor, duração e se permanece); o resto da escolha é mantido.
  function onSpecialEffect() {
    const def = SPECIALS[spEffect.value as SelectableSpecialId];
    spDraft = { ...readSpecialUi(), color: def.color, duration: def.duration, persist: def.persist };
    saveSpecialDraft(spDraft);
    writeSpecialUi(spDraft);
  }

  async function isGameMaster() {
    try { return (await OBR.player.getRole()) === "GM"; } catch { return false; }
  }

  async function fireSpecial() {
    if (!(await isGameMaster())) { spMessage("Só o mestre pode disparar efeitos especiais."); return; }
    if (!selected.length) { spMessage("Selecione um token ou um desenho no mapa."); return; }
    try {
      const cfg = readSpecialUi();
      const dpi = await OBR.scene.grid.getDpi();
      const now = Date.now();
      const meta = await OBR.scene.getMetadata();
      let runs = pruneRuns(readRuns(meta), now);
      const items = await OBR.scene.items.getItems(selected.map((item) => item.id));
      let fired = 0;
      let skipped = 0;
      for (const item of items) {
        if (runs.length >= MAX_RUNS) { skipped++; continue; }
        let center: { x: number; y: number } | undefined;
        if (isShape(item) && (item.shapeType === "CIRCLE" || item.shapeType === "HEXAGON")) {
          try { center = (await OBR.scene.items.getItemBounds([item.id])).center; } catch { /* usa a posição */ }
        }
        const geom = snapshotGeometry(item, cfg, dpi, center);
        if (!geom) { skipped++; continue; }
        runs = [...runs, makeRun(cfg, geom, item, dpi, now)];
        fired++;
      }
      await OBR.scene.setMetadata({ [SPECIAL_RUNS_KEY]: { runs } });
      spMessage(skipped
        ? `${fired} disparado(s); ${skipped} não coube(ram) (limite de ${MAX_RUNS} efeitos na cena).`
        : "");
    } catch (error) {
      console.error(error);
      spMessage(`Não foi possível disparar: ${String(error)}`);
    }
  }

  async function stopSpecial(all: boolean) {
    if (!(await isGameMaster())) { spMessage("Só o mestre pode desfazer efeitos especiais."); return; }
    try {
      const now = Date.now();
      const ids = new Set(selected.map((item) => item.id));
      const meta = await OBR.scene.getMetadata();
      const runs = readRuns(meta);
      let changed = 0;
      const next = runs.map((run) => {
        if (run.endedAt !== undefined || (!all && !ids.has(run.itemId))) return run;
        changed++;
        return { ...run, endedAt: now };
      });
      if (!changed) { spMessage(all ? "Não há efeitos ativos na cena." : "Este item não tem efeito ativo."); return; }
      await OBR.scene.setMetadata({ [SPECIAL_RUNS_KEY]: { runs: next } });
      spMessage("");
    } catch (error) {
      console.error(error);
      spMessage(`Não foi possível desfazer: ${String(error)}`);
    }
  }

  function onEdit() {
    draft = readUi();
    updateOutputs();
    updateRows();
    commit();
  }

  function onSharedAppearanceEdit() {
    if (currentTab === "environment") onEnvironmentEdit();
    else if (currentTab === "special") onSpecialEdit();
    else onEdit();
  }

  function onPreset() {
    const preset: PresetDef = PRESETS[presetEl.value as Preset];
    const onlyAreas = activeSelected.length > 0 && activeSelected.every(isArea);
    draft = {
      ...readUi(),
      color: preset.color,
      intensity: preset.intensity,
      speed: preset.speed,
      softness: preset.softness,
      ...(preset.radius !== undefined && !onlyAreas ? { radius: preset.radius } : {})
    };
    writeUi(draft);
    commit();
  }

  for (const el of [gradientColorEl, gradientColor2El, gradientAngleEl, gradientStop2El, softnessEl, intensityEl, speedEl, angleEl, widthEl]) el.addEventListener("input", onEdit);
  radiusEl.addEventListener("input", () => currentTab === "environment" ? onEnvironmentEdit() : currentTab === "special" ? onSpecialEdit() : onEdit());
  for (const el of [gradientEnabledEl, gradientModeEl, shapeEl, scheduleEl]) el.addEventListener("change", onEdit);
  for (const el of [spDuration, spIntensity, spSpeed]) el.addEventListener("input", onSpecialEdit);
  for (const el of [spPersist, spTrail, spReveal]) el.addEventListener("change", onSpecialEdit);
  for (const el of [envIntensity, envSpeed, envAmount, envScale, envDirection]) {
    el.addEventListener("input", onEnvironmentEdit);
  }
  sharedColorEl.addEventListener("input", onSharedAppearanceEdit);
  sharedBlendEl.addEventListener("change", onSharedAppearanceEdit);
  sharedPlacementEl.addEventListener("change", onSharedAppearanceEdit);
  presetGalleryEl.addEventListener("click", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-preset]");
    if (!card) return;
    presetEl.value = card.dataset.preset ?? draft.preset;
    onPreset();
  });
  envGalleryEl.addEventListener("click", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-environment]");
    if (!card) return;
    envEffect.value = card.dataset.environment ?? environmentDraft.effect;
    onEnvironmentEffect();
  });
  spGalleryEl.addEventListener("click", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-special]");
    if (!card) return;
    spEffect.value = card.dataset.special ?? spDraft.effect;
    onSpecialEffect();
  });
  envEffect.addEventListener("change", onEnvironmentEffect);
  envActivate.addEventListener("click", () => { void activateEnvironment(); });
  envRemove.addEventListener("click", () => { void removeEnvironment(); });
  spFire.addEventListener("click", () => { void fireSpecial(); });
  spStop.addEventListener("click", () => { void stopSpecial(false); });
  spClear.addEventListener("click", () => { void stopSpecial(true); });
  writeSpecialUi(spDraft);
  writeEnvironmentUi(environmentDraft);
  dirPad.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(".dir-btn");
    if (!button) return;
    direction = button.dataset.dir as Direction;
    onEdit();
  });

  function renderMine() {
    mineEl.innerHTML = "";
    mineEl.append(new Option("— meus presets —", ""));
    for (const p of loadSavedPresets()) mineEl.append(new Option(p.name, p.id));
  }
  renderMine();
  $<HTMLButtonElement>("#mineSave").addEventListener("click", () => {
    const list = savePreset(mineName.value, readUi());
    mineName.value = "";
    renderMine();
    showStatus(`Preset salvo (${list.length} no total).`);
  });
  $<HTMLButtonElement>("#mineApply").addEventListener("click", () => {
    const found = loadSavedPresets().find((p) => p.id === mineEl.value);
    if (!found) { showStatus("Escolha um preset da lista."); return; }
    draft = normalizeConfig(found.config);
    writeUi(draft);
    commit();
    showStatus(`Preset "${found.name}" aplicado.`);
  });
  $<HTMLButtonElement>("#mineDelete").addEventListener("click", () => {
    if (!mineEl.value) { showStatus("Escolha um preset da lista."); return; }
    deletePreset(mineEl.value);
    renderMine();
    showStatus("Preset apagado.");
  });
  $<HTMLButtonElement>("#mineIO").addEventListener("click", () => {
    ioBox.hidden = !ioBox.hidden;
    if (!ioBox.hidden) mineText.value = exportPresets();
  });
  $<HTMLButtonElement>("#mineImport").addEventListener("click", () => {
    const n = importPresets(mineText.value);
    renderMine();
    showStatus(n ? `${n} preset(s) importado(s).` : "Texto inválido: nada foi importado.");
  });

  qualityEl.value = getSettings().quality;
  qualityEl.addEventListener("change", () => setSettings({ quality: qualityEl.value as Quality }));

  hideEl.addEventListener("change", async () => {
    const areas = selected.filter(isArea);
    if (!areas.length) return;
    const hide = hideEl.checked;
    try {
      await OBR.scene.items.updateItems(areas, (items) => {
        for (const item of items) {
          if (!isArea(item)) continue;
          if (hide) hideDrawing(item); else showDrawing(item);
        }
      });
      showStatus("");
    } catch (error) {
      console.error(error);
      showStatus("Não foi possível alterar o desenho.");
    }
  });


  OBR.player.onChange(() => {
    manualIds = [];
    refresh("force");
  });

  OBR.scene.items.onChange(() => {
    refresh("soft");
  });

  OBR.scene.onReadyChange(() => {
    refresh("force");
  });

  window.addEventListener("storage", (e) => {
    if (e.key === SEL_KEY) refresh("force");
  });

  pickEl.addEventListener("change", () => {
    const id = pickEl.value;
    if (!id) return;
    manualIds = [id];
    OBR.player.select([id]).catch(() => {});
    refresh("force");
  });

  window.setInterval(() => { refresh("poll"); }, 1000);

  writeUi(draft);
  refresh("force");
}

OBR.onReady(() => {
  document.body.classList.add("obr-ready");
  render();
});
