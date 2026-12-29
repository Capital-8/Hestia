import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_PHOTO,
  DEFAULT_RENDER_SESSION_QUALITY,
  DEFAULT_RENDER_SHARPNESS,
  DEFAULT_RENDER_VIDEO,
  RECOMMENDED_RENDER_PHOTO,
  RENDER_MAX_OUTPUT_SAMPLES,
  RENDER_MAX_SAVED_VIEWS,
  RENDER_OUTPUT_LEVELS,
  RENDER_WEB_LIMITS,
  SCHEMA_VERSION,
  canonicalJson,
  createEmptyProject,
  localizacaoNaoDefinida,
  renderLevelOfSamples,
  renderLevelSamples,
  renderLevelSeconds,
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

/** Nó mínimo do JSON Schema draft 2020-12 usado pelo `render-settings.schema.json`. */
interface SchemaNode {
  $ref?: string;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  uniqueItems?: boolean;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  additionalProperties?: boolean | SchemaNode;
  $defs?: Record<string, SchemaNode>;
}

const settingsSchema = readRepo('docs/render/schemas/render-settings.schema.json') as SchemaNode;

/**
 * Validador mínimo (type/enum/const/required/faixas/pattern/items/$ref) para o teste provar o settings
 * projetado contra o schema versionado, sem dependência nova. O gate `check-render-contracts --strict`
 * faz a mesma validação nas fixtures.
 */
