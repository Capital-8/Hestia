// @ts-check
// Suplemento de script do Hestia. Este arquivo roda num Worker isolado: sem DOM, sem rede, sem armazenamento do
// navegador. O Hestia chama cada função EXPORTADA quando o manifesto a cita (campo "ref" ou "handler").
//
// Regras de ouro:
//  1. Toda porta de `ctx` é ASSÍNCRONA: use `await`.
//  2. Cada porta só existe se o usuário CONCEDEU a permissão correspondente (model.read, model.write,
//     plugindata.rw, scene.read, io.file, events.model, jobs.run, ...). Teste a existência antes de usar
//     (`if (!ctx.model?.read) ...`). `ctx.assets` (`.wasm` do próprio pacote) não pede permissão extra.
//  3. Unidades do modelo: comprimento em metro (m), área em metro quadrado (m2), ângulo em radiano (rad).
//  4. Para alterar o projeto, devolva comandos a `ctx.model.apply(rotulo, comandos)`; nunca há acesso direto ao projeto.
//  5. Não registre dados do modelo no log (`ctx.log`): o log só aparece no gerenciador, mas pode ser copiado.
//  6. O Worker não tem DOM, rede nem armazenamento. Para arquivos use `ctx.fs` (mediado pelo usuário).

/** @typedef {import('./hestia-plugin').HestiaContext} Ctx */

/**
 * Função opcional chamada quando o suplemento é ativado. Se lançar erro, o suplemento fica no estado "falhou".
 * @param {Ctx} ctx
 */
export async function activate(ctx) {
  ctx.log.info('ativado');
}

/**
 * Handler do comando "Contar elementos" (botão na aba Suplementos e busca de comandos).
 * O que a função devolve é mostrado numa caixa de resultado: texto, ou { title, message } com textos { pt, en }.
 * @param {Ctx} ctx
 */
export async function ola(ctx) {
  if (!ctx.model?.read) return { message: { pt: 'Falta a permissão "Ler o modelo".', en: 'The "Read the model" permission is missing.' } };
  const projeto = await ctx.model.read(); // cópia imutável do projeto
  const total = Object.keys(projeto.elements).length;
  ctx.log.info(`elementos=${total}`);
  return {
    title: { pt: 'Contagem', en: 'Count' },
    message: { pt: `O projeto tem ${total} elemento(s).`, en: `The project has ${total} element(s).` },
  };
}

// =====================================================================================================
// PORTAS DA PLATAFORMA (Ondas 1–2) — exemplos comentados. Descomente, exporte o handler e acrescente a
// permissão/contribuição no manifest.json. Guia completo com limites e receitas: docs/plugins/13-guia-plataforma.md
// =====================================================================================================

// --- ctx.scene (capability "scene.read"; script e external) -------------------------------------------
// Cena tesselada congelada (entidades com malha/materiais, materiais, texturas):
//
// export async function resumirCena(ctx) {
//   if (!ctx.scene) return 'Falta a permissão "Ler a cena".';
//   const cena = await ctx.scene.read();
//   const malhas = cena.entities.filter((e) => e.mesh).length;
//   return { title: 'Cena', message: `${cena.entities.length} entidade(s), ${malhas} com malha.` };
// }
//
// Exportador: input { project, scene, fileName } — `scene` só vem com scene.read concedida:
//
// export async function exportar(ctx, { project, scene, fileName }) {
//   if (!scene) throw new Error('Conceda "Ler a cena" para exportar a cena.');
//   return scene.entities.map((e) => `${e.id};${e.kind}`).join('\n'); // texto ou Uint8Array (até 64 MiB)
// }

// --- ctx.fs (capability "io.file") — arquivos escolhidos pelo usuário ----------------------------------
// Toda leitura/gravação é mediada pelo usuário; funciona no navegador (File System Access ou download) e no desktop.
// Limites: 512 MiB por arquivo, bloco saveChunk até 8 MiB (o atalho save fatia em 2 MiB).
//
// export async function salvarTexto(ctx) {
//   if (!ctx.fs) return 'Falta a permissão "Ler e gravar arquivos".';
//   const r = await ctx.fs.save('saida.txt', 'olá', 'text/plain'); // devolve { name }
//   return `Salvo como ${r.name}`;
// }
// const arq = await ctx.fs.pick({ title: 'Escolha um CSV', extensions: ['csv'] }); // { name, bytes } ou null

