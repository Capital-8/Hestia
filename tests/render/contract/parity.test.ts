/**
 * F1.5 — paridade TS×Rust do protocolo 1.2 (`T-V1-006/007/009/010/050/051/057`).
 *
 * O mesmo fixture é decodificado/re-serializado no TS (`renderProtocol.ts`, arquivo novo) e comparado
 * com `fixtures/rust.oracle.json`, produzido pelo Rust (`render-protocol`/`render-core`): re-encode
 * tipado, settings canônico/hash e código de erro. O hash é **recalculado** aqui (`@hestia/model`),
 * não comparado como string solta: mudar um byte do fixture muda o hash e reprova.
 */

import { describe, expect, it } from 'vitest';
import {
  RENDER_BLAKE3_RE,
  RENDER_V1_FEATURES,
  checkRenderCapability,
  decodeRenderFrame,
  encodeRenderFrame,
  findRenderImagePayload,
  jobErrorEffective,
  jobErrorRetryable,
  validateHelloRender,
  validateRenderSettings,
  validateStillAgainstHello,
  validateWelcomeRender,
  type HelloRender,
  type RenderSettings as ProtocolRenderSettings,
} from '@hestia/plugin-api';
import {
  canonicalJson,
  migrateProject,
  renderSettingsHash,
  renderSettingsOf,
  type RenderSettings as ModelRenderSettings,
} from '@hestia/model';
import { FIXTURES, ORACLE, defaultSettings, docsFixtureText, fixtureJson, fixtureText, leafPaths, settingsSetFrame, sharedFixtureText, sortDeep, stillDoneFrame, stillRequestFrame } from './helpers.ts';

const decodeOk = (frame: string) => {
  const result = decodeRenderFrame(frame);
  if (!result.ok) throw new Error(`esperava decodificar, veio ${result.code}: ${result.message}`);
  return result.message;
};

const reencoded = (frame: string): Record<string, unknown> => JSON.parse(encodeRenderFrame(decodeOk(frame))) as Record<string, unknown>;

function caseFrame(name: keyof typeof ORACLE.errorCases): string {
  switch (name) {
    case 'settingsValid':
      return settingsSetFrame();
    case 'settingsTimeOfDay25':
      return settingsSetFrame({ ...defaultSettings(), atmosphere: { ...(defaultSettings().atmosphere as object), timeOfDay: 25 } });
    case 'settingsNaN':
      return settingsSetFrame().replace('"latitude":-23.55', '"latitude":NaN');
    case 'settingsInvalidQuality':
      return settingsSetFrame(fixtureJson<Record<string, unknown>>('../invalid/render-settings.invalid-quality.json'));
    case 'settingsDenoise': {
      const settings = defaultSettings();
      (settings.quality as Record<string, unknown>).denoise = true;
      return settingsSetFrame(settings);
    }
    case 'settingsMaxFps45': {
      const settings = defaultSettings();
      (settings.quality as Record<string, unknown>).maxFps = 45;
      return settingsSetFrame(settings);
    }
    case 'settingsMissing':
      return JSON.stringify({ t: 'render.settings.set', seq: 1, settingsRev: 1 });
    case 'stillLayers':
      return stillRequestFrame((v) => ((v.output as Record<string, unknown>).layers = ['alpha']));
    case 'stillObjectIdMap':
      return stillRequestFrame((v) => ((v.output as Record<string, unknown>).objectIdMap = true));
    case 'stillJpeg':
      return stillRequestFrame((v) => ((v.output as Record<string, unknown>).formats = ['jpeg']));
    case 'stillWithOutputs':
      return stillRequestFrame((v) => (v.outputs = []));
    case 'doneWithOutput':
      return stillDoneFrame((v) => (v.output = {}));
    case 'stillPixels':
      return stillRequestFrame((v) => (v.watermark = { png: 'data:image/png;base64,AAAA' }));
    case 'stillDataUri':
      return stillRequestFrame((v) => (v.note = 'data:image/png;base64,AAAA'));
    case 'unknownType':
      return '{"t":"render.nope","seq":1}';
    case 'invalidJson':
      return '{';
    default:
      throw new Error(`caso sem construção: ${name}`);
  }
}