function schemaErrors(value: unknown, schema: SchemaNode = settingsSchema, root: SchemaNode = settingsSchema, at = '$'): string[] {
  if (schema.$ref) {
    const name = schema.$ref.replace('#/$defs/', '');
    const target = root.$defs?.[name];
    return target ? schemaErrors(value, target, root, at) : [`${at}: $ref não resolve (${schema.$ref})`];
  }
  const errors: string[] = [];
  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) errors.push(`${at}: fora de const`);
  if (schema.enum && !schema.enum.some((option) => JSON.stringify(option) === JSON.stringify(value))) errors.push(`${at}: fora do enum`);
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' && Number.isInteger(value) ? 'integer' : typeof value;
    if (!types.some((type) => type === actual || (type === 'number' && actual === 'integer'))) return [...errors, `${at}: tipo ${types.join('|')} esperado, achou ${actual}`];
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: abaixo do mínimo`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${at}: acima do máximo`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: não casa com o pattern`);
  if (Array.isArray(value)) {
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) errors.push(`${at}: itens repetidos`);
    if (schema.items) value.forEach((item, index) => errors.push(...schemaErrors(item, schema.items, root, `${at}[${index}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const object = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!(key in object)) errors.push(`${at}.${key}: obrigatório`);
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in object) errors.push(...schemaErrors(object[key], sub, root, `${at}.${key}`));
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(object)) if (!(key in (schema.properties ?? {}))) errors.push(`${at}.${key}: propriedade extra`);
    }
  }
  return errors;
}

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
    // O antigo padrão 64 sem nível salvo vira o novo padrão (Alto, 32). // premissa atualizada: liberado pelo dono 11/12
    expect(r.output.samples).toBe(32);
    expect(r.output.level).toBe('high');
    expect(r.output.level).toBe('high');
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
    // Sem clamp: 99 → default 14 (não 24); 9 → 0/1; 9000 é preservado (aviso render-output-limit); 65 537 amostras → padrão (128).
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
    expect(r.output.width).toBe(9000);
    expect(codes).toContain('render-output-limit');
    // `jpg` não é formato da v1: é descartado com aviso; o `png` válido permanece.
    expect(r.output.formats).toEqual(['png']);
    expect(r.output.samples).toBe(32); // premissa atualizada: liberado pelo dono 11/12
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

  it('output acima do limite do host é preservado com aviso, sem clamp (T-R18)', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, output: { formats: [], width: 8192, height: 8192 } };
    const r = renderOf(p);
    expect(r.output.formats).toEqual(['png', 'exr']);
    expect(r.output.width).toBe(8192);
    expect(r.output.height).toBe(8192);
    const issues = renderIssues(p);
    const paths = issues.filter((i) => i.code === 'render-field-invalid').map((i) => i.message);
    expect(paths.some((m) => m.includes('render.output.formats'))).toBe(true);
    expect(issues.some((i) => i.code === 'render-output-limit')).toBe(true);

    // 7680×4320 preserva no host web (4096/lado, 32 MP) e o job recusaria: só aviso, zero clamp.
    (p as unknown as Record<string, unknown>).render = { version: 1, output: { width: 7680, height: 4320, formats: ['png'] } };
    const hostWeb = { ...HOST, limits: RENDER_WEB_LIMITS };
    expect(renderOf(p, hostWeb).output).toMatchObject({ width: 7680, height: 4320 });
    expect(renderIssues(p, hostWeb).some((i) => i.code === 'render-output-limit')).toBe(true);

    // 9000 no desktop também preserva (o schema/job recusa; o arquivo não perde o valor).
    (p as unknown as Record<string, unknown>).render = { version: 1, output: { width: 9000, height: 640, formats: ['png'] } };
    expect(renderOf(p).output.width).toBe(9000);
    expect(renderIssues(p).some((i) => i.code === 'render-output-limit')).toBe(true);

    // Formato conhecido que o host não aceita: mantém e avisa `render-output-unsupported`.
    (p as unknown as Record<string, unknown>).render = { version: 1, output: { formats: ['exr'] } };
    expect(renderIssues(p, { ...HOST, limits: RENDER_WEB_LIMITS }).some((i) => i.code === 'render-output-unsupported')).toBe(true);
    expect(renderOf(p, { ...HOST, limits: RENDER_WEB_LIMITS }).output.formats).toEqual(['exr']);
  });

  it('B2: capture/denoise do arquivo abrem com aviso e nunca chegam ao fio', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = {
      version: 1,
      quality: { atmosphere: 'capture', shadows: 'capture', textures: 'auto', capture: 'capture', denoise: true },
      shadows: { quality: 'capture' },
    };
    const issues = renderIssues(p, HOST);
    const invalid = issues.filter((i) => i.code === 'render-field-invalid').map((i) => i.message);
    expect(invalid.some((m) => m.includes('render.quality.atmosphere'))).toBe(true);
    expect(invalid.some((m) => m.includes('render.quality.shadows'))).toBe(true);
    expect(invalid.some((m) => m.includes('render.quality.denoise'))).toBe(true);
    expect(invalid.some((m) => m.includes('render.shadows.quality'))).toBe(true);

    const r = renderOf(p, HOST);
    expect(r.quality).toMatchObject({ atmosphere: 'high', shadows: 'high', capture: 'capture', denoise: false });
    expect(r.shadows.quality).toBe('high');

    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality).toMatchObject({ atmosphere: 'high', shadows: 'high', capture: 'capture', denoise: false });
    expect(settings.shadows.quality).toBe('high');
    // O settings projetado valida contra o schema versionado.
    expect(schemaErrors(settings)).toEqual([]);
    // Prova de dente: a fixture com o que a projeção antiga emitia é recusada de forma observável.
    expect(schemaErrors(fixture('invalid/render-settings.invalid-quality.json')).length).toBeGreaterThan(0);
  });

  it('A1: bloco sem atmosphere semeia data/fuso/norte do host (SPEC §3.2/D-R-SEED)', () => {
    const p = createEmptyProject();
    p.localizacao = { origemE: 0, origemN: 0, cotaZero: 0, norteVerdadeiro: Math.PI / 2 };
    for (const render of [{ version: 1, output: { width: 2560 } }, { version: 1, quality: { atmosphere: 'ultra' } }]) {
      (p as unknown as Record<string, unknown>).render = render;
      expect(renderIssues(p, HOST).filter((i) => i.code === 'render-field-invalid')).toEqual([]);
      const r = renderOf(p, HOST);
      expect(r.atmosphere.date).toBe('2026-03-21');
      expect(r.atmosphere.timeZone).toBe(-3);
      expect(r.atmosphere.trueNorthOffset).toBe(90);
    }
  });

  it('M1: skybox.file exige caminho relativo com extensão .hdr/.exr', () => {
    const p = createEmptyProject();
    const fileIssues = (): string[] =>
      renderIssues(p, HOST)
        .filter((i) => i.code === 'render-field-invalid')
        .map((i) => i.message);
    for (const file of ['hdri/praca.hdr', 'hdri/noite.EXR']) {
      (p as unknown as Record<string, unknown>).render = { version: 1, atmosphere: { sky: { skybox: { file } } } };
      expect(renderOf(p, HOST).atmosphere.sky.skybox.file).toBe(file);
      expect(fileIssues().some((m) => m.includes('render.atmosphere.sky.skybox.file'))).toBe(false);
    }
    for (const file of ['/home/u/x.hdr', 'C:\\x.hdr', '../x.hdr', 'hdri/x.png', 'ceu.ktx2', '']) {
      (p as unknown as Record<string, unknown>).render = { version: 1, atmosphere: { sky: { skybox: { file } } } };
      expect(renderOf(p, HOST).atmosphere.sky.skybox.file).toBe(null);
      expect(fileIssues().some((m) => m.includes('render.atmosphere.sky.skybox.file'))).toBe(true);
    }
  });

  it('terreno ausente e override órfão avisam sem apagar (T-R11/T-R12)', () => {
    const p = createEmptyProject();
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

describe('W45 — localização padrão coerente com o fuso', () => {
  it('projeto sem localização e fuso −3 semeia São Paulo (−23,55 / −46,63)', () => {
    const r = renderOf(createEmptyProject(), { date: '2026-03-21', timeZone: -3 });
    expect(r.atmosphere.timeZone).toBe(-3);
    expect(r.atmosphere.latitude).toBe(-23.55);
    expect(r.atmosphere.longitude).toBe(-46.63);
  });

  it('fuso +1 sem localização usa longitude 15 (15 × fuso) e latitude 0', () => {
    const r = renderOf(createEmptyProject(), { date: '2026-03-21', timeZone: 1 });
    expect(r.atmosphere.latitude).toBe(0);
    expect(r.atmosphere.longitude).toBe(15);
  });

  it('bloco sem atmosfera também semeia o padrão do fuso; fuso +14 fica na faixa do schema', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, atmosphere: {} };
    const r = renderOf(p, { date: '2026-03-21', timeZone: 14 });
    // 15 × 14 = 210°; o equivalente canônico em −180…180 é −150°.
    expect(r.atmosphere.latitude).toBe(0);
    expect(r.atmosphere.longitude).toBe(-150);
    expect(schemaErrors(renderSettingsOf(createEmptyProject(), {}, { date: '2026-03-21', timeZone: 14 }))).toEqual([]);
  });

  it('projeto com localização gravada não muda (literais)', () => {
    const p = createEmptyProject();
    const semente = seedRender(p, HOST);
    p.render = {
      ...semente,
      atmosphere: { ...semente.atmosphere, timeZone: 1, latitude: 48.8566, longitude: 2.3522 },
    };
    const r = renderOf(p, { date: '2026-03-21', timeZone: -3 });
    expect(r.atmosphere.timeZone).toBe(1);
    expect(r.atmosphere.latitude).toBe(48.8566);
    expect(r.atmosphere.longitude).toBe(2.3522);
  });

  it('localizacaoNaoDefinida distingue bloco ausente, atmosfera sem local e local gravado', () => {
    const semBloco = createEmptyProject();
    expect(localizacaoNaoDefinida(semBloco)).toBe(true);

    const semLocal = createEmptyProject();
    (semLocal as unknown as Record<string, unknown>).render = { version: 1, atmosphere: { timeZone: -3 } };
    expect(localizacaoNaoDefinida(semLocal)).toBe(true);

    const comLocal = createEmptyProject();
    const semente = seedRender(comLocal, HOST);
    comLocal.render = {
      ...semente,
      atmosphere: { ...semente.atmosphere, latitude: -23.55, longitude: -46.63 },
    };
    expect(localizacaoNaoDefinida(comLocal)).toBe(false);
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
    // Valor fixo: qualquer mudança de forma/canonização muda o hash e reprova.
    // F1.16 entrega só o lado TS, mais a prova de dente da fixture inválida (ver check-render-contracts);
    // a paridade TS↔Rust com vetor canônico compartilhado (JSON + hash) fica registrada para a F1.5.
    expect(renderSettingsHash(settings)).toBe('blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7');
  });

  it('modo de exposição interior é aditivo e o legado preserva o hash', () => {
    const base = createEmptyProject();
    const baseHash = renderSettingsHash(renderSettingsOf(base, {}, HOST));

    const p = createEmptyProject();
    p.render = renderOf(p, HOST);
    p.render.atmosphere.exposure.mode = 'interior';
    const interior = renderSettingsOf(p, {}, HOST);
    expect(interior.atmosphere.exposure).toEqual({ auto: true, mode: 'interior', target: 0.18, ev: 0, adaptationSpeed: 2 });
    expect(renderSettingsHash(interior)).not.toBe(baseHash);

    // `auto` (padrão) não entra no fio: o hash volta ao antigo.
    p.render.atmosphere.exposure.mode = 'auto';
    const automatic = renderSettingsOf(p, {}, HOST);
    expect(automatic.atmosphere.exposure).not.toHaveProperty('mode');
    expect(renderSettingsHash(automatic)).toBe(baseHash);

    // Projeto antigo com `auto: false` (sem `mode`) continua manual sem o campo novo.
    const legacy = createEmptyProject();
    legacy.render = renderOf(legacy, HOST);
    legacy.render.atmosphere.exposure = { auto: false, target: 0.18, ev: 0, adaptationSpeed: 2 };
    const normalized = renderOf(legacy, HOST);
    expect(normalized.atmosphere.exposure.mode).toBe('manual');
    const manual = renderSettingsOf(legacy, {}, HOST);
    expect(manual.atmosphere.exposure).not.toHaveProperty('mode');
    expect(manual.atmosphere.exposure.auto).toBe(false);
  });

  it('migrar para o esquema atual leva o arquivo à versão corrente; o render não exige bump próprio', () => {
    const p = migrateProject(fixture('fixtures/project.render.full.json'));
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
  });
});

