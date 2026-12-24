import { migrateProject, SCHEMA_VERSION, type Project } from '@hestia/model';

/**
 * Casa-exemplo: abre uma CÓPIA de `modelos/casa-vitrine.hestia.json`.
 *
 * Só carrega quando chamada (nenhum fetch no carregamento inicial do app) e nunca escreve nada: cada chamada lê o
 * texto e devolve um projeto novo, independente. Salvar a cópia cria um projeto do usuário na pasta dele.
 */
export interface CasaExemploDeps {
  fetchFn?: (url: string) => Promise<{ ok: boolean; text(): Promise<string> }>;
  url?: string;
}

export async function abrirCopiaCasaExemplo(deps: CasaExemploDeps = {}): Promise<Project> {
  const url = deps.url ?? new URL('modelos/casa-vitrine.hestia.json', location.href).href;
  const buscar = deps.fetchFn ?? ((u: string) => fetch(u));
  const resposta = await buscar(url);
  if (!resposta.ok) throw new Error('Casa-exemplo indisponível');
  const texto = await resposta.text();
  const bruto = JSON.parse(texto) as Record<string, unknown>;
  if (!bruto || typeof bruto !== 'object') throw new Error('Casa-exemplo inválido');
  const schema = bruto.schemaVersion;
  if (typeof schema !== 'number' || !Number.isFinite(schema) || schema > SCHEMA_VERSION) throw new Error('Casa-exemplo inválido');
  // Migra e clona numa leitura nova: nenhum objeto é compartilhado com outra cópia.
  return JSON.parse(JSON.stringify(migrateProject(bruto))) as Project;
}
