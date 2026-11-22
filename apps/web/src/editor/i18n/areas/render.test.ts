/**
 * Cobertura i18n da área `render` (ficha W3-I18N).
 *
 * Para cada chave de `PT_RENDER`:
 * - o valor existe e não é vazio nos 7 idiomas (pt, en, es, de, fr, it, pl);
 * - nenhuma tradução é igual ao texto PT, salvo a lista explícita de termos invariantes
 *   (siglas técnicas — WASM, PNG, MP — e palavras idênticas no idioma alvo, como
 *   “Sombras” em espanhol ou “Ultra” em todos);
 * - os placeholders `{…}` do PT aparecem com os mesmos nomes em todas as traduções.
 *
 * O teste também prova o registro da área em `editor/i18n.ts`: cada chave resolve
 * (fallback EN→PT nunca disparado) nos 7 dicionários completos.
 */

import { describe, expect, it } from 'vitest';
import { I18N } from '../../i18n.ts';
import { PT_RENDER, EN_RENDER, ES_RENDER, DE_RENDER, FR_RENDER, IT_RENDER, PL_RENDER } from './render.ts';
import type { Lang } from '../tipos.ts';

const TABELAS = { pt: PT_RENDER, en: EN_RENDER, es: ES_RENDER, de: DE_RENDER, fr: FR_RENDER, it: IT_RENDER, pl: PL_RENDER } as const;
const LANGS = Object.keys(TABELAS) as Array<keyof typeof TABELAS>;

/**
 * Chaves cuja tradução pode (legitimamente) ser igual ao PT:
 * - nomes de produto/termos técnicos invariáveis: “Render”, “WASM”, “Panorama”, “v2”, resumo só com
 *   placeholders e unidades (MP), rótulo de EV com número, motivo de JPEG/Bloom/Lens flare com fase;
 * - palavras idênticas no idioma alvo (cognatas exatas): “Sol”/es, “Alta”/es·it, “Pronto”/it,
 *   “Órbita”/es, “Vídeo”/es, “Captura”/es, “Galeria”/pl, “Básico”/es, “elementos”/es,
 *   “Renderizador”/es, “nativo”/es·it, “Renderizando…”/es, “Norte”/es, “Sombras”/es,
 *   “Equilibrada”/es, “Ultra”, “Formatos”/es, “Nitidez”/es, “Terreno”/es·it, “Plano neutro”/es,
 *   “Manual”/en·es, “Atmosfera”/it·pl.
 * Qualquer igualdade fora desta lista é falha de tradução.
 */
const INVARIANTES: ReadonlyArray<keyof typeof PT_RENDER> = [
  'rl_sun',
  'rl_high',
  'rl_ready',
  'rv_tab_render',
  'rv_nav_orbit',
  'rv_capture_panorama',
  'rv_capture_video',
  'rv_ribbon_capture',
  'rv_ribbon_gallery',
  'rv_panel_title',
  'rv_panel_basic',
  'rv_status_elements',
  'rv_status_backend',
  'rv_status_backend_native',
  'rv_status_backend_wasm',
  'rv_badge_v2',
  'rv_status_rendering',
  'rv_aria_north',
  'render.state.rendering',
  'render.section.shadows',
  'render.level.balanced',
  'render.level.high',
  'render.level.ultra',
  'render.level.capture',
  'render.output.formats',
  'render.output.jpeg.reason',
  'render.output.summary',
  'render.shadows.sharpness',
  'render.ground.mode',
  'render.ground.mode.plane',
  'render.camera.exposure.manual',
  'render.camera.evLabel',
  'render.camera.bloom.reason',
  'render.camera.flare.reason',
  'render.future.atmosphere.title',
  'render.hud.backend.native',
];

describe('área render — cobertura nos 7 idiomas', () => {
  it('toda chave de PT_RENDER existe e não é vazia em pt, en, es, de, fr, it e pl', () => {
    for (const lang of LANGS) {
      const tabela = TABELAS[lang];
      for (const key of Object.keys(PT_RENDER) as Array<keyof typeof PT_RENDER>) {
        expect(tabela[key], `${lang}:${key}`).toBeDefined();
        expect((tabela[key] ?? '').trim().length, `${lang}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('nenhuma tradução repete o texto PT, salvo os termos invariantes listados', () => {
    for (const key of Object.keys(PT_RENDER) as Array<keyof typeof PT_RENDER>) {
      const pt = PT_RENDER[key];
      for (const lang of LANGS.filter((l) => l !== 'pt')) {
        const valor = TABELAS[lang][key];
        if (valor === pt) {
          expect(INVARIANTES, `${lang}:${key} igual ao PT fora da lista de invariantes`).toContain(key);
        }
      }
    }
  });

  it('os placeholders {…} do PT aparecem com os mesmos nomes em todas as traduções', () => {
    const vars = (texto: string): string[] =>
      (texto.match(/\{[a-zA-Z]+\}/g) ?? []).sort();
    for (const key of Object.keys(PT_RENDER) as Array<keyof typeof PT_RENDER>) {
      const ptVars = vars(PT_RENDER[key]);
      for (const lang of LANGS.filter((l) => l !== 'pt')) {
        expect(vars(TABELAS[lang][key]), `${lang}:${key}`).toEqual(ptVars);
      }
    }
  });

  it('a área está registrada em editor/i18n: cada chave resolve nos 7 dicionários completos', () => {
    for (const key of Object.keys(PT_RENDER) as Array<keyof typeof PT_RENDER>) {
      for (const lang of LANGS as readonly Lang[]) {
        const resolvido = (I18N[lang] as Partial<Record<keyof typeof PT_RENDER, string>>)[key];
        expect(resolvido, `${lang}:${key} não registrado em editor/i18n`).toBeDefined();
        expect((resolvido ?? '').trim().length, `${lang}:${key}`).toBeGreaterThan(0);
      }
      // O PT do dicionário é o próprio texto da área (fonte única, sem cópia divergente).
      expect(I18N.pt[key]).toBe(PT_RENDER[key]);
    }
  });
});