describe('Project.render.quality.edges — arestas arredondadas (W69)', () => {
  const withEdges = (edges: unknown): ReturnType<typeof createEmptyProject> => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, quality: { edges } };
    return p;
  };

  it('ausente continua ausente e não entra no fio (hash e imagem atuais)', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1 };
    const r = renderOf(p, HOST);
    expect(r.quality).not.toHaveProperty('edges');
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality).not.toHaveProperty('edges');
    expect(canonicalJson(settings)).not.toContain('"edges"');
  });

  it('ligado projeta enabled e radiusMm no fio e muda o hash', () => {
    const p = withEdges({ enabled: true, radiusMm: 12 });
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality.edges).toEqual({ enabled: true, radiusMm: 12 });
    expect(canonicalJson(settings)).toContain('"edges":{"enabled":true,"radiusMm":12}');
    expect(renderSettingsHash(settings)).not.toBe(renderSettingsHash(base));
  });

  it('desligado explícito fica no arquivo mas não entra no fio (imagem idêntica)', () => {
    const p = withEdges({ enabled: false, radiusMm: 12 });
    expect(renderOf(p, HOST).quality.edges).toEqual({ enabled: false, radiusMm: 12 });
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality).not.toHaveProperty('edges');
  });

  it('normaliza faixa 0…30 mm e cai no padrão (5 mm) com aviso nos inválidos', () => {
    for (const radiusMm of [0, 30]) {
      const p = withEdges({ enabled: true, radiusMm });
      expect(renderIssues(p, HOST).filter((i) => i.code === 'render-field-invalid')).toEqual([]);
      expect(renderOf(p, HOST).quality.edges).toEqual({ enabled: true, radiusMm });
    }
    const p = withEdges({ enabled: 'yes', radiusMm: 31 });
    const invalid = renderIssues(p, HOST)
      .filter((i) => i.code === 'render-field-invalid')
      .map((i) => i.message);
    expect(invalid.some((m) => m.includes('render.quality.edges.enabled'))).toBe(true);
    expect(invalid.some((m) => m.includes('render.quality.edges.radiusMm'))).toBe(true);
    expect(renderOf(p, HOST).quality.edges).toEqual(DEFAULT_RENDER_EDGES);
  });

  it('edges que não é objeto vira aviso e sai do bloco normalizado', () => {
    const p = withEdges('on');
    expect(renderIssues(p, HOST).some((i) => i.message.includes('render.quality.edges'))).toBe(true);
    expect(renderOf(p, HOST).quality).not.toHaveProperty('edges');
  });
});