// --- ctx.data.element (capability "plugindata.rw") — dados do plugin por elemento ----------------------
// Mesmos limites de ctx.data (1 MiB por plugin/4 MiB no projeto, JSON puro, chave até 64, profundidade 16):
//
// await ctx.data.element.set(elemento.id, 'analise', { kN: 12.5 });
// const valor = await ctx.data.element.get(elemento.id, 'analise');
// const chaves = await ctx.data.element.keys(elemento.id);
// await ctx.data.element.delete(elemento.id, 'analise');

// --- ctx.events (capabilities "events.model" + "model.read"; reagir exige "model.write") ---------------
// Eventos: model.change, model.commit, model.undo, model.redo, document.open, document.save.
// Devolver { commands, label } aplica os comandos como UM passo de desfazer. Sem eco do próprio plugin e sem
// reação a undo/redo/load por padrão; o host confere model.write e a versão (expectedVersion).
//
// export async function activate(ctx) {
//   ctx.events?.on('model.commit', async (change) => {
//     if (change.origin !== 'user' && change.origin !== 'remote') return;
//     return { label: 'reagir', commands: [{ type: 'setPluginData', key: 'ultimoCommit', value: change.version }] };
//   });
// }

// --- ctx.jobs (capability "jobs.run") — tarefa em segundo plano ---------------------------------------
// Roda fora da fila serial de chamadas; progresso e cancelamento via signal/progress.
//
// export async function iniciar(ctx) {
//   if (!ctx.jobs) return 'Falta a permissão "Rodar tarefas".';
//   const job = await ctx.jobs.run({
//     name: 'Contar devagar',
//     run: async (signal, progress) => {
//       for (let i = 1; i <= 10; i++) {
//         if (signal.aborted) throw new Error('cancelado');
//         progress({ done: i, total: 10, message: `passo ${i}` });
//         await new Promise((r) => setTimeout(r, 20));
//       }
//       return { ok: true };
//     },
//   });
//   return `Tarefa ${job.id} iniciada`;
// }

// --- ctx.assets (sem permissão extra) — arquivos .wasm do próprio pacote ------------------------------
// Coloque wasm/calc.wasm na pasta (cabeçalho \0asm versão 1, até 8 MiB; detalhes em docs/plugins/12-wasm.md):
//
// export async function usarWasm(ctx) {
//   const bytes = await ctx.assets.bytes('wasm/calc.wasm');
//   if (!bytes) throw new Error('wasm/calc.wasm ausente no pacote');
//   const { instance } = await WebAssembly.instantiate(bytes, {});
//   return String(instance.exports.soma(2, 3));
// }

// --- Painel webview (capabilities "ui.panels" + "ui.webview") -----------------------------------------
// No manifest.json, em contributes.panels[] use { id, title, dock, webview: { entry: 'painel.html' } }.
// A página HTML (no pacote) recebe window.HestiaWebview = { call(method, params), onEvent(fn), ... }:
//   const projeto = await window.HestiaWebview.call('model.read');
//   const r = await window.HestiaWebview.call('plugin.call', { handler: 'ola', args: [] });
// A página roda em iframe sandbox, sem rede; métodos permitidos e limites em docs/plugins/13-guia-plataforma.md §8.

// --- Escrita ampliada no modelo (capability "model.write") ---------------------------------------------
// Ids novos SEMPRE vêm de ctx.model.newId; lote atômico vira um passo de desfazer:
//
// const id = await ctx.model.newId('gen');
// await ctx.model.apply('Meu plugin: criar', [{
//   type: 'addGeneric',
//   generic: { id, kind: 'generic', levelId, name: 'Peça', sourceClass: 'IfcBuildingElementProxy',
//              mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] } },
// }]);
// Também: addColumn/addBeam/addFooting, addText/addDimension/..., setElementPluginData etc. (ver 10 §4).