describe('T-V1-007 — settings canônico e settingsHash iguais ao Rust', () => {
  it('decodifica settings.default.json e reproduz o objeto do oráculo sem perder campo', () => {
    const message = decodeOk(settingsSetFrame());
    const encoded = JSON.parse(encodeRenderFrame(message)) as Record<string, unknown>;
    expect(sortDeep(encoded)).toEqual(sortDeep(ORACLE.fixtures['settings.set.json']!.reencoded));
    expect(leafPaths(encoded)).toHaveLength(leafPaths(ORACLE.fixtures['settings.set.json']!.reencoded).length);
  });

  it('canônico e hash são calculados e batem com o Rust (blake3:59aec544…18f7)', () => {
    const message = decodeOk(settingsSetFrame());
    const settings = (message as { settings: ProtocolRenderSettings }).settings;
    const canonical = canonicalJson(settings);
    expect(canonical).toBe(ORACLE.settingsCanonical);
    expect(canonical).toContain('"timeOfDay":14');
    expect(canonical).toContain('"version":1}');
    const hash = renderSettingsHash(settings as unknown as ModelRenderSettings);
    expect(hash).toMatch(RENDER_BLAKE3_RE);
    expect(hash).toBe(ORACLE.settingsHash);
    expect(hash).toBe('blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7');
  });

  it('1 e 1.0 (e a ordem das chaves) produzem o MESMO hash; mudar um valor muda o hash', () => {
    const base = decodeOk(settingsSetFrame()) as { settings: ProtocolRenderSettings };
    const integer = decodeOk(settingsSetFrame().replace('"timeOfDay":14.0', '"timeOfDay":14'));
    const versionFloat = decodeOk(settingsSetFrame().replace('"version":1', '"version":1.0'));
    const hashOf = (m: unknown): string => renderSettingsHash((m as { settings: ProtocolRenderSettings }).settings as unknown as ModelRenderSettings);
    expect(hashOf(integer)).toBe(ORACLE.settingsHashInteger);
    expect(hashOf(versionFloat)).toBe(ORACLE.settingsHashVersionFloat);
    expect(hashOf(integer)).toBe(hashOf(base));
    // Prova de dente: um valor diferente tem de mudar o hash (não é comparação de string).
    const mutated = structuredClone(base.settings);
    mutated.atmosphere.timeOfDay = 14.5;
    expect(renderSettingsHash(mutated as unknown as ModelRenderSettings)).not.toBe(hashOf(base));
    const reordered = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(base.settings)) as Record<string, unknown>).reverse()) as unknown as ProtocolRenderSettings;
    expect(canonicalJson(reordered)).toBe(canonicalJson(base.settings));
  });

  it('a forma do protocolo é estruturalmente a mesma de @hestia/model (sem terceira forma)', () => {
    const settings = (decodeOk(settingsSetFrame()) as { settings: ProtocolRenderSettings }).settings;
    const asModel: ModelRenderSettings = settings;
    const back: ProtocolRenderSettings = asModel;
    expect(back).toEqual(settings);
  });
});

describe('T-V1-006 — request/done decodificam e re-serializam nos dois lados', () => {
  const fixtures = ['still.request.json', 'still.done.json', 'hello.render.features.json', 'hello.render.minimal.json', 'hello.render.web.json'] as const;

  for (const fixture of fixtures) {
    it(`${fixture}: re-encode TS idêntico ao Rust, sem $schema/$comment`, () => {
      const encoded = reencoded(fixtureText(fixture));
      expect(sortDeep(encoded)).toEqual(sortDeep(ORACLE.fixtures[fixture]!.reencoded));
      expect(encoded).not.toHaveProperty('$schema');
      expect(encoded).not.toHaveProperty('$comment');
      expect(encoded.t).toBe(ORACLE.fixtures[fixture]!.decoded);
      expect(leafPaths(encoded).sort()).toEqual(leafPaths(ORACLE.fixtures[fixture]!.reencoded).sort());
    });
  }

  it('output singular no pedido, outputs[] no done, sem pixels', () => {
    const request = reencoded(fixtureText('still.request.json'));
    expect(request.output).toBeTypeOf('object');
    expect(request).not.toHaveProperty('outputs');
    const done = reencoded(fixtureText('still.done.json'));
    expect(Array.isArray(done.outputs)).toBe(true);
    expect(done).not.toHaveProperty('output');
    expect(findRenderImagePayload(done)).toBeNull();
  });

  it('o settings do fixture preserva campos de todos os blocos (nada ignorado por engano)', () => {
    const settings = (decodeOk(fixtureText('still.request.json')) as { settings: ProtocolRenderSettings }).settings;
    expect(settings.atmosphere.sky.skybox.file).toBeNull();
    expect(settings.atmosphere.grade.lensFlare).toBe(0.1);
    expect(settings.quality.temporalAA).toBe(true);
    expect(settings.quality.denoise).toBe(false);
    expect(settings.shadows.cloudShadow).toBe(true);
    expect(settings.ground.color).toBe('#9d9c96');
    expect(validateRenderSettings(settings)).toEqual([]);
  });

  it('as cópias de docs/render/fixtures não divergem da fonte', () => {
    for (const name of ['settings.default.json', 'still.request.json', 'still.done.json', 'case.example.json']) {
      expect(fixtureText(name), name).toBe(docsFixtureText(name));
    }
    expect(fixtureText('still-request.json')).toBe(sharedFixtureText('still-request.json'));
    expect(fixtureText('camera.json')).toBe(sharedFixtureText('camera.json'));
    expect(fixtureText('scene-snapshot.small.json')).toBe(sharedFixtureText('scene-snapshot.small.json'));
  });
});