describe('Project.render.quality.idleRefinement — refino em repouso (G-repouso)', () => {
  const withIdle = (idleRefinement: unknown): ReturnType<typeof createEmptyProject> => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, quality: { idleRefinement } };
    return p;
  };

  it('ausente ou padrão fica fora do fio e preserva o hash antigo', () => {
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(base.quality).not.toHaveProperty('idleRefinement');
    expect(canonicalJson(base)).not.toContain('"idleRefinement"');

    const explicitDefault = withIdle(DEFAULT_RENDER_IDLE_REFINEMENT);
    expect(renderOf(explicitDefault, HOST).quality.idleRefinement).toEqual(DEFAULT_RENDER_IDLE_REFINEMENT);
    const settingsDefault = renderSettingsOf(explicitDefault, {}, HOST);
    expect(settingsDefault.quality).not.toHaveProperty('idleRefinement');
    expect(renderSettingsHash(settingsDefault)).toBe(renderSettingsHash(base));
  });

  it('desligado ou limitado a preview/high entra no fio e muda o hash', () => {
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    const p = withIdle({ enabled: true, maxLevel: 'high' });
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality.idleRefinement).toEqual({ enabled: true, maxLevel: 'high' });
    expect(canonicalJson(settings)).toContain('"idleRefinement":{"enabled":true,"maxLevel":"high"}');
    expect(renderSettingsHash(settings)).not.toBe(renderSettingsHash(base));

    const off = renderSettingsOf(withIdle({ enabled: false, maxLevel: 'capture' }), {}, HOST);
    expect(off.quality.idleRefinement).toEqual({ enabled: false, maxLevel: 'capture' });
    expect(renderSettingsHash(off)).not.toBe(renderSettingsHash(base));

    const pt = renderSettingsOf(withIdle({ enabled: true, maxLevel: 'pathtrace' }), {}, HOST);
    expect(pt.quality.idleRefinement).toEqual({ enabled: true, maxLevel: 'pathtrace' });
    expect(canonicalJson(pt)).toContain('"idleRefinement":{"enabled":true,"maxLevel":"pathtrace"}');
    expect(renderSettingsHash(pt)).not.toBe(renderSettingsHash(base));
  });

  it('normaliza inválidos com aviso para o padrão', () => {
    const p = withIdle({ enabled: 'yes', maxLevel: 'ultra' });
    const msgs = renderIssues(p, HOST).map((i) => i.message);
    expect(msgs.some((m) => m.includes('render.quality.idleRefinement.enabled'))).toBe(true);
    expect(msgs.some((m) => m.includes('render.quality.idleRefinement.maxLevel'))).toBe(true);
    expect(renderOf(p, HOST).quality.idleRefinement).toEqual(DEFAULT_RENDER_IDLE_REFINEMENT);
  });
});

