/**
 * F1.5 — paridade TS×Rust do protocolo 1.2 (`T-V1-006/007/009/010/050/051/057`).
 *
 * O mesmo quadro de `oracleCases.ts` é decodificado/re-serializado no TS e comparado com
 * `fixtures/rust.oracle.json`, regenerável por `npx vite-node scripts/gen-render-oracle.mts`
 * (Rust real: `render-protocol::decode_str` + `render-core::settings_hash`). O hash é
 * **recalculado** aqui (`@hestia/model`), não comparado como string solta.
 */

import { describe, expect, it } from 'vitest';
import {
  RENDER_BLAKE3_RE,
  RENDER_REQUIRED_CAPABILITY,
  RENDER_V1_FEATURES,
  blake3OfText,
  checkRenderCapability,
  decodeRenderFrame,
  encodeRenderFrame,
  findRenderImagePayload,
  jobErrorEffective,
  jobErrorRetryable,
  scanTopLevelType,
  utf8ByteLength,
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
import {
  FIXTURES,
  ORACLE,
  defaultSettings,
  docsFixtureText,
  fixtureJson,
  fixtureText,
  invalidFixtureText,
  leafPaths,
  settingsSetFrame,
  sharedFixtureText,
  sortDeep,
  stillDoneFrame,
  stillRequestFrame,
} from './helpers.ts';
import { errorCaseFrames, featureCaseFrames } from './oracleCases.ts';

const decodeOk = (frame: string) => {
  const result = decodeRenderFrame(frame);
  if (!result.ok) throw new Error(`esperava decodificar, veio ${result.code}: ${result.message}`);
  return result.message;
};

const reencoded = (frame: string): Record<string, unknown> => JSON.parse(encodeRenderFrame(decodeOk(frame))) as Record<string, unknown>;
const codeOf = (frame: string): string | null => {
  const result = decodeRenderFrame(frame);
  return result.ok ? null : result.code;
};
const ZERO_HASH = `blake3:${'0'.repeat(64)}`;
/** Hash canônico do `settings` de `still.request.json`/`still.done.json` (R4). */
const STILL_CANONICAL_HASH = 'blake3:bfe7043b82f480df5aa7d29538feb60d6a5dcfef4c3f68c5de8a9010e70214e5';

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
  const fixtures = [
    'still.request.json', 'still.done.json', 'still.request.unknown.json',
    'hello.render.features.json', 'hello.render.minimal.json', 'hello.render.web.json',
  ] as const;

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

  it('as fixtures de docs/render/fixtures são byte a byte iguais às cópias de teste (R4)', () => {
    for (const name of ['settings.default.json', 'case.example.json', 'still.request.json', 'still.done.json']) {
      expect(fixtureText(name), name).toBe(docsFixtureText(name));
    }
    for (const name of ['still.request.json', 'still.done.json']) {
      // O hash normativo não é mais o zero: é o canônico do settings do pedido.
      expect((JSON.parse(fixtureText(name)) as Record<string, unknown>).settingsHash, name).toBe(STILL_CANONICAL_HASH);
    }
    expect(fixtureText('still-request.json')).toBe(sharedFixtureText('still-request.json'));
    expect(fixtureText('camera.json')).toBe(sharedFixtureText('camera.json'));
    expect(fixtureText('scene-snapshot.small.json')).toBe(sharedFixtureText('scene-snapshot.small.json'));
  });

  it('M1: re-encode é tipado e descarta campo desconhecido como o serde', () => {
    const encoded = reencoded(fixtureText('still.request.unknown.json'));
    expect(encoded).not.toHaveProperty('futureField');
    expect(encoded.output).not.toHaveProperty('futureOutput');
    expect(encoded.settings).not.toHaveProperty('futureBlock');
    expect(encoded.camera).not.toHaveProperty('futureCamera');
    expect(sortDeep(encoded)).toEqual(sortDeep(ORACLE.fixtures['still.request.unknown.json']!.reencoded));
  });
});