describe('T-V1-009 — mesmo inválido, mesmo código (sem clamp)', () => {
  const cases = Object.keys(ORACLE.errorCases) as Array<keyof typeof ORACLE.errorCases>;

  for (const name of cases) {
    it(`${name} → ${ORACLE.errorCases[name]!.ok ? 'ok' : ORACLE.errorCases[name]!.code}`, () => {
      const result = decodeRenderFrame(caseFrame(name));
      const expected = ORACLE.errorCases[name]!;
      expect(result.ok).toBe(expected.ok);
      if (!expected.ok) {
        expect(result.ok ? null : result.code).toBe(expected.code);
        expect(result.ok ? null : result.fatal).toBe(expected.fatal);
      }
    });
  }

  it('fora de faixa continua fora de faixa (o validador não aproxima)', () => {
    const settings = defaultSettings();
    (settings.atmosphere as Record<string, unknown>).latitude = 91;
    expect(validateRenderSettings(settings)[0]?.code).toBe('invalid_settings');
    expect((settings.atmosphere as Record<string, unknown>).latitude).toBe(91);
  });

  it('job error: retryable/effective seguem a tabela', () => {
    expect(jobErrorRetryable('invalid_settings')).toBe(false);
    expect(jobErrorRetryable('busy')).toBe(true);
    expect(jobErrorEffective('future_code')).toBe('internal');
    expect(jobErrorEffective('busy')).toBe('busy');
  });
});

describe('T-V1-010 — nada de pixels no protocolo', () => {
  const keys = ['png', 'jpeg', 'jpg', 'webp', 'image', 'frame', 'pixels', 'bitmap', 'screenshot'];

  for (const key of keys) {
    it(`chave "${key}" → image_payload_forbidden`, () => {
      const result = decodeRenderFrame(stillRequestFrame((v) => (v[key] = { data: 'x' })));
      expect(result.ok).toBe(false);
      expect(result.ok ? null : result.code).toBe('image_payload_forbidden');
    });
  }

  it('data:image/* em qualquer folha → image_payload_forbidden', () => {
    const result = decodeRenderFrame(stillRequestFrame((v) => (v.note = 'data:image/png;base64,AAAA')));
    expect(result.ok ? null : result.code).toBe('image_payload_forbidden');
  });
});

