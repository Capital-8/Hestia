/**
 * Plugin de arquivo único: um `.js`/`.mjs` com o manifesto JSON num comentário no topo vira um pacote `.hestiapkg`
 * instalável. Módulo puro (sem `node:fs`): usa o MESMO validador do app (`validateManifestAny` / `validarArquivos`) e o
 * escritor zip determinístico de `@hestia/io`.
 *
 * Formato aceito (o bloco precisa ser o primeiro conteúdo não vazio do arquivo):
 *
 *   /* @hestia-plugin
 *   { "id": "com.exemplo.meu", "capabilities": ["model.read"], "contributes": { ... } }
 *   *\/
 *   export async function ...
 *
 * Também é aceita a variante em comentários de linha (`// @hestia-plugin` seguido de linhas `// ...` com o JSON), e o
 * bloco aceita a decoração clássica com `*` no início de cada linha. O arquivo vira `manifest.json` + `main.js` no
 * pacote; `manifestVersion: 2`, `hestiaApi: "1.0"`, `runtime: "script"` e `entry: "main.js"` são preenchidos se
 * ausentes, `version` assume `1.0.0` e `name` assume um nome derivado do último segmento do `id`.
 */
import { createZip, type ZipEntryData } from '@hestia/io';
import { validateManifestAny, type PluginManifestV2 } from '@hestia/plugin-api';
import { descreverProblema, validarArquivos } from './validar.ts';

/** Nome fixo da entrada dentro do pacote gerado. */
export const ENTRY_ARQUIVO_UNICO = 'main.js';
export const MARCADOR_ARQUIVO_UNICO = '@hestia-plugin';

/** Data fixa do ZIP para o pacote sair determinístico (mesmos bytes para a mesma fonte). */
const DATA_ZIP_FIXA = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));
const encoder = new TextEncoder();

/** Erro legível do fluxo de arquivo único (bloco ausente, JSON inválido, campo reservado errado, manifesto inválido). */
export class ArquivoUnicoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArquivoUnicoError';
  }
}

export interface PluginArquivoUnico {
  /** Manifesto 2.0 já validado e normalizado (campos desconhecidos descartados, defaults aplicados). */
  manifest: PluginManifestV2;
  /** Código do plugin (o que vem depois do bloco de manifesto), sem espaços nas pontas. */
  codigo: string;
}

/** Nome padrão quando o manifesto não declara `name`: último segmento do id em Title Case, como em `sdk/novo.ts`. */
function nomeDoId(id: string): string {
  const ultimo = id.split('.').pop() ?? id;
  return ultimo.split('-').filter(Boolean).map((p) => p[0]!.toUpperCase() + p.slice(1)).join(' ');
}

/** Remove a decoração de bloco (` * ` no começo de cada linha) sem mexer no JSON. */
function normalizarBloco(bloco: string): string {
  return bloco.split(/\r?\n/).map((linha) => linha.replace(/^\s*\*?\s?/, '')).join('\n');
}

/** Separa o comentário de manifesto (topo) do código. Aceita `/* @hestia-plugin ... *\/` e `// @hestia-plugin`. */
function extrairBloco(fonte: string): { conteudo: string; codigo: string } {
  const src = fonte.startsWith('\uFEFF') ? fonte.slice(1) : fonte;
  const inicio = src.search(/\S/);
  if (inicio < 0) {
    throw new ArquivoUnicoError(`Arquivo vazio: esperado o bloco de manifesto /* ${MARCADOR_ARQUIVO_UNICO} ... */ no topo seguido do código.`);
  }
  const resto = src.slice(inicio);
  if (resto.startsWith('/*')) {
    const fim = resto.indexOf('*/', 2);
    if (fim < 0) throw new ArquivoUnicoError(`O bloco de manifesto (${MARCADOR_ARQUIVO_UNICO}) não foi fechado com "*/".`);
    return { conteudo: normalizarBloco(resto.slice(2, fim)), codigo: resto.slice(fim + 2).trim() };
  }
  if (resto.startsWith('//')) {
    const linhas = resto.split(/\r?\n/);
    const bloco: string[] = [];
    let i = 0;
    while (i < linhas.length) {
      const m = /^\s*\/\/(.*)$/.exec(linhas[i]!);
      if (!m) break;
      bloco.push(m[1]!.replace(/^\s?/, ''));
      i += 1;
    }
    return { conteudo: bloco.join('\n'), codigo: linhas.slice(i).join('\n').trim() };
  }
  throw new ArquivoUnicoError(
    `O arquivo único precisa começar com o bloco de comentário /* ${MARCADOR_ARQUIVO_UNICO} seguido do manifesto JSON (veja docs/plugins/17-arquivo-unico.md).`,
  );
}

/** Extrai o texto JSON do conteúdo do comentário (o marcador deve estar na primeira linha não vazia). */
function textoDoManifesto(conteudo: string): string {
  const linhas = conteudo.split(/\r?\n/);
  const idx = linhas.findIndex((l) => l.trim() !== '');
  if (idx < 0) {
    throw new ArquivoUnicoError(`Bloco de comentário vazio: esperado ${MARCADOR_ARQUIVO_UNICO} seguido do manifesto JSON.`);
  }
  const primeira = linhas[idx]!;
  const pos = primeira.indexOf(MARCADOR_ARQUIVO_UNICO);
  if (pos < 0) {
    throw new ArquivoUnicoError(`O bloco de comentário no topo não contém ${MARCADOR_ARQUIVO_UNICO} na primeira linha.`);
  }
  const json = [primeira.slice(pos + MARCADOR_ARQUIVO_UNICO.length), ...linhas.slice(idx + 1)].join('\n').trim();
  if (!json) throw new ArquivoUnicoError(`O bloco ${MARCADOR_ARQUIVO_UNICO} não contém o manifesto JSON.`);
  return json;
}

