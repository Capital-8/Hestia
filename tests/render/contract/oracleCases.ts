/**
 * Casos usados pelo oráculo Rust (`scripts/gen-render-oracle.mts`) e por `parity.test.ts`.
 *
 * A mesma função constrói o quadro nos dois lados: o gerador grava `rust.oracle.json` a partir da
 * decodificação Rust destes textos, e o teste compara o TS com esse arquivo. Nenhum caso "em
 * paridade" fica só do lado TS.
 */

import { fixtureJson, stillDoneFrame, stillRequestFrame } from './helpers.ts';

type Mutable = Record<string, unknown>;

function helloFrame(mutate: (render: Mutable) => void, fixture = 'hello.render.features.json'): string {
  const raw = fixtureJson<Mutable>(fixture);
  delete raw.$comment;
  mutate(raw.render as Mutable);
  return JSON.stringify(raw);
}

function deepValue(levels: number): unknown {
  let value: unknown = { leaf: true };
  for (let i = 0; i < levels; i++) value = { x: value };
  return value;
}

/** Quadros de erro: a chave é o nome do caso em `ORACLE.errorCases`. */
export function errorCaseFrames(): Record<string, string> {
  return {
    settingsValid: JSON.stringify({ t: 'render.settings.set', seq: 11, settingsRev: 7, settings: fixtureJson<Mutable>('settings.default.json') }),
    settingsTimeOfDay25: JSON.stringify({
      t: 'render.settings.set', seq: 11, settingsRev: 7,
      settings: (() => {
        const s = fixtureJson<Mutable>('settings.default.json');
        (s.atmosphere as Mutable).timeOfDay = 25;
        return s;
      })(),
    }),
    settingsNaN: JSON.stringify({ t: 'render.settings.set', seq: 11, settingsRev: 7, settings: fixtureJson<Mutable>('settings.default.json') }).replace('"latitude":-23.55', '"latitude":NaN'),
    settingsInvalidQuality: JSON.stringify({
      t: 'render.settings.set', seq: 11, settingsRev: 7,
      settings: fixtureJson<Mutable>('../invalid/render-settings.invalid-quality.json'),
    }),
    settingsDenoise: JSON.stringify({
      t: 'render.settings.set', seq: 11, settingsRev: 7,
      settings: (() => {
        const s = fixtureJson<Mutable>('settings.default.json');
        (s.quality as Mutable).denoise = true;
        return s;
      })(),
    }),
    settingsMaxFps45: JSON.stringify({
      t: 'render.settings.set', seq: 11, settingsRev: 7,
      settings: (() => {
        const s = fixtureJson<Mutable>('settings.default.json');
        (s.quality as Mutable).maxFps = 45;
        return s;
      })(),
    }),
    settingsMissing: JSON.stringify({ t: 'render.settings.set', seq: 1, settingsRev: 1 }),
    stillLayers: stillRequestFrame((v) => ((v.output as Mutable).layers = ['alpha'])),
    stillObjectIdMap: stillRequestFrame((v) => ((v.output as Mutable).objectIdMap = true)),
    stillJpeg: stillRequestFrame((v) => ((v.output as Mutable).formats = ['jpeg'])),
    stillWithOutputs: stillRequestFrame((v) => (v.outputs = [])),
    doneWithOutput: stillDoneFrame((v) => (v.output = {})),
    stillPixels: stillRequestFrame((v) => (v.watermark = { png: 'data:image/png;base64,AAAA' })),
    stillDataUri: stillRequestFrame((v) => (v.note = 'data:image/png;base64,AAAA')),
    unknownType: '{"t":"render.nope","seq":1}',
    invalidJson: '{',

    // B2 — forma obrigatória por mensagem.
    stillNoDefaults: stillRequestFrame((v) => {
      const camera = v.camera as Mutable;
      delete camera.orthoHeight;
      delete camera.near;
      delete camera.far;
      const output = v.output as Mutable;
      delete output.samples;
      delete v.deterministic;
      delete v.seed;
      delete v.deadlineMs;
    }),
    stillSceneRevisionString: stillRequestFrame((v) => (v.sceneRevision = '42')),
    stillSeedString: stillRequestFrame((v) => (v.seed = '42')),
    stillDeterministicString: stillRequestFrame((v) => (v.deterministic = 'yes')),
    stillCameraRevString: stillRequestFrame((v) => (v.cameraRev = 'x')),
    stillSettingsRevString: stillRequestFrame((v) => (v.settingsRev = '7')),
    stillSamplesInvalid: stillRequestFrame((v) => ((v.output as Mutable).samples = 1)),
    stillDeadlineZero: stillRequestFrame((v) => (v.deadlineMs = 0)),
    stillFormatsEmpty: stillRequestFrame((v) => ((v.output as Mutable).formats = [])),
    stillNearInvalid: stillRequestFrame((v) => ((v.camera as Mutable).near = 0)),
    stillMissingBasename: stillRequestFrame((v) => delete (v.output as Mutable).basename),
    stillWidthString: stillRequestFrame((v) => ((v.output as Mutable).width = '3840')),
    stillFormatsString: stillRequestFrame((v) => ((v.output as Mutable).formats = 'png')),
    stillSamplesString: stillRequestFrame((v) => ((v.output as Mutable).samples = '64')),
    stillProjectionMissing: stillRequestFrame((v) => delete (v.camera as Mutable).projection),
    stillProjectionOrtho: stillRequestFrame((v) => ((v.camera as Mutable).projection = 'orthographic')),
    cancelNoJobId: JSON.stringify({ t: 'render.cancel', seq: 1 }),
    cancelOk: JSON.stringify({ t: 'render.cancel', seq: 2, jobId: 'job_1' }),
    progressNoJobIdPhase: JSON.stringify({ t: 'render.job.progress' }),
    progressOk: JSON.stringify({ t: 'render.job.progress', jobId: 'job_1', phase: 'rendering', fraction: 0.5 }),
    acceptedNoJobId: JSON.stringify({ t: 'render.job.accepted', seq: 1 }),
    acceptedOk: JSON.stringify({ t: 'render.job.accepted', seq: 1, jobId: 'job_1', kind: 'still', sceneRevision: 1 }),
    jobErrorNoCode: JSON.stringify({ t: 'render.job.error', seq: 1, message: 'x', retryable: false }),
    jobErrorNoRetryable: JSON.stringify({ t: 'render.job.error', seq: 1, code: 'io', message: 'x' }),
    jobErrorOk: JSON.stringify({ t: 'render.job.error', seq: 1, jobId: 'job_1', phase: 'rendering', code: 'io', message: 'x', retryable: true }),
    helloEmpty: JSON.stringify({ t: 'hello', seq: 1 }),
    welcomeEmpty: JSON.stringify({ t: 'welcome', seq: 2 }),
    welcomeRenderNoContract: (() => {
      const msg = { t: 'welcome', seq: 2, protocol: '1.2', api: '1.0', sessionId: 's_1', granted: [], denied: [], heartbeatMs: 5000, cameraMode: 'follow-hestia', resumed: false, render: { sceneRevision: 42, settingsRev: 7, outputRoots: [], preview: 'none' } };
      return JSON.stringify(msg);
    })(),
    welcomeSceneRevisionString: (() => {
      const msg = { t: 'welcome', seq: 2, protocol: '1.2', api: '1.0', sessionId: 's_1', granted: [], denied: [], heartbeatMs: 5000, cameraMode: 'follow-hestia', resumed: false, render: { contract: 'render-scene/1.2', sceneRevision: '42', settingsRev: 7, outputRoots: [], preview: 'none' } };
      return JSON.stringify(msg);
    })(),
    welcomeHeartbeatZero: JSON.stringify({ t: 'welcome', seq: 2, protocol: '1.2', api: '1.0', sessionId: 's_1', granted: [], denied: [], heartbeatMs: 0, cameraMode: 'follow-hestia', resumed: false }),
    panoramaRequest: JSON.stringify({ t: 'render.panorama.request', seq: 1, jobId: 'job_1' }),
    videoRequest: JSON.stringify({ t: 'render.video.request', seq: 1, jobId: 'job_1' }),
    pingNoN: JSON.stringify({ t: 'ping' }),
    pingOk: JSON.stringify({ t: 'ping', n: 1 }),
    ackNoAck: JSON.stringify({ t: 'ack' }),
    ackZero: JSON.stringify({ t: 'ack', ack: 0 }),
    ackOk: JSON.stringify({ t: 'ack', ack: 1 }),
    byeReasonLong: JSON.stringify({ t: 'bye', reason: 'x'.repeat(513) }),
    errorNoFatal: JSON.stringify({ t: 'error', seq: 1, error: { code: 'bad_request', message: 'x' } }),
    errorOk: JSON.stringify({ t: 'error', seq: 1, error: { code: 'bad_request', message: 'x', fatal: false } }),
    unknownDeep: JSON.stringify({ t: 'render.nope', deep: deepValue(40) }),
    seqAboveU32: JSON.stringify({ t: 'render.cancel', seq: 4_294_967_296, jobId: 'job_1' }),
    idEmoji33: JSON.stringify({ t: 'render.cancel', seq: 1, id: '😀'.repeat(33), jobId: 'job_1' }),
    idEmoji65: JSON.stringify({ t: 'render.cancel', seq: 1, id: '😀'.repeat(65), jobId: 'job_1' }),

    // B1 — limite em bytes UTF-8 e tipo de cena estrutural.
    controlFrameUtf8OverLimit: JSON.stringify({ t: 'render.cancel', seq: 1, jobId: 'job_1', note: 'á'.repeat(700_000) }),
    controlFrameSceneText: JSON.stringify({ t: 'ping', n: 1, note: '"scene.snapshot"'.repeat(80_000) }),
    sceneLargeFrame: JSON.stringify({ t: 'scene.snapshot', seq: 1, snapshot: {}, note: 'x'.repeat(1_200_000) }),

    // A1 — hello.render completo, como `HelloRender::validate`.
    helloProtocolNot12: helloFrame((render) => (render.protocol = '1.1')),
    helloContractMissing: helloFrame((render) => delete render.contract),
    helloContract2: helloFrame((render) => (render.contract = 'render-scene/2.0')),
    helloTextureFormatsEmpty: helloFrame((render) => ((render.texture as Mutable).formats = [])),
    helloTextureMaxDimensionMismatch: helloFrame((render) => ((render.texture as Mutable).maxDimension = 4096)),
    helloDownscaleAnnouncedDesktop: helloFrame((render) => ((render.texture as Mutable).downscale = 'announced')),
    helloGpuEmpty: helloFrame((render) => ((render.gpu as Mutable).adapter = '')),
    helloFeatureEmpty: helloFrame((render) => (render.features = [''])),
    helloFeaturesMissing: helloFrame((render) => delete render.features),
    helloLimitsAboveSession: helloFrame((render) => ((render.limits as Mutable).maxSnapshotBytes = 536_870_913)),
    helloShmSlots: helloFrame((render) => (((render.shm as Mutable).preview as Mutable).slots = 2)),
    helloWebCanvasZero: helloFrame((render) => (((render.web as Mutable).canvas as Mutable).width = 0), 'hello.render.web.json'),
    helloWebScaleInverted: helloFrame((render) => {
      const scale = (render.web as Mutable).scale as Mutable;
      scale.min = 0.9;
      scale.gate = 0.5;
    }, 'hello.render.web.json'),
    helloWebFallbackBad: helloFrame((render) => ((render.web as Mutable).fallback = ['scale', 'invented']), 'hello.render.web.json'),
    helloWebMaxStillDim: helloFrame((render) => ((render.web as Mutable).maxStillDim = 9999), 'hello.render.web.json'),
  };
}