describe('Project.render.quality.movingRenderScale — escala em movimento (G-upscale)', () => {
  const withScale = (movingRenderScale: unknown): ReturnType<typeof createEmptyProject> => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, quality: { movingRenderScale } };
    return p;
  };

  it('ausente ou padrão (50 %) fica fora do fio e preserva o hash antigo', () => {
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(base.quality).not.toHaveProperty('movingRenderScale');
    expect(canonicalJson(base)).not.toContain('"movingRenderScale"');

    const explicitDefault = withScale(50);
    expect(renderOf(explicitDefault, HOST).quality.movingRenderScale).toBe(50);
    const settingsDefault = renderSettingsOf(explicitDefault, {}, HOST);
    expect(settingsDefault.quality).not.toHaveProperty('movingRenderScale');
    expect(renderSettingsHash(settingsDefault)).toBe(renderSettingsHash(base));
  });

  it('valor dentro de 50..100 diferente do padrão entra no fio e muda o hash', () => {
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    const settings = renderSettingsOf(withScale(80), {}, HOST);
    expect(settings.quality.movingRenderScale).toBe(80);
    expect(canonicalJson(settings)).toContain('"movingRenderScale":80');
    expect(renderSettingsHash(settings)).not.toBe(renderSettingsHash(base));
  });

  it('fora da faixa cai no padrão (50 %) com aviso', () => {
    const msgs = renderIssues(withScale(40), HOST).map((i) => i.message);
    expect(msgs.some((m) => m.includes('render.quality.movingRenderScale'))).toBe(true);
    expect(renderOf(withScale(40), HOST).quality.movingRenderScale).toBe(50);
  });
});

describe('Project.render.quality.sharpness — nitidez adaptativa (W76)', () => {
  const withSharpness = (sharpness: unknown): ReturnType<typeof createEmptyProject> => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, quality: { sharpness } };
    return p;
  };

  it('ausente continua ausente e não entra no fio (hash antigo preservado)', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1 };
    const r = renderOf(p, HOST);
    expect(r.quality).not.toHaveProperty('sharpness');
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality).not.toHaveProperty('sharpness');
    expect(canonicalJson(settings.quality)).not.toContain('"sharpness"');
    // O padrão efetivo (ligada/0,4) mora no backend; o fio antigo não muda.
    expect(DEFAULT_RENDER_SHARPNESS).toEqual({ enabled: true, strength: 0.4 });
  });

  it('desligado explícito fica no arquivo e entra no fio mudando o hash', () => {
    const p = withSharpness({ enabled: false, strength: 0.4 });
    expect(renderOf(p, HOST).quality.sharpness).toEqual({ enabled: false, strength: 0.4 });
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.quality.sharpness).toEqual({ enabled: false, strength: 0.4 });
    expect(canonicalJson(settings)).toContain('"sharpness":{"enabled":false,"strength":0.4}');
    expect(renderSettingsHash(settings)).not.toBe(renderSettingsHash(base));
  });

  it('força diferente de 0,4 entra no fio; o bloco no padrão é omitido', () => {
    const custom = renderSettingsOf(withSharpness({ enabled: true, strength: 0.6 }), {}, HOST);
    expect(custom.quality.sharpness).toEqual({ enabled: true, strength: 0.6 });
    const padrao = renderSettingsOf(withSharpness({ enabled: true, strength: 0.4 }), {}, HOST);
    expect(padrao.quality).not.toHaveProperty('sharpness');
  });

  it('normaliza faixa 0…1 e cai no padrão (ligado/0,4) com aviso nos inválidos', () => {
    for (const strength of [0, 1]) {
      const p = withSharpness({ enabled: true, strength });
      expect(renderIssues(p, HOST).filter((i) => i.code === 'render-field-invalid')).toEqual([]);
      expect(renderOf(p, HOST).quality.sharpness).toEqual({ enabled: true, strength });
    }
    const p = withSharpness({ enabled: 'yes', strength: 1.5 });
    const invalid = renderIssues(p, HOST)
      .filter((i) => i.code === 'render-field-invalid')
      .map((i) => i.message);
    expect(invalid.some((m) => m.includes('render.quality.sharpness.enabled'))).toBe(true);
    expect(invalid.some((m) => m.includes('render.quality.sharpness.strength'))).toBe(true);
    expect(renderOf(p, HOST).quality.sharpness).toEqual(DEFAULT_RENDER_SHARPNESS);
  });

  it('sharpness que não é objeto vira aviso e sai do bloco normalizado', () => {
    const p = withSharpness('on');
    expect(renderIssues(p, HOST).some((i) => i.message.includes('render.quality.sharpness'))).toBe(true);
    expect(renderOf(p, HOST).quality).not.toHaveProperty('sharpness');
  });
});