/** Confere imports/reexports estáticos relativos: o pacote do arquivo único só tem `main.js`, então eles falhariam. */
function conferirImportsRelativos(codigo: string): void {
  const re = /^\s*(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+)['"](\.{1,2}\/[^'"]*)['"]/m;
  const m = re.exec(codigo);
  if (m) {
    throw new ArquivoUnicoError(
      `O código usa import/export estático de caminho relativo ("${m[1]}"), mas o arquivo único só gera main.js no pacote; ` +
        'junte o código num arquivo só ou empacote uma pasta com manifest.json + main.js.',
    );
  }
}

function montarPluginUnico(fonte: string): { manifest: PluginManifestV2; codigo: string; arquivos: ZipEntryData[] } {
  if (typeof fonte !== 'string') throw new ArquivoUnicoError('A fonte do plugin único precisa ser texto.');
  const { conteudo, codigo } = extrairBloco(fonte);
  const json = textoDoManifesto(conteudo);
  let bruto: unknown;
  try {
    bruto = JSON.parse(json);
  } catch (e) {
    throw new ArquivoUnicoError(`JSON inválido no manifesto do arquivo único: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    throw new ArquivoUnicoError('O manifesto do arquivo único precisa ser um objeto JSON.');
  }
  const m: Record<string, unknown> = { ...(bruto as Record<string, unknown>) };
  if (m.manifestVersion === undefined) m.manifestVersion = 2;
  else if (m.manifestVersion !== 2) {
    throw new ArquivoUnicoError(`"manifestVersion" não pode ser ${JSON.stringify(m.manifestVersion)} no arquivo único: o formato sempre usa 2.`);
  }
  if (m.runtime === undefined) m.runtime = 'script';
  else if (m.runtime !== 'script') {
    throw new ArquivoUnicoError(`"runtime" não pode ser ${JSON.stringify(m.runtime)} no arquivo único: o formato sempre usa "script".`);
  }
  if (m.entry === undefined) m.entry = ENTRY_ARQUIVO_UNICO;
  else if (m.entry !== ENTRY_ARQUIVO_UNICO) {
    throw new ArquivoUnicoError(
      `"entry" não pode ser ${JSON.stringify(m.entry)} no arquivo único: o código do arquivo sempre vira "${ENTRY_ARQUIVO_UNICO}".`,
    );
  }
  if (m.hestiaApi === undefined) m.hestiaApi = '1.0';
  if (m.version === undefined) m.version = '1.0.0';
  if (m.name === undefined && typeof m.id === 'string') m.name = nomeDoId(m.id);

  const v = validateManifestAny(m);
  if (!v.ok) {
    const detalhes = v.issues.map((i) => `  - ${descreverProblema(i)}`).join('\n');
    throw new ArquivoUnicoError(`Manifesto do arquivo único inválido:\n${detalhes}`);
  }
  if (codigo.length === 0) {
    throw new ArquivoUnicoError('O arquivo único não tem código depois do bloco de manifesto.');
  }
  conferirImportsRelativos(codigo);

  const manifestJson = `${JSON.stringify(v.manifest, null, 2)}\n`;
  const arquivos: ZipEntryData[] = [
    { path: 'manifest.json', data: encoder.encode(manifestJson) },
    { path: ENTRY_ARQUIVO_UNICO, data: encoder.encode(codigo) },
  ];
  // Mesmas regras do empacotador/app: tipo/caminho de arquivo e handlers citados no manifesto que precisam existir.
  const res = validarArquivos(arquivos);
  if (!res.ok) {
    const erros = res.problemas.filter((p) => p.nivel === 'erro').map((p) => `  - ${p.mensagem}`).join('\n');
    throw new ArquivoUnicoError(`Arquivo único inválido:\n${erros}`);
  }
  return { manifest: v.manifest, codigo, arquivos };
}

/**
 * Lê um plugin de arquivo único (bloco de manifesto + código) e devolve o manifesto 2.0 validado/normalizado e o
 * código. Lança `ArquivoUnicoError` com mensagem legível se faltar o bloco, o JSON for inválido, o manifesto tiver
 * campo reservado errado (`manifestVersion`/`runtime`/`entry`) ou o validador do SDK recusar algo.
 */
export function lerPluginArquivoUnico(fonte: string): PluginArquivoUnico {
  const { manifest, codigo } = montarPluginUnico(fonte);
  return { manifest, codigo };
}

/** Arquivos do pacote (`manifest.json` + `main.js`) prontos para `validarArquivos`, `createZip` ou o testkit. */
export function arquivosDoPluginUnico(fonte: string): ZipEntryData[] {
  return montarPluginUnico(fonte).arquivos;
}

/** Gera os bytes de um `.hestiapkg` (zip determinístico) a partir do arquivo único. */
export function empacotarPluginUnico(fonte: string): Uint8Array {
  return createZip(montarPluginUnico(fonte).arquivos, DATA_ZIP_FIXA);
}