export interface FeatureCaseFrame { request: string; hello: string; profile: 'desktop' | 'web' }

/** Casos de feature/capacidade: `validateStillAgainstHello` nos dois lados. */
export function featureCaseFrames(): Record<string, FeatureCaseFrame> {
  return {
    stillFeaturesHello: {
      hello: helloFrame(() => undefined),
      request: stillRequestFrame((v) => ((v.output as Mutable).layers = ['alpha'])),
      profile: 'desktop',
    },
    stillMinimalHello: {
      hello: helloFrame(() => undefined, 'hello.render.minimal.json'),
      request: stillRequestFrame(),
      profile: 'desktop',
    },
    stillWebHello: {
      hello: helloFrame(() => undefined, 'hello.render.web.json'),
      request: stillRequestFrame((v) => delete (v.output as Mutable).dir),
      profile: 'web',
    },
    stillLayersMinimalHello: {
      hello: helloFrame(() => undefined, 'hello.render.minimal.json'),
      request: stillRequestFrame((v) => ((v.output as Mutable).layers = ['alpha'])),
      profile: 'desktop',
    },
    stillObjectIdMapMinimalHello: {
      hello: helloFrame(() => undefined, 'hello.render.minimal.json'),
      request: stillRequestFrame((v) => ((v.output as Mutable).objectIdMap = true)),
      profile: 'desktop',
    },
    webTooLarge: {
      hello: helloFrame(() => undefined, 'hello.render.web.json'),
      request: stillRequestFrame((v) => {
        delete (v.output as Mutable).dir;
        (v.output as Mutable).width = 8192;
        (v.output as Mutable).height = 4096;
      }),
      profile: 'web',
    },
  };
}
