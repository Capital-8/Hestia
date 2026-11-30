/**
 * W3-I18N — checklist da área `render` (painel + HUD) nos 7 idiomas.
 *
 * O dicionário em tempo de compilação já exige paridade (`Record<keyof typeof PT_RENDER, string>`);
 * este teste é o cinto de segurança em runtime: valores não vazios, placeholders `{x}` idênticos aos
 * do PT e nenhuma tradução cravada no PT exceto termos invariantes (PNG, EV, Ultra…) e cognatos
 * aprovados — os mesmos idiomas que de fato partilham a palavra com o português.
 */

import { describe, expect, it } from 'vitest';
import { t } from '../../i18n.ts';
import type { Lang } from '../tipos.ts';
import { PT_RENDER, EN_RENDER, ES_RENDER, DE_RENDER, FR_RENDER, IT_RENDER, PL_RENDER } from './render.ts';

type Tabela = Record<string, string>;

const DICS: Record<Lang, Tabela> = {
  pt: PT_RENDER as unknown as Tabela,
  en: EN_RENDER as unknown as Tabela,
  es: ES_RENDER as unknown as Tabela,
  de: DE_RENDER as unknown as Tabela,
  fr: FR_RENDER as unknown as Tabela,
  it: IT_RENDER as unknown as Tabela,
  pl: PL_RENDER as unknown as Tabela,
};

const OUTROS: readonly Lang[] = ['en', 'es', 'de', 'fr', 'it', 'pl'];
const CHAVES = Object.keys(PT_RENDER);
/** Chaves novas da W3-I18N (painel); as antigas `rl_*`/`rv_*` já foram revisadas na onda anterior. */
const NOVAS = CHAVES.filter((key) => key.startsWith('render.'));

/** Valores formados só por termos técnicos / formato numérico: iguais ao PT por definição. */
const INVARIANTES: ReadonlySet<string> = new Set([
  'Ultra',
  'JPEG — v2.',
  'Bloom',
  'Lens flare — F7.',
  'EV {v}',
  '{width}×{height} · {aspect} · {preset} · {formats} · {samples} · {mp} MP',
  '2K (2048 px)',
  '4K (4096 px)',
  '8K (8192 px)',
  'AgX',
  '{curve} · {look} · HDR {hdr}',
]);