describe('T-V1-050 — hello/welcome 1.2, blocos opcionais e capacidades', () => {
  it('features anuncia os blocos texture+shm; minimal não tem bloco algum', () => {
    const features = decodeOk(fixtureText('hello.render.features.json')) as { render: HelloRender };
    expect(features.render.preview).toBe('shm');
    expect(features.render.texture).toBeDefined();
    expect(features.render.shm?.preview.slots).toBe(3);
    expect(features.render.web).toBeUndefined();
    expect(features.render.features).toEqual(ORACLE.helloFeatures.features);
    for (const flag of RENDER_V1_FEATURES) expect(features.render.features).toContain(flag);

    const minimal = decodeOk(fixtureText('hello.render.minimal.json')) as { render: HelloRender };
    expect(minimal.render.preview).toBe('none');
    expect(minimal.render.texture).toBeUndefined();
    expect(minimal.render.web).toBeUndefined();
    expect(minimal.render.shm).toBeUndefined();
    expect(minimal.render.features).toEqual(ORACLE.helloMinimal.features);
  });

  it('web tem o bloco próprio e downscale announced (shm e web não coexistem)', () => {
    const web = decodeOk(fixtureText('hello.render.web.json')) as { render: HelloRender };
    expect(web.render.web?.budget).toBe('web-v1');
    expect(web.render.texture?.downscale).toBe('announced');
    expect(web.render.shm).toBeUndefined();
    expect(validateHelloRender(web.render)).toEqual([]);
  });

  it('welcome.render confirma shm só quando o hello ofereceu', () => {
    const features = decodeOk(fixtureText('hello.render.features.json')) as { render: HelloRender };
    const minimal = decodeOk(fixtureText('hello.render.minimal.json')) as { render: HelloRender };
    const welcome = { contract: 'render-scene/1.2', sceneRevision: 42, settingsRev: 7, outputRoots: ['/home/u/proj'], preview: 'shm' };
    const message = decodeOk(JSON.stringify({ t: 'welcome', seq: 2, protocol: '1.2', api: '1.0', sessionId: 's_1', granted: [], denied: [], heartbeatMs: 5000, cameraMode: 'follow-hestia', resumed: false, render: welcome }));
    expect(message.t).toBe('welcome');
    expect(validateWelcomeRender(welcome, features.render)).toEqual([]);
    expect(validateWelcomeRender(welcome, minimal.render)[0]?.code).toBe('bad_request');
  });

  it('capacidades novas exigem concessão', () => {
    expect(checkRenderCapability('render.still.request', ['scene.read', 'render.still'])).toEqual([]);
    expect(checkRenderCapability('render.still.request', ['scene.read'])[0]?.code).toBe('permission_denied');
    expect(checkRenderCapability('render.video.request', ['render.still'])[0]?.code).toBe('permission_denied');
  });
});

describe('T-V1-051 — metade TS: feature não anunciada é erro, não fallback', () => {
  it('layers/objectIdMap/denoise exigem a flag anunciada', () => {
    const request = fixtureJson<Record<string, unknown>>(FIXTURES.stillRequest);
    const features = decodeOk(fixtureText('hello.render.features.json')) as { render: HelloRender };
    const minimal = decodeOk(fixtureText('hello.render.minimal.json')) as { render: HelloRender };

    expect(validateStillAgainstHello(request, features.render)).toEqual([]);
    (request.output as Record<string, unknown>).layers = ['alpha'];
    expect(validateStillAgainstHello(request, minimal.render)[0]?.code).toBe('unsupported_feature');
    (request.output as Record<string, unknown>).layers = [];
    (request.output as Record<string, unknown>).objectIdMap = true;
    expect(validateStillAgainstHello(request, minimal.render)[0]?.code).toBe('unsupported_feature');
    (request.output as Record<string, unknown>).objectIdMap = false;
    (request.settings as Record<string, unknown>).quality = { ...((request.settings as Record<string, unknown>).quality as object), denoise: true };
    expect(validateStillAgainstHello(request, minimal.render)[0]?.code).toBe('unsupported_feature');
  });

  it('resolução acima do hello web → unsupported (nunca clamp)', () => {
    const request = fixtureJson<Record<string, unknown>>(FIXTURES.stillRequest);
    const web = decodeOk(fixtureText('hello.render.web.json')) as { render: HelloRender };
    (request.output as Record<string, unknown>).width = 8192;
    (request.output as Record<string, unknown>).height = 4096;
    expect(validateStillAgainstHello(request, web.render)[0]?.code).toBe('unsupported');
  });
});

