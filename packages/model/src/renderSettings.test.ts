import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SESSION_QUALITY,
  SCHEMA_VERSION,
  canonicalJson,
  createEmptyProject,
  migrateProject,
  renderBlockStatus,
  renderIssues,
  renderOf,
  renderSettingsHash,
  renderSettingsHashOf,
  renderSettingsOf,
  seedRender,
  trueNorthOffsetSeed,
  validateProject,
  type RenderSettings,
} from './index.ts';

/** Lê um JSON versionado a partir da raiz do repositório. */
const readRepo = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'));

/** Lê uma fixture versionada em `tests/render/contract`. */
const fixture = (path: string): unknown => readRepo(`tests/render/contract/${path}`);

/** Host fixo: os campos que não vêm do projeto (dia/fuso/localização da máquina). */
const HOST = { date: '2026-03-21', timeZone: -3, latitude: 0, longitude: 0 } as const;

const canonicalSettingsFixture = (): RenderSettings => {
  const raw = readRepo('docs/render/fixtures/settings.default.json') as Record<string, unknown> & { $schema?: string };
  const { $schema: _schema, ...settings } = raw;
  return settings as unknown as RenderSettings;
};

describe('Project.render — presença, defaults e semeadura (T-V1-053/T-V1-055/T-R7/T-R8)', () => {
  it('projeto novo nasce sem render e a semeadura é só em memória', () => {
    const p = createEmptyProject();
    expect(p.render).toBeUndefined();
    expect('render' in p).toBe(false);
    const r = renderOf(p, HOST);
    expect(r.version).toBe(1);
    expect(r.atmosphere.timeOfDay).toBe(14);
    expect(r.atmosphere.date).toBe('2026-03-21');
    expect(r.atmosphere.timeZone).toBe(-3);
    expect(r.quality).toEqual(DEFAULT_PROJECT_RENDER_QUALITY);
    expect(r.output).toEqual({ ...DEFAULT_RENDER_OUTPUT, formats: [...DEFAULT_RENDER_OUTPUT.formats] });
    expect(r.materialOverrides).toEqual({});
    // A leitura não grava.
    expect('render' in p).toBe(false);
  });

  it('sem render, o settings efetivo é o settings.default.json (host controlado)', () => {
    const p = createEmptyProject();
    const settings = renderSettingsOf(p, {}, { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 });
    expect(settings).toEqual(canonicalSettingsFixture());
    expect(settings.quality).toEqual({
      preview: DEFAULT_RENDER_SESSION_QUALITY.preview,
      atmosphere: 'high',
      shadows: 'high',
      textures: 'auto',
      capture: 'capture',
      denoise: false,
      temporalAA: DEFAULT_RENDER_SESSION_QUALITY.temporalAA,
      maxFps: DEFAULT_RENDER_SESSION_QUALITY.maxFps,
    });
  });

  it('trueNorthOffset é graus(norteVerdadeiro), mesmo sentido e sem somar 180° (D-R-SEED)', () => {
    const p = createEmptyProject();
    expect(trueNorthOffsetSeed(p)).toBe(0);
    p.localizacao = { origemE: 0, origemN: 0, cotaZero: 0, norteVerdadeiro: Math.PI / 2 };
    expect(trueNorthOffsetSeed(p)).toBe(90);
    p.localizacao.norteVerdadeiro = Math.PI;
    expect(trueNorthOffsetSeed(p)).toBe(180);
    p.localizacao.norteVerdadeiro = (3 * Math.PI) / 2;
    expect(trueNorthOffsetSeed(p)).toBe(-90);
    expect(renderOf(p, HOST).atmosphere.trueNorthOffset).toBe(-90);
  });

  it('seedRender é cópia: mutar o retorno não contamina os defaults', () => {
    const p = createEmptyProject();
    const a = seedRender(p, HOST);
    a.atmosphere.sun.intensity = 0.1;
    a.output.formats.push('exr');
    const b = seedRender(p, HOST);
    expect(b.atmosphere.sun.intensity).toBe(1);
    expect(b.output.formats).toEqual(['png', 'exr']);
  });
});