describe('Project.render.photo — aparência fotográfica (G-foto)', () => {
  const withPhoto = (photo: unknown): ReturnType<typeof createEmptyProject> => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, photo };
    return p;
  };

  it('ausente fica fora do fio e preserva o hash antigo', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1 };
    const r = renderOf(p, HOST);
    expect(r).not.toHaveProperty('photo');
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings).not.toHaveProperty('photo');
    expect(canonicalJson(settings)).not.toContain('"photo"');
    expect(renderSettingsHash(settings)).toBe(renderSettingsHash(base));
    expect(DEFAULT_RENDER_PHOTO).toEqual({
      localTonemap: 0,
      autoWhiteBalance: false,
      toneCurve: 'aces',
      colorLook: 'neutral',
      colorLookStrength: 1,
      filmGrain: 0,
      lensFlare: 0,
      chromaticAberration: 0,
    });
  });

  it('presente entra no fio e altera o hash canônico', () => {
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    const p = withPhoto(RECOMMENDED_RENDER_PHOTO);
    const settings = renderSettingsOf(p, {}, HOST);
    expect(settings.photo).toEqual(RECOMMENDED_RENDER_PHOTO);
    expect(renderSettingsHash(settings)).not.toBe(renderSettingsHash(base));
  });

  it('normaliza campos inválidos para o padrão com aviso sem clamp', () => {
    const p = withPhoto({
      localTonemap: 1.5,
      autoWhiteBalance: 'yes',
      toneCurve: 'filmic',
      colorLook: 'vintage',
      colorLookStrength: -0.2,
      filmGrain: 2,
      lensFlare: -1,
      chromaticAberration: 5,
    });
    const issues = renderIssues(p, HOST)
      .filter((i) => i.code === 'render-field-invalid')
      .map((i) => i.message);
    expect(issues.some((m) => m.includes('render.photo.localTonemap'))).toBe(true);
    expect(issues.some((m) => m.includes('render.photo.autoWhiteBalance'))).toBe(true);
    expect(issues.some((m) => m.includes('render.photo.toneCurve'))).toBe(true);
    expect(issues.some((m) => m.includes('render.photo.colorLook'))).toBe(true);
    expect(renderOf(p, HOST).photo).toEqual(DEFAULT_RENDER_PHOTO);
  });
});