describe('F1.2 (pós-revisão) — B1/A1/M3/M4 em paridade', () => {
  it('B1: array misto/aninhado não esconde chave nem data:image/*', () => {
    const values: unknown[] = [
      [0, { png: 'AAAA' }],
      [0, { screenshot: 'data:image/png;base64,AAAA' }],
      [0, [{ bitmap: 'AA' }]],
      [[0, { image: 'x' }]],
      [0, 'data:image/png;base64,AAAA'],
    ];
    for (const x of values) {
      expect(findRenderImagePayload({ x })).not.toBeNull();
      const result = decodeRenderFrame(JSON.stringify({ t: 'ping', n: 1, x }));
      expect(result.ok ? null : result.code).toBe('image_payload_forbidden');
    }
    expect(findRenderImagePayload({ x: [0, 1, 2, 3] })).toBeNull();
    expect(decodeRenderFrame(JSON.stringify({ t: 'ping', n: 1, x: [0, 1, 2, 3] })).ok).toBe(true);
  });

  it('A1: progresso de vídeo com frame/totalFrames decodifica; frame fora do progresso continua proibido', () => {
    const progress = JSON.stringify({ t: 'render.job.progress', jobId: 'job_v', phase: 'encoding', unit: 'frames', frame: 1, totalFrames: 150, fraction: 0.01 });
    const result = decodeRenderFrame(progress);
    expect(result.ok).toBe(true);
    const ping = decodeRenderFrame(JSON.stringify({ t: 'ping', n: 1, frame: 1 }));
    expect(ping.ok ? null : ping.code).toBe('image_payload_forbidden');
    const textual = decodeRenderFrame(JSON.stringify({ t: 'render.job.progress', jobId: 'job_v', phase: 'encoding', frame: 'data:image/png;base64,AAAA' }));
    expect(textual.ok ? null : textual.code).toBe('image_payload_forbidden');
  });

  it('M3: skybox.file relativo .hdr/.exr; absoluto, .. e esquema recusados', () => {
    const withFile = (file: string): string =>
      stillRequestFrame((v) => {
        const atmosphere = (v.settings as Record<string, unknown>).atmosphere as Record<string, unknown>;
        const sky = atmosphere.sky as Record<string, unknown>;
        sky.skybox = { ...(sky.skybox as Record<string, unknown>), file };
      });
    for (const file of ['/etc/x.hdr', '../x.hdr', 'file:///etc/x.hdr', 'C:\\x.exr', 'hdri/../../x.hdr', '']) {
      const result = decodeRenderFrame(withFile(file));
      expect(result.ok ? null : result.code).toBe('invalid_settings');
    }
    for (const file of ['hdri/praca.hdr', 'hdri/noite.EXR']) {
      const result = decodeRenderFrame(withFile(file));
      expect(result.ok, JSON.stringify(result)).toBe(true);
    }
  });

  it('M4: basename/dir usam bad_output; resolução web acima do teto é unsupported', () => {
    const badName = decodeRenderFrame(stillRequestFrame((v) => ((v.output as Record<string, unknown>).basename = '../escape')));
    expect(badName.ok ? null : badName.code).toBe('bad_output');
    const noDir = decodeRenderFrame(stillRequestFrame((v) => delete (v.output as Record<string, unknown>).dir));
    expect(noDir.ok ? null : noDir.code).toBe('bad_output');
    const web = stillRequestFrame((v) => {
      delete (v.output as Record<string, unknown>).dir;
      (v.output as Record<string, unknown>).width = 8192;
      (v.output as Record<string, unknown>).height = 4096;
    });
    const above = decodeRenderFrame(web, 'web');
    expect(above.ok ? null : above.code).toBe('unsupported');
    const webOk = stillRequestFrame((v) => delete (v.output as Record<string, unknown>).dir);
    expect(decodeRenderFrame(webOk, 'web').ok).toBe(true);
  });
});

describe('T-V1-057 — canônico/hash do Project.render projetado', () => {
  it('projeta o fixture, decodifica como settings.set e mantém o hash estável', () => {
    const project = migrateProject(fixtureJson('project.render.full.json'));
    const projected = renderSettingsOf(project);
    const message = decodeOk(settingsSetFrame(projected as unknown as Record<string, unknown>));
    const settings = (message as { settings: ProtocolRenderSettings }).settings;
    const hash = renderSettingsHash(settings as unknown as ModelRenderSettings);
    expect(hash).toMatch(RENDER_BLAKE3_RE);
    expect(renderSettingsHash(projected)).toBe(hash);
    expect(JSON.parse(encodeRenderFrame(message))).toMatchObject({ settings: projected });
    expect(JSON.stringify(settings)).not.toContain('futureBlock');
    expect(JSON.stringify(settings)).not.toContain('futureAtmosphereField');
  });
});