describe('Project.render — leitura tolerante (T-V1-055/T-V1-056/T-R8/T-R9/T-R10)', () => {
  it('arquivo parcial completa por bloco e preserva os desconhecidos, sem gravar', () => {
    const p = migrateProject(fixture('fixtures/project.render.partial.json'));
    const r = renderOf(p, HOST);
    expect(r.atmosphere.timeOfDay).toBe(18);
    expect((r.atmosphere as unknown as Record<string, unknown>).futureOnlyHere).toBe(true);
    expect(r.quality).toEqual(DEFAULT_PROJECT_RENDER_QUALITY);
    expect(r.shadows.enabled).toBe(true);
    expect(r.ground.mode).toBe('project');
    expect(r.output.width).toBe(2560);
    expect(r.output.height).toBe(1440);
    expect(r.output.formats).toEqual(['png', 'exr']);
    expect(r.output.samples).toBe(64);
    expect(JSON.parse(JSON.stringify(p.render))).toEqual((fixture('fixtures/project.render.partial.json') as { render: unknown }).render);
  });

  it('arquivo fora de faixa abre; campos viram default sem clamp e com issues render-*', () => {
    const p = migrateProject(fixture('invalid/project.render.out-of-range.json'));
    const issues = renderIssues(p, HOST);
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('render-field-invalid');
    expect(issues.every((i) => i.severity === 'warning')).toBe(true);
    const paths = issues.filter((i) => i.code === 'render-field-invalid').map((i) => i.message);
    expect(paths.some((m) => m.includes('render.atmosphere.timeOfDay'))).toBe(true);
    expect(paths.some((m) => m.includes('render.output.samples'))).toBe(true);

    const r = renderOf(p, HOST);
    // Sem clamp: 99 → default 14 (não 24); 9 → 0/1; 9000 → 1920; 1 sample → 64.
    expect(r.atmosphere.timeOfDay).toBe(14);
    expect(r.atmosphere.latitude).toBe(0);
    expect(r.atmosphere.longitude).toBe(0);
    expect(r.atmosphere.sun.intensity).toBe(1);
    expect(r.atmosphere.fog.steps).toBe(0);
    expect(r.atmosphere.sky.mode).toBe('cubemap');
    expect(r.atmosphere.exposure.auto).toBe(true);
    expect(r.quality.textures).toBe('auto');
    expect(r.quality.capture).toBe('capture');
    expect(r.quality.denoise).toBe(false);
    expect(r.shadows.quality).toBe('ultra'); // valor válido sobrevive
    expect(r.shadows.sharpness).toBe(0.5);
    expect(r.ground.mode).toBe('project');
    expect(r.ground.color).toBe('#9d9c96');
    expect(r.output.width).toBe(1920);
    // `jpg` não é formato da v1: é descartado com aviso; o `png` válido permanece.
    expect(r.output.formats).toEqual(['png']);
    expect(r.output.samples).toBe(64);
    expect(r.output.basename).toBeUndefined();
    // Conhecidos inválidos caem no default; os desconhecidos sobrevivem.
    expect((r as unknown as Record<string, unknown>).futureBlock).toEqual({ kept: true });
    expect((r.materialOverrides.mat_fixture as unknown as Record<string, unknown>).futureParam).toBe(true);
    expect(r.materialOverrides['mat_fixture']?.gloss).toBeUndefined();
    expect(validateProject(p).some((i) => i.code === 'render-field-invalid')).toBe(true);
  });

  it('bloco não-objeto é ignorado com aviso e semeia em memória', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = 'x';
    expect(renderBlockStatus(p)).toBe('invalid');
    expect(renderIssues(p).map((i) => i.code)).toEqual(['render-block-invalid']);
    expect(renderOf(p, HOST).atmosphere.timeOfDay).toBe(14);
  });

  it('version inválida invalida o bloco; version futura preserva o cru e não interpreta', () => {
    const raw = fixture('fixtures/project.render.full.json') as Record<string, unknown>;
    const render = raw.render as Record<string, unknown>;

    const invalido = createEmptyProject();
    (invalido as unknown as Record<string, unknown>).render = { ...render, version: 0 };
    expect(renderIssues(invalido).map((i) => i.code)).toEqual(['render-version-invalid']);

    const futuro = migrateProject({ ...raw, render: { ...render, version: 2 } });
    expect(futuro.render).toEqual({ ...render, version: 2 });
    expect(renderBlockStatus(futuro)).toBe('newer');
    expect(renderIssues(futuro).map((i) => i.code)).toEqual(['render-version-newer']);
    // `renderOf` não interpreta o bloco de versão futura: devolve a semeadura.
    const r = renderOf(futuro, HOST);
    expect(r.atmosphere.timeOfDay).toBe(14);
    expect((r as unknown as Record<string, unknown>).futureBlock).toBeUndefined();
    expect(() => renderSettingsOf(futuro)).toThrow(/versão mais nova/i);
    // O objeto cru continua intacto.
    expect(futuro.render).toEqual({ ...render, version: 2 });
  });

  it('output vazio ou acima de 64 MP volta ao default (sem clamp)', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, output: { formats: [], width: 8192, height: 8192 } };
    const r = renderOf(p);
    expect(r.output.formats).toEqual(['png', 'exr']);
    expect(r.output.width).toBe(1920);
    expect(r.output.height).toBe(1080);
    const codes = renderIssues(p).filter((i) => i.code === 'render-field-invalid').map((i) => i.message);
    expect(codes.some((m) => m.includes('render.output.formats'))).toBe(true);
    expect(codes.some((m) => m.includes('render.output.width'))).toBe(true);
  });

  it('terreno ausente e override órfão avisam sem apagar (T-R11/T-R12)', () => {    const p = createEmptyProject();
    p.materials = {};
    (p as unknown as Record<string, unknown>).render = {
      version: 1,
      ground: { mode: 'project' },
      materialOverrides: { mat_que_sumiu: { color: '#ffffff' } },
    };
    const codes = renderIssues(p).map((i) => i.code);
    expect(codes).toContain('render-ground-no-terrain');
    expect(codes).toContain('render-override-orphan');
    expect(renderOf(p).ground.mode).toBe('project');
    expect(renderOf(p).materialOverrides.mat_que_sumiu).toEqual({ color: '#ffffff' });
  });
});