describe('Project.render.quality.aiDenoise — denoise IA opcional (G-ia-denoise)', () => {
  const withAi = (aiDenoise: unknown): ReturnType<typeof createEmptyProject> => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, quality: { aiDenoise } };
    return p;
  };

  it('0.2.8: sempre ligado — ausente, true e false (projeto antigo) dão o mesmo fio e o mesmo hash, sem aviso', () => {
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(base.quality).not.toHaveProperty('aiDenoise');
    const onSettings = renderSettingsOf(withAi(true), {}, HOST);
    expect(onSettings.quality).not.toHaveProperty('aiDenoise');
    expect(renderSettingsHash(onSettings)).toBe(renderSettingsHash(base));

    const offProject = withAi(false);
    const offSettings = renderSettingsOf(offProject, {}, HOST);
    expect(offSettings.quality).not.toHaveProperty('aiDenoise');
    expect(renderSettingsHash(offSettings)).toBe(renderSettingsHash(base));
    expect(renderOf(offProject, HOST).quality).not.toHaveProperty('aiDenoise');
    expect(renderIssues(offProject, HOST).some((i) => i.message.includes('aiDenoise'))).toBe(false);
    // O fio da captura nunca leva a remoção de ruído desligada, e o `denoise` reservado segue false.
    expect(offSettings.quality.denoise).toBe(false);
  });

  it('valor não booleano gera aviso e remove o campo inválido', () => {
    const p = withAi('always');
    expect(renderIssues(p, HOST).some((i) => i.message.includes('render.quality.aiDenoise'))).toBe(true);
    expect(renderOf(p, HOST).quality).not.toHaveProperty('aiDenoise');
  });
});

describe('G-video — vistas até 24 slots com thumb/order e bloco video fora do fio', () => {
  const samplePose = (x: number) => ({
    projection: 'perspective' as const,
    position: { x, y: -6, z: 3 },
    target: { x: 0, y: 0, z: 1 },
    up: { x: 0, y: 0, z: 1 },
    fovY: 0.78,
    orthoHeight: 10,
    near: 0.1,
    far: 500,
  });

  it('aceita até 24 vistas com thumb/order opcionais e mantém projetos antigos sem thumb/order', () => {
    expect(RENDER_MAX_SAVED_VIEWS).toBe(24);
    const base = renderSettingsOf(createEmptyProject(), {}, HOST);

    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = {
      version: 1,
      views: [
        { slot: 1, name: 'Legada', camera: samplePose(2) },
        { slot: 24, name: 'Fundo', thumb: 'data:image/webp;base64,AAAA', order: 0, camera: samplePose(8) },
      ],
      video: {
        ...DEFAULT_RENDER_VIDEO,
        width: 1920,
        height: 1080,
        fps: 60,
        quality: 'final',
        samplesPerFrame: 24,
        clips: [{ slot: 1, durationS: 5, transition: 'smooth', animateHour: true }],
      },
    };

    const r = renderOf(p, HOST);
    expect(r.views).toHaveLength(2);
    expect(r.views?.[0]?.slot).toBe(24);
    expect(r.views?.[0]?.thumb).toBe('data:image/webp;base64,AAAA');
    expect(r.views?.[0]?.order).toBe(0);
    expect(r.views?.[1]?.slot).toBe(1);
    expect(r.views?.[1]?.thumb).toBeUndefined();
    expect(r.video?.fps).toBe(60);
    expect(r.video?.clips).toHaveLength(1);

    // O hash do fio não depende de views nem de video.
    const settings = renderSettingsOf(p, {}, HOST);
    expect(renderSettingsHash(settings)).toBe(renderSettingsHash(base));
    expect(canonicalJson(settings)).not.toContain('"video"');
  });

  it('normaliza fps/resolucao/amostras inválidos em render.video sem quebrar o projeto', () => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = {
      version: 1,
      video: {
        name: '  Passeio  ',
        width: 99999,
        height: 12,
        fps: 45,
        quality: 'ultra',
        samplesPerFrame: 999,
        clips: [{ slot: 1, durationS: -2, transition: 'fade', animateHour: 'yes' }],
      },
    };
    const v = renderOf(p, HOST).video;
    expect(v).toBeDefined();
    expect(v?.name).toBe('Passeio');
    expect(v?.width).toBeLessThanOrEqual(3840);
    expect(v?.height).toBeGreaterThanOrEqual(480);
    expect([24, 30, 60]).toContain(v?.fps);
    expect(v?.quality).toBe(DEFAULT_RENDER_VIDEO.quality);
    expect(v?.samplesPerFrame).toBeLessThanOrEqual(64);
    expect(v?.clips[0]?.transition).toBe('smooth');
    expect(v?.clips[0]?.durationS).toBeGreaterThanOrEqual(0.5);
  });
});