/** Cognatos aprovados (`lang/chave`): o idioma usa naturalmente a mesma palavra que o pt. */
const COINCIDENCIAS: ReadonlySet<string> = new Set([
  'es/render.section.shadows', // "Sombras"
  'es/render.level.balanced', // "Equilibrada"
  'es/render.level.high', // "Alta"
  'es/render.level.capture', // "Captura"
  'es/render.output.formats', // "Formatos"
  'es/render.state.rendering', // "Renderizando" (verbo técnico "renderizar")
  'es/render.shadows.sharpness', // "Nitidez"
  'es/render.quality.sharpness.group', // "Nitidez" é a mesma palavra no es
  'es/render.quality.sharpness.enabled', // "Nitidez adaptativa" idem
  'es/render.lighting.sun', // "Sol" idem
  'en/render.lighting.fixtures.dimmer', // mesma palavra que o pt
  'de/render.lighting.fixtures.dimmer', // mesma palavra que o pt
  'it/render.lighting.fixtures.dimmer', // mesma palavra que o pt
  'es/render.undo.resetSharpnessEnabled', // mesma palavra que o pt
  'es/render.slider.label', // "Deslizador de {label}" (cognato natural no es; já estava no HEAD)
  'es/render.ground.mode', // "Terreno"
  'es/render.ground.mode.plane', // "Plano neutro"
  'es/render.camera.exposure.manual', // "Manual"
  'es/render.camera.exposure.interior', // "Interior" (termo igual ao PT)
  'en/render.camera.exposure.interior', // "Interior" (termo igual ao PT)
  'es/render.camera.dof.aperture', // "Abertura" (diafragma)
  'pl/render.future.atmosphere.title', // "Atmosfera" (termo igual ao PT)
  'it/render.future.atmosphere.title', // "Atmosfera" (termo igual ao PT)
  'en/render.camera.motionBlur', // "Motion blur" (termo igual ao PT)
  'es/render.hud.backend.native', // "Nativo"
  'it/render.level.high', // "Alta"
  'it/render.ground.mode', // "Terreno"
  'it/render.sky.group.wind', // "Vento"
  'it/render.hud.backend.native', // "Nativo"
  'en/render.camera.exposure.manual', // "Manual"
  'es/render.sky.clouds.cirrus', // "Cirros"
  // Nuvens (W28) e deslizador: cognatos naturais no es, já no HEAD (não são textos sem tradução).
  'es/render.sky.clouds.auto', // "Clima automático"
  'es/render.undo.resetCloudAuto', // "Restaurar clima automático"
  'es/render.section.textures', // "Texturas"
  'es/render.textures.quality.auto', // "Automática"
  'es/render.textures.variation.off', // "por material"
  'en/render.image.look.natural', // "Natural"
  'es/render.image.look.natural', // "Natural"
  'es/render.image.look.neutral', // "Neutro"
  'it/render.image.look.neutral', // "Neutro"
  'es/render.image.awb.label', // "Automático"
  'es/render.materials.scale', // "Escala"
  'es/render.materials.texture', // "Textura"
  'es/render.materials.library', // "Biblioteca"
  'es/render.materials.filter.all', // "Todos"
  'es/render.materials.filter.components', // "Componentes"
  'es/render.materials.cat.paint', // "Pinturas"
  'en/render.materials.type.metal', // "Metal"
  'es/render.materials.type.label', // "Tipo de material"
  'es/render.materials.type.generic', // "Genérico"
  'es/render.materials.type.metal', // "Metal"
  'es/render.materials.contrast', // "Contraste"
  'es/render.materials.reliefNormal', // "Mapa normal"
  'es/render.materials.reliefHeight', // "Mapa de altura"
  'fr/render.materials.contrast', // "Contraste"
  'it/render.materials.anisotropy', // "Anisotropia"
  'pl/render.materials.type.metal', // "Metal"
]);

const marcadores = (texto: string): string => (texto.match(/\{\w+\}/g) ?? []).sort().join(' ');

describe('área render — cobertura nos 7 idiomas', () => {
  it('toda chave do PT existe nos outros seis idiomas, sem sobras', () => {
    expect(CHAVES.length).toBeGreaterThan(160);
    for (const lang of OUTROS) {
      expect(Object.keys(DICS[lang]).sort(), `chaves ${lang}`).toEqual([...CHAVES].sort());
    }
  });

  it('toda chave tem valor não vazio nos 7 idiomas', () => {
    for (const key of CHAVES) {
      for (const lang of Object.keys(DICS) as Lang[]) {
        expect(DICS[lang][key], `${lang}/${key}`).toBeTruthy();
      }
    }
  });

  it('nenhuma tradução nova é igual ao PT, exceto invariantes e cognatos aprovados', () => {
    for (const key of NOVAS) {
      const pt = DICS.pt[key] ?? '';
      if (INVARIANTES.has(pt)) continue;
      for (const lang of OUTROS) {
        if (COINCIDENCIAS.has(`${lang}/${key}`)) continue;
        expect(DICS[lang][key] ?? '', `${lang}/${key} repetiu o PT: ${pt}`).not.toBe(pt);
      }
    }
  });

  it('as variáveis {n} do PT aparecem em todas as traduções da chave', () => {
    for (const key of CHAVES) {
      const esperado = marcadores(DICS.pt[key] ?? '');
      if (esperado === '') continue;
      for (const lang of OUTROS) {
        expect(marcadores(DICS[lang][key] ?? ''), `${lang}/${key}`).toBe(esperado);
      }
    }
  });
});