describe('Project.render — projeção estrita e hash canônico (T-V1-057/T-R14/T-R19)', () => {
  it('projeta só campos conhecidos, com a sessão, e ignora os desconhecidos do arquivo', () => {
    const p = migrateProject(fixture('fixtures/project.render.full.json'));
    const settings = renderSettingsOf(p, { quality: { preview: 'high', temporalAA: false, maxFps: 30 } }, HOST);
    expect(settings.version).toBe(1);
    expect(settings.quality).toMatchObject({ preview: 'high', atmosphere: 'ultra', shadows: 'medium', textures: '4k', capture: 'capture', denoise: false, temporalAA: false, maxFps: 30 });
    // `skybox.hash` é metadado de projeto, não campo do settings de fio.
    expect((settings.atmosphere.sky.skybox as unknown as Record<string, unknown>).hash).toBeUndefined();
    expect(JSON.stringify(settings)).not.toContain('futureBlock');
    expect(JSON.stringify(settings)).not.toContain('futureAtmosphereField');
    expect(JSON.stringify(settings)).not.toContain('futureParam');
    expect(Object.keys(settings)).toEqual(['version', 'atmosphere', 'quality', 'shadows', 'ground']);
    expect(JSON.parse(JSON.stringify(settings))).toEqual(settings);
  });

  it('sessão inválida é recusada (fio estrito, sem clamp)', () => {
    const p = createEmptyProject();
    expect(() => renderSettingsOf(p, { quality: { maxFps: 45 as never } })).toThrow(/maxFps/);
    expect(() => renderSettingsOf(p, { quality: { preview: 'medium' as never } })).toThrow(/preview/);
  });

  it('canonicalJson ordena chaves, normaliza -0 e recusa NaN/Inf', () => {
    expect(canonicalJson({ b: 1, a: [true, null, { d: -0, c: 1e-7 }] })).toBe('{"a":[true,null,{"c":1e-7,"d":0}],"b":1}');
    expect(() => canonicalJson({ x: Number.NaN })).toThrow();
    expect(() => canonicalJson({ x: Number.POSITIVE_INFINITY })).toThrow();
  });

  it('settingsHash é estável e independente da ordem de chaves', () => {
    const p = migrateProject(fixture('fixtures/project.render.full.json'));
    const settings = renderSettingsOf(p, {}, HOST);
    const h1 = renderSettingsHash(settings);
    expect(h1).toMatch(/^blake3:[0-9a-f]{64}$/);
    expect(renderSettingsHash(settings)).toBe(h1);
    expect(renderSettingsHashOf(p, {}, HOST)).toBe(h1);
    // Mesmo conteúdo, chaves inseridas em ordem inversa: mesmo JSON canônico e mesmo hash.
    const reversed = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(settings)) as Record<string, unknown>).reverse()) as unknown as RenderSettings;
    expect(canonicalJson(reversed)).toBe(canonicalJson(settings));
    expect(renderSettingsHash(reversed)).toBe(h1);
  });

  it('hash do settings default é o vetor canônico fixo (paridade Rust fecha na F1.5)', () => {
    const p = createEmptyProject();
    const settings = renderSettingsOf(p, {}, { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 });
    // Valor fixo: qualquer mudança de forma/canonização muda o hash e reprova. O mesmo vetor vai ao lado Rust.
    expect(renderSettingsHash(settings)).toBe('blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7');
  });

  it('migrar para o esquema atual não muda o schemaVersion (sem bump)', () => {
    expect(SCHEMA_VERSION).toBe(30);
    const p = migrateProject(fixture('fixtures/project.render.full.json'));
    expect(p.schemaVersion).toBe(30);
  });
});