describe('Project.render.output — níveis da imagem final (0.2.8)', () => {
  const comOutput = (output: Record<string, unknown>) => {
    const p = createEmptyProject();
    (p as unknown as Record<string, unknown>).render = { version: 1, output };
    return p;
  };
  const lido = (output: Record<string, unknown>) => renderOf(comOutput(output), HOST).output;

  it('mapeia nível → amostras e amostras → nível', () => {
    expect(RENDER_OUTPUT_LEVELS.map((l) => [l.id, l.samples])).toEqual([
      ['draft', 8],
      ['good', 16],
      ['high', 32],
      ['max', 128],
    ]); // // premissa atualizada: liberado pelo dono 11/12
    expect(renderLevelSamples('draft')).toBe(8);
    expect(renderLevelSamples('good')).toBe(16);
    expect(renderLevelSamples('high')).toBe(32);
    expect(renderLevelSamples('max')).toBe(128);
    expect(renderLevelSamples('custom')).toBeNull();
    expect(renderLevelOfSamples(16)).toBe('good');
    expect(renderLevelOfSamples(300)).toBe('custom');
    expect(RENDER_MAX_OUTPUT_SAMPLES).toBe(1024);
  });

  it('padrão é Alto (32)', () => {
    // // premissa atualizada: liberado pelo dono 11/12
    expect(DEFAULT_RENDER_OUTPUT.samples).toBe(32);
    expect(DEFAULT_RENDER_OUTPUT.level).toBe('high');
  });

  it('estimativa em Full HD e escalada pela resolução', () => {
    // // premissa atualizada: liberado pelo dono 11/12 (tempos medidos em Full HD)
    expect(renderLevelSeconds('draft', 1920, 1080)).toBe(17);
    expect(renderLevelSeconds('good', 1920, 1080)).toBe(20);
    expect(renderLevelSeconds('high', 1920, 1080)).toBe(25);
    expect(renderLevelSeconds('max', 1920, 1080)).toBe(58);
    expect(renderLevelSeconds('good', 3840, 2160)).toBe(80);
    expect(renderLevelSeconds('draft', 320, 320)).toBe(1);
  });

  it('projeto antigo com 64 e sem nível salvo vira o novo padrão (Alto, 32)', () => {
    // // premissa atualizada: liberado pelo dono 11/12
    const o = lido({ samples: 64 });
    expect(o.samples).toBe(32);
    expect(o.level).toBe('high');
  });

  it('64 com nível Bom salvo migra para o 16 novo; 16 já é Bom; sem a marca vira Alto', () => {
    // // premissa atualizada: liberado pelo dono 11/12
    expect(lido({ samples: 64, level: 'good' })).toMatchObject({ samples: 16, level: 'good' });
    expect(lido({ samples: 16, level: 'good' })).toMatchObject({ samples: 16, level: 'good' });
    expect(lido({ samples: 64, level: 'custom' })).toMatchObject({ samples: 64, level: 'custom' });
    expect(lido({ samples: 64, level: 'lixo' })).toMatchObject({ samples: 32, level: 'high' });
  });

  it('valores acima de 1024 são limitados a 1024, sem aviso', () => {
    const p = comOutput({ samples: 4096 });
    expect(renderOf(p, HOST).output.samples).toBe(1024);
    expect(renderOf(p, HOST).output.level).toBe('custom');
    expect(renderIssues(p, HOST).some((i) => i.message.includes('output.samples'))).toBe(false);
    expect(lido({ samples: 65_536 }).samples).toBe(1024);
  });

  it('valores antigos que casam com um nível ganham o nível; o resto é Personalizado', () => {
    // // premissa atualizada: liberado pelo dono 11/12
    expect(lido({ samples: 8 }).level).toBe('draft');
    expect(lido({ samples: 16 }).level).toBe('good');
    expect(lido({ samples: 32 }).level).toBe('high');
    expect(lido({ samples: 128 }).level).toBe('max');
    expect(lido({ samples: 64, level: 'good' }).level).toBe('good');
    expect(lido({ samples: 200 }).level).toBe('custom');
    // Valores que eram níveis na primeira versão (512) e o 16 antigo ficam Personalizados.
    expect(lido({ samples: 512 }).level).toBe('custom');
  });

  it('nível divergente das amostras não manda: valem as amostras', () => {
    // // premissa atualizada: liberado pelo dono 11/12
    const o = lido({ samples: 16, level: 'max' });
    expect(o.samples).toBe(16);
    expect(o.level).toBe('good');
  });

  it('ausente = padrão; lixo = padrão com aviso; a leitura é idempotente e não grava', () => {
    // // premissa atualizada: liberado pelo dono 11/12
    expect(lido({}).samples).toBe(32);
    const p = comOutput({ samples: 'muitas' });
    expect(renderOf(p, HOST).output.samples).toBe(32);
    expect(renderIssues(p, HOST).some((i) => i.message.includes('render.output.samples'))).toBe(true);
    const q = comOutput({ samples: 64, level: 'custom' });
    const antes = JSON.stringify(q.render);
    const a = renderOf(q, HOST).output;
    expect(renderOf(q, HOST).output).toEqual(a);
    expect(JSON.stringify(q.render)).toBe(antes);
  });
});