describe('área render — contratos literais lidos pelos testes do painel', () => {
  it('o PT reconstrói as strings exatas que o painel testava no código', () => {
    expect(t('pt', 'render.field.reset', { label: 'Largura' })).toBe('Restaurar Largura');
    expect(t('pt', 'render.output.summary', {
      width: 1920, height: 1080, aspect: '16:9', preset: 'Captura', formats: 'PNG', samples: '64 amostras', mp: '2,1',
    })).toBe('1920×1080 · 16:9 · Captura · PNG · 64 amostras · 2,1 MP');
    expect(t('pt', 'render.block.capturing')).toBe('Captura em andamento.');
    expect(t('pt', 'render.block.readOnly')).toBe('Configuração de uma versão mais nova: somente leitura.');
    expect(t('pt', 'render.format.phase', { format: 'EXR', phase: 'F4' })).toBe('EXR — F4: formato ainda não produzido nesta fase.');
    expect(t('pt', 'render.samples.phase')).toBe('Amostras altas — F4.');
    expect(t('pt', 'render.error.width.min', { min: 320 })).toBe('A largura mínima é 320 px.');
    expect(t('pt', 'render.output.dir.desktop')).toBe('A pasta de destino só existe no renderizador desktop.');
    expect(t('pt', 'render.shadows.off')).toBe('Sombras desligadas');
    expect(t('pt', 'render.ground.project.note')).toBe('Sem terreno no projeto, cai no plano neutro');
    expect(t('pt', 'render.camera.ev')).toBe('Compensação (EV)');
    expect(t('pt', 'render.future.textures.reason')).toBe('Texturas e materiais — F2: PBR e overrides entram na fase 2.');
    expect(t('pt', 'render.reset.all.confirm')).toBe('Restaurar todos os settings do render? Esta ação pode ser desfeita com um “Desfazer”.');
    expect(t('pt', 'render.hud.shortcuts')).toBe('1/2: modo · F: enquadrar · Home: repor · ?: atalhos');
  });

  it('amostras do vocabulário nos demais idiomas (valores calculados à mão, da ficha)', () => {
    expect(t('en', 'render.section.camera')).toBe('Camera and exposure');
    expect(t('en', 'render.level.balanced')).toBe('Balanced');
    expect(t('es', 'render.undo.shadowsOn')).toBe('Activar sombras');
    expect(t('de', 'render.block.capturing')).toBe('Aufnahme läuft.');
    expect(t('fr', 'render.shadows.off')).toBe('Ombres désactivées');
    expect(t('it', 'render.quality.taa.label')).toBe('Accumulazione temporale');
    expect(t('pl', 'render.quality.fps.unlimited')).toBe('Bez limitu');
  });

  it('W16b — bloom e temperatura de cor existem nos 7 idiomas', () => {
    const chaves = [
      'render.camera.bloom',
      'render.camera.temperature.label',
      'render.camera.temperature.strength',
      'render.undo.bloom',
      'render.undo.resetBloom',
      'render.undo.temperature',
      'render.undo.resetTemperature',
      'render.undo.temperatureStrength',
      'render.undo.resetTemperatureStrength',
    ];
    for (const key of chaves) {
      for (const lang of Object.keys(DICS) as Lang[]) {
        expect(DICS[lang][key], `${lang}/${key}`).toBeTruthy();
      }
    }
    expect(t('pt', 'render.camera.bloom')).toBe('Bloom');
    expect(t('pt', 'render.camera.temperature.strength')).toBe('Intensidade da temperatura');
    expect(t('en', 'render.undo.resetBloom')).toBe('Restore bloom');
    expect(t('de', 'render.undo.bloom')).toBe('Bloom ändern');
    expect(t('pl', 'render.undo.resetTemperatureStrength')).toBe('Przywróć siłę temperatury barwowej');
    expect(t('es', 'render.undo.resetTemperature')).toBe('Restablecer temperatura de color');
    expect(t('fr', 'render.camera.temperature.strength')).toBe('Intensité de la température');
    expect(t('it', 'render.undo.temperature')).toBe('Modifica temperatura del colore');
  });
});