describe('T-V1-009 — mesmo inválido, mesmo código (sem clamp)', () => {
  const frames = errorCaseFrames();
  const cases = Object.keys(ORACLE.errorCases);

  for (const name of cases) {
    it(`${name} → ${ORACLE.errorCases[name]!.ok ? 'ok' : ORACLE.errorCases[name]!.code}`, () => {
      const frame = frames[name];
      expect(frame, `caso ${name} sem construção no TS`).toBeTypeOf('string');
      const result = decodeRenderFrame(frame!);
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

  it('A5: featureCases do oráculo são exercitados, não mortos', () => {
    const cases = featureCaseFrames();
    for (const [name, expected] of Object.entries(ORACLE.featureCases)) {
      const frame = cases[name]!;
      expect(frame, `caso ${name} sem construção no TS`).toBeDefined();
      const hello = (JSON.parse(frame.hello) as { render: HelloRender }).render;
      const issues = validateStillAgainstHello(JSON.parse(frame.request), hello);
      expect(issues.length === 0, name).toBe(expected.ok);
      if (!expected.ok) expect(issues[0]?.code, name).toBe(expected.code);
    }
  });
});

describe('B1 — limite em bytes UTF-8 e tipo de cena estrutural', () => {
  it('quadro de 1,4 MB com "á" é bad_frame (medido em bytes, não UTF-16)', () => {
    const frame = errorCaseFrames().controlFrameUtf8OverLimit;
    expect(frame!.length).toBeLessThan(1024 * 1024);
    expect(utf8ByteLength(frame!)).toBeGreaterThan(1024 * 1024);
    const result = decodeRenderFrame(frame!);
    expect(result.ok ? null : result.code).toBe('bad_frame');
    expect(result.ok ? null : result.fatal).toBe(true);
    expect(ORACLE.errorCases.controlFrameUtf8OverLimit!.code).toBe('bad_frame');
  });

  it('emoji também conta 4 bytes (1,2 MB de string vira control frame)', () => {
    const frame = JSON.stringify({ t: 'render.cancel', seq: 1, jobId: 'job_1', note: '😀'.repeat(300_000) });
    expect(frame.length).toBeLessThan(1024 * 1024);
    expect(utf8ByteLength(frame)).toBeGreaterThan(1024 * 1024);
    expect(codeOf(frame)).toBe('bad_frame');
  });

  it('"scene.snapshot" dentro de string num ping não vira orçamento de 64 MiB', () => {
    const frame = errorCaseFrames().controlFrameSceneText;
    expect(scanTopLevelType(frame!)).toBe('ping');
    const result = decodeRenderFrame(frame!);
    expect(result.ok ? null : result.code).toBe('bad_frame');
    expect(result.ok ? null : result.fatal).toBe(true);
  });

  it('scene.snapshot real acima de 1 MiB passa (detecção estrutural do t)', () => {
    const frame = errorCaseFrames().sceneLargeFrame;
    expect(utf8ByteLength(frame!)).toBeGreaterThan(1024 * 1024);
    expect(scanTopLevelType(frame!)).toBe('scene.snapshot');
    expect(decodeRenderFrame(frame!).ok).toBe(true);
    expect(ORACLE.errorCases.sceneLargeFrame!.ok).toBe(true);
  });

  it('scan do topo ignora t aninhado e aceita chave escapada', () => {
    expect(scanTopLevelType('{"note":{"t":"scene.snapshot"},"t":"ping"}')).toBe('ping');
    expect(scanTopLevelType('{"\\u0074":"scene.delta"}')).toBe('scene.delta');
    expect(scanTopLevelType('{"t":42}')).toBeNull();
    // O `t` é lido antes do fechamento; JSON truncado continua recusado no parse.
    expect(scanTopLevelType('{"t":"scene.snapshot"')).toBe('scene.snapshot');
    expect(codeOf('{"t":"scene.snapshot"')).toBe('bad_frame');
  });
});

describe('B2 — forma obrigatória por mensagem', () => {
  it('cancel/progress/accepted/error/hello/welcome sem campos obrigatórios → bad_request', () => {
    const frames = errorCaseFrames();
    for (const name of ['cancelNoJobId', 'progressNoJobIdPhase', 'acceptedNoJobId', 'jobErrorNoCode', 'jobErrorNoRetryable', 'helloEmpty', 'welcomeEmpty', 'pingNoN', 'ackNoAck']) {
      const result = decodeRenderFrame(frames[name]!);
      expect(result.ok ? null : result.code, name).toBe('bad_request');
    }
  });

  it('tipos errados de revisão/seed/deterministic → bad_request', () => {
    const frames = errorCaseFrames();
    for (const name of ['stillSceneRevisionString', 'stillSeedString', 'stillDeterministicString', 'stillCameraRevString', 'stillSettingsRevString']) {
      const result = decodeRenderFrame(frames[name]!);
      expect(result.ok ? null : result.code, name).toBe('bad_request');
    }
  });

  it('panorama é unknown_type (F5), como o MessageKind do Rust; vídeo (G-video) é tipo conhecido e mal formado é bad_request', () => {
    const frames = errorCaseFrames();
    const panorama = decodeRenderFrame(frames['panoramaRequest']!);
    expect(panorama.ok ? null : panorama.code, 'panoramaRequest').toBe('unknown_type');
    const video = decodeRenderFrame(frames['videoRequest']!);
    expect(video.ok ? null : video.code, 'videoRequest').toBe('bad_request');
  });
});

describe('B3 — settingsHash é conferido contra o canônico', () => {
  it('hash correto passa; hash errado/zero e fixture inválida separada são recusados', () => {
    const good = stillRequestFrame();
    expect(decodeRenderFrame(good).ok).toBe(true);
    const wrong = stillRequestFrame((v) => (v.settingsHash = `blake3:${'a'.repeat(64)}`), { refreshHash: false });
    expect(codeOf(wrong)).toBe('bad_request');
    const zero = stillRequestFrame((v) => (v.settingsHash = ZERO_HASH), { refreshHash: false });
    expect(codeOf(zero)).toBe('bad_request');
    expect(ORACLE.errorCases.stillWrongHash?.code).toBe('bad_request');
    expect(ORACLE.errorCases.stillZeroHash?.code).toBe('bad_request');
    const absent = stillRequestFrame((v) => delete v.settingsHash, { refreshHash: false });
    expect(decodeRenderFrame(absent).ok).toBe(true);
    // R4: a fixture normativa de `docs/` agora carrega o hash canônico e decodifica.
    expect(codeOf(docsFixtureText('still.request.json'))).toBeNull();
    // Prova de dente: a fixture inválida separada difere só no hash (zero) e continua recusada.
    const invalid = invalidFixtureText('still.request.zero-hash.json');
    expect((JSON.parse(invalid) as Record<string, unknown>).settingsHash).toBe(ZERO_HASH);
    expect(codeOf(invalid)).toBe('bad_request');
  });

  it('mudar o settings muda o hash exigido (não é validação de formato)', () => {
    const base = JSON.parse(stillRequestFrame()) as Record<string, unknown>;
    const baseHash = base.settingsHash;
    (base.settings as Record<string, unknown>).atmosphere = { ...((base.settings as Record<string, unknown>).atmosphere as object), timeOfDay: 14.5 };
    expect(codeOf(JSON.stringify(base))).toBe('bad_request');
    const refreshed = stillRequestFrame((v) => {
      (v.settings as Record<string, unknown>).atmosphere = { ...((v.settings as Record<string, unknown>).atmosphere as object), timeOfDay: 14.5 };
    });
    expect((JSON.parse(refreshed) as Record<string, unknown>).settingsHash).not.toBe(baseHash);
    expect(decodeRenderFrame(refreshed).ok).toBe(true);
  });

  it('done com hash zero é recusado; fixture corrigida passa', () => {
    expect(decodeRenderFrame(stillDoneFrame()).ok).toBe(true);
    const zero = stillDoneFrame((v) => (v.settingsHash = ZERO_HASH));
    expect(codeOf(zero)).toBe('bad_request');
    expect(ORACLE.fixtures['still.done.json']!.reencoded.settingsHash).not.toBe(ZERO_HASH);
    // Com o hash pinado do job, um `done` divergente é recusado.
    const pinned = `blake3:${'a'.repeat(64)}`;
    const done = stillDoneFrame((v) => (v.settingsHash = pinned));
    expect(decodeRenderFrame(done, 'desktop', pinned).ok).toBe(true);
    expect(decodeRenderFrame(done, 'desktop', `blake3:${'b'.repeat(64)}`).ok).toBe(false);
  });
});

describe('A1 — validateHelloRender cobre o HelloRender::validate', () => {
  it('contract 2.0, formats vazio, canvas 0x0, limites, gpu e features vazias são recusados', () => {
    const frames = errorCaseFrames();
    const names = [
      'helloProtocolNot12', 'helloContract2', 'helloTextureFormatsEmpty', 'helloTextureMaxDimensionMismatch',
      'helloDownscaleAnnouncedDesktop', 'helloGpuEmpty', 'helloFeatureEmpty', 'helloFeaturesMissing',
      'helloLimitsAboveSession', 'helloShmSlots', 'helloWebCanvasZero', 'helloWebScaleInverted',
      'helloWebFallbackBad', 'helloWebMaxStillDim',
    ];
    for (const name of names) {
      const message = JSON.parse(frames[name]!) as { render: unknown };
      expect(validateHelloRender(message.render).length, name).toBeGreaterThan(0);
    }
    const webZero = JSON.parse(frames.helloWebCanvasZero!) as { render: unknown };
    expect(validateHelloRender(webZero.render, 'web').length).toBeGreaterThan(0);
  });

  it('hello web válido continua ok nos dois perfis', () => {
    const web = (decodeOk(fixtureText('hello.render.web.json')) as { render: HelloRender }).render;
    expect(validateHelloRender(web, 'web')).toEqual([]);
  });
});

describe('A2 — defaults do serde são aceitos e materializados', () => {
  it('still sem near/far/orthoHeight/samples/deadline/deterministic/seed decodifica', () => {
    const message = decodeOk(errorCaseFrames().stillNoDefaults!);
    const encoded = JSON.parse(encodeRenderFrame(message)) as Record<string, unknown>;
    expect(encoded.camera).toMatchObject({ orthoHeight: 0, near: 0.1, far: 1000 });
    expect(encoded.output).toMatchObject({ samples: 0, alpha: true });
    expect(encoded).toMatchObject({ deterministic: true, seed: 42, deadlineMs: 300_000 });
    expect(ORACLE.errorCases.stillNoDefaults!.ok).toBe(true);
  });

  it('camera.update sem os defaults também decodifica', () => {
    const camera = (fixtureJson<Record<string, unknown>>(FIXTURES.stillRequest).camera as Record<string, unknown>);
    delete camera.orthoHeight;
    delete camera.near;
    delete camera.far;
    const frame = JSON.stringify({ t: 'camera.update', seq: 1, cameraRev: 2, origin: 'hestia', camera });
    const encoded = JSON.parse(encodeRenderFrame(decodeOk(frame))) as Record<string, unknown>;
    expect(encoded.camera).toMatchObject({ orthoHeight: 0, near: 0.1, far: 1000 });
  });
});

describe('A3 — profundidade antes do tipo, seq u32 e id em code points', () => {
  it('{"t":"render.nope", deep:40} é bad_frame fatal (não unknown_type)', () => {
    const result = decodeRenderFrame(errorCaseFrames().unknownDeep!);
    expect(result.ok ? null : result.code).toBe('bad_frame');
    expect(result.ok ? null : result.fatal).toBe(true);
  });

  it('seq acima de u32 é bad_request', () => {
    const result = decodeRenderFrame(errorCaseFrames().seqAboveU32!);
    expect(result.ok ? null : result.code).toBe('bad_request');
  });

  it('id com 33 emojis passa; 65 é bad_request (chars, não UTF-16)', () => {
    expect(decodeRenderFrame(errorCaseFrames().idEmoji33!).ok).toBe(true);
    const long = decodeRenderFrame(errorCaseFrames().idEmoji65!);
    expect(long.ok ? null : long.code).toBe('bad_request');
  });
});

describe('A4 — mapa de capacidades exportado não mente para scene.delta', () => {
  it('scene.delta exige scene.read + events.subscribe no mapa e no helper', () => {
    expect(RENDER_REQUIRED_CAPABILITY['scene.delta']).toEqual(['scene.read', 'events.subscribe']);
    expect(checkRenderCapability('scene.delta', ['scene.read'])[0]?.code).toBe('permission_denied');
    expect(checkRenderCapability('scene.delta', ['scene.read', 'events.subscribe'])).toEqual([]);
  });
});

describe('F1.2 (pós-revisão) — metade TS (M3/M4 sem caso de oráculo dedicado)', () => {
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

describe('R1 — t duplicado não contorna o limite de controle', () => {
  it('{"t":"scene.snapshot", …, "t":"ping"/"render.cancel"} de 1,2 MB é bad_frame fatal', () => {
    const frames = errorCaseFrames();
    for (const name of ['controlFrameDuplicateT', 'controlFrameDuplicateTCancel'] as const) {
      const frame = frames[name]!;
      expect(utf8ByteLength(frame), name).toBeGreaterThan(1024 * 1024);
      expect(scanTopLevelType(frame), name).toBe('scene.snapshot');
      const result = decodeRenderFrame(frame);
      expect(result.ok ? null : result.code, name).toBe('bad_frame');
      expect(result.ok ? null : result.fatal, name).toBe(true);
      expect(ORACLE.errorCases[name]!.code, name).toBe('bad_frame');
    }
  });

  it('cena real de 1,2 MB (sem t duplicado) continua ok', () => {
    expect(decodeRenderFrame(errorCaseFrames().sceneLargeFrame!).ok).toBe(true);
    expect(ORACLE.errorCases.sceneLargeFrame!.ok).toBe(true);
  });
});

describe('R2 — tipos/enums opcionais do done valem o mesmo código do Rust', () => {
  it('preset/mime/fps/colorSpace/frames inválidos são bad_request nos dois lados', () => {
    const frames = errorCaseFrames();
    const names = ['doneBadPreset', 'doneMimeNumber', 'doneFpsString', 'doneColorSpaceNumber', 'doneFramesString'] as const;
    for (const name of names) {
      const result = decodeRenderFrame(frames[name]!);
      expect(result.ok ? null : result.code, name).toBe('bad_request');
      expect(ORACLE.errorCases[name]!.code, name).toBe('bad_request');
    }
  });

  it('done válido (preset/strings/u32 corretos) continua aceito', () => {
    expect(decodeRenderFrame(stillDoneFrame()).ok).toBe(true);
    expect(ORACLE.fixtures['still.done.json']!.decoded).toBe('render.job.done');
  });
});

describe('R5 — decode materializa os defaults, não só o encode', () => {
  it('still sem defaults devolve near/far/orthoHeight/samples/deadline já preenchidos', () => {
    const message = decodeOk(errorCaseFrames().stillNoDefaults!) as unknown as Record<string, unknown>;
    expect(message.camera).toMatchObject({ orthoHeight: 0, near: 0.1, far: 1000 });
    expect(message.output).toMatchObject({ samples: 0, alpha: true });
    expect(message).toMatchObject({ deterministic: true, seed: 42, deadlineMs: 300_000 });
    expect(message).not.toHaveProperty('futureField');
  });
});

describe('R6 — null em Option<T> é ausência, como no serde', () => {
  it('cameraRev/settingsRev/settingsHash null decodificam e somem do objeto', () => {
    const message = decodeOk(errorCaseFrames().stillNullOptionals!) as unknown as Record<string, unknown>;
    expect(message).not.toHaveProperty('cameraRev');
    expect(message).not.toHaveProperty('settingsRev');
    expect(message).not.toHaveProperty('settingsHash');
    expect(ORACLE.errorCases.stillNullOptionals!.ok).toBe(true);
  });

  it('hello.render.texture/web/shm null são ausência', () => {
    const result = decodeRenderFrame(errorCaseFrames().helloNullOptionals!);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    const render = (decodeOk(errorCaseFrames().helloNullOptionals!) as unknown as { render: Record<string, unknown> }).render;
    expect(render).not.toHaveProperty('texture');
    expect(render).not.toHaveProperty('shm');
    expect(render).not.toHaveProperty('web');
    expect(ORACLE.errorCases.helloNullOptionals!.ok).toBe(true);
  });

  it('done: exposureEv/stats/outputs[].path null somem; path null com handle é ausência', () => {
    const message = decodeOk(errorCaseFrames().doneNullOptionals!) as unknown as Record<string, unknown>;
    expect(message).not.toHaveProperty('exposureEv');
    const stats = message.stats as Record<string, unknown>;
    for (const key of ['wallMs', 'gpuMs', 'peakVramMb', 'samples', 'triangles', 'drawCalls', 'preset']) {
      expect(stats, key).not.toHaveProperty(key);
    }
    const output = (message.outputs as Record<string, unknown>[])[0]!;
    expect(output).not.toHaveProperty('path');
    expect(output.handle).toBe('blob_1');
    expect(ORACLE.errorCases.doneNullOptionals!.ok).toBe(true);
  });

  it('progress/job.error/accepted/hello.gpu/bye/envelope/blobs null são ausência', () => {
    const frames = errorCaseFrames();
    const names = [
      'progressNullOptionals', 'jobErrorNullOptionals', 'acceptedNullOptionals', 'helloGpuNull',
      'byeReasonNull', 'envelopeNullOptionals', 'sceneBlobsNull',
    ];
    for (const name of names) {
      expect(decodeRenderFrame(frames[name]!).ok, name).toBe(true);
      expect(ORACLE.errorCases[name]!.ok, name).toBe(true);
    }
    const progress = decodeOk(frames.progressNullOptionals!) as unknown as Record<string, unknown>;
    for (const key of ['unit', 'done', 'total', 'fraction', 'etaMs', 'samplesDone', 'totalFrames', 'face', 'strip']) {
      expect(progress, key).not.toHaveProperty(key);
    }
    // `frame` não é ausência: o scan de pixels recusa `frame` não numérico.
    expect(codeOf(frames.progressFrameNull!)).toBe('image_payload_forbidden');
    expect(ORACLE.errorCases.progressFrameNull!.code).toBe('image_payload_forbidden');
    expect(decodeOk(frames.envelopeNullOptionals!) as unknown as Record<string, unknown>).not.toHaveProperty('re');
    const hello = decodeOk(frames.helloGpuNull!) as unknown as { render: Record<string, unknown> };
    expect(hello.render).not.toHaveProperty('gpu');
    expect(ORACLE.errorCases.acceptedNullOptionals!.ok).toBe(true);
    expect(ORACLE.errorCases.jobErrorNullOptionals!.ok).toBe(true);
  });

  it('null só é ausência em Option<T>: stats.ms/seed e path null sem handle continuam bad_request', () => {
    const frames = errorCaseFrames();
    for (const name of ['doneNullMs', 'doneNullSeed', 'donePathNullNoHandle']) {
      expect(codeOf(frames[name]!), name).toBe('bad_request');
      expect(ORACLE.errorCases[name]!.code, name).toBe('bad_request');
    }
    expect(ORACLE.errorCases.donePathNullNoHandle!.ok).toBe(false);
    // `output.dir` é `Option<String>`: `null` é ausência e o desktop recusa por falta de dir.
    expect(codeOf(frames.stillDirNull!)).toBe('bad_output');
    expect(ORACLE.errorCases.stillDirNull!.code).toBe('bad_output');
  });
});

describe('R8 — BLAKE3 do plugin-api contra vetores públicos', () => {
  it('vazio e "abc" batem com os vetores da especificação BLAKE3', () => {
    expect(blake3OfText('')).toBe('af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262');
    expect(blake3OfText('abc')).toBe('6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85');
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
