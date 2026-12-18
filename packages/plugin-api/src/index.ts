export * from './version.ts';
export * from './permissions.ts';
export * from './manifest.ts';
export * from './scene.ts';
export * from './protocol.ts';
// F1.5: contraparte TS do perfil 1.2 do renderizador (arquivo novo; `protocol.ts`/`scene.ts` intactos).
export * from './renderProtocol.ts';
export * from './renderProtocolValidators.ts';
export * from './renderProtocolMessages.ts';
export * from './renderProtocolShape.ts';
export * from './renderProtocolCodec.ts';
export * from './renderHash.ts';
export * from './renderSceneBinary.ts';
// 1.3: validação de luzes, emissivo e slots (espelho de render-core::validate; ver CONTRATO-CENA §3.6).
export * from './renderSceneValidators.ts';
export * from './transport.ts';
export * from './hostPorts.ts';
export * from './sceneSync.ts';
export * from './pairing.ts';
export * from './hostSession.ts';
export * from './pluginHost.ts';
export * from './rpc.ts';
export * from './testkit.ts';
// SUPLEMENTOS (fase B): manifesto 2.0, pontos de contribuição e registro.
export * from './contributesTypes.ts';
export * from './contributes.ts';
export * from './manifestV2.ts';
export * from './registry.ts';
export * from './modelPort.ts'; // SUPLEMENTOS:
// SUPLEMENTOS (Fase D): limites, host do script e runtime do Worker. `scriptWorker.ts` NÃO é exportado (só roda dentro do Worker).
export * from './limits.ts';
export * from './scriptHost.ts';
export * from './workerRuntime.ts';
// SUPLEMENTOS (Fase H): campos validados de diálogo, visão declarativa de painel e protocolo de ferramentas.
export * from './dialogValues.ts';
export * from './panelView.ts';
export * from './toolReply.ts';
// AÇÕES COMO CAPACIDADE (ADR 0060): portas de ação, sessão e captura (tipos + portão de permissões).
export * from './actionPorts.ts';
// PLATAFORMA (docs/plugins/11): eventos de modelo, jobs, painel webview e assets wasm.
export * from './modelEvents.ts';
export * from './jobs.ts';
export * from './webviewBridge.ts';
export * from './wasmAssets.ts';
export * from './fsPort.ts';
export * from './geometry.ts';
export * from './overlay.ts';
export * from './geometry.ts';
