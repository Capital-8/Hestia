import type { OrigemBiblioteca, PastaId, ProjetoDaBiblioteca } from './tipos.ts';

/** Chave local da lista de recentes (compartilhada pela tela e pelo menu). */
export const CHAVE_RECENTES = 'hestia.biblioteca.recentes';
/** Teto da lista local de recentes. */
export const LIMITE_RECENTES = 20;

export type EstadoRecente = 'ok' | 'nao-encontrado' | 'sem-permissao';

/** Um item da lista local de recentes: um projeto da pasta da biblioteca ou um arquivo aberto fora dela. */
export interface RecenteProjeto {
  /** Identidade estável na lista: `biblioteca:<raiz>:<pasta>` ou `externo:<caminho ou handle>`. */
  id: string;
  nome: string;
  origem: 'biblioteca' | 'externo';
  /** Pasta do projeto (quando está na biblioteca). */
  pasta?: string;
  /** Caminho no desktop ou id opaco do handle no navegador. */
  caminho?: string;
  raiz?: PastaId;
  modificadoEm?: string;
  miniatura?: string | null;
  estado: EstadoRecente;
  /** Só no navegador: true quando há handle guardado que permite reabrir com permissão. */
  reabrivel?: boolean;
}

export interface ArmazenamentoRecentes {
  ler(): string | null;
  gravar(texto: string): void;
}

function itemValido(v: unknown): RecenteProjeto | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || typeof o.nome !== 'string' || !o.nome) return null;
  if (o.origem !== 'biblioteca' && o.origem !== 'externo') return null;
  const estado: EstadoRecente = o.estado === 'nao-encontrado' || o.estado === 'sem-permissao' ? o.estado : 'ok';
  const caminho = typeof o.caminho === 'string' && o.caminho ? o.caminho : undefined;
  const pasta = typeof o.pasta === 'string' && o.pasta ? o.pasta : undefined;
  if (o.origem === 'externo' && !caminho) return null;
  if (o.origem === 'biblioteca' && !pasta) return null;
  return {
    id: o.id,
    nome: o.nome,
    origem: o.origem,
    estado,
    ...(pasta ? { pasta } : {}),
    ...(caminho ? { caminho } : {}),
    ...(typeof o.raiz === 'string' ? { raiz: o.raiz } : {}),
    ...(typeof o.modificadoEm === 'string' ? { modificadoEm: o.modificadoEm } : {}),
    ...(typeof o.miniatura === 'string' || o.miniatura === null ? { miniatura: o.miniatura as string | null } : {}),
    ...(typeof o.reabrivel === 'boolean' ? { reabrivel: o.reabrivel } : {}),
  };
}

/** Lê a lista local (JSON inválido/estranho vira lista vazia) e corta no limite de 20. */
export function lerRecentes(texto: string | null): RecenteProjeto[] {
  if (!texto) return [];
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return [];
  }
  if (!Array.isArray(bruto)) return [];
  const out: RecenteProjeto[] = [];
  const vistos = new Set<string>();
  for (const item of bruto) {
    const r = itemValido(item);
    if (!r || vistos.has(r.id)) continue;
    vistos.add(r.id);
    out.push(r);
    if (out.length >= LIMITE_RECENTES) break;
  }
  return out;
}

/** Texto da lista local (1 espaço de recuo, como o índice da biblioteca). */
export function serializarRecentes(lista: readonly RecenteProjeto[]): string {
  return `${JSON.stringify(lista.slice(0, LIMITE_RECENTES), null, 1)}\n`;
}

/** Coloca (ou move para o topo) um recente, respeitando o limite de 20. */
export function registrarRecente(lista: readonly RecenteProjeto[], novo: RecenteProjeto): RecenteProjeto[] {
  const semDuplicado = lista.filter((r) => r.id !== novo.id);
  return [novo, ...semDuplicado].slice(0, LIMITE_RECENTES);
}

/** Tira um recente da lista (também tira arquivo sumido). */
export function retirarRecente(lista: readonly RecenteProjeto[], id: string): RecenteProjeto[] {
  return lista.filter((r) => r.id !== id);
}

/** Marca o estado de um recente (por exemplo `nao-encontrado` quando o arquivo sumiu). */
export function marcarEstadoRecente(lista: readonly RecenteProjeto[], id: string, estado: EstadoRecente): RecenteProjeto[] {
  return lista.map((r) => (r.id === id ? { ...r, estado } : r));
}

/** Id estável de um projeto da raiz da biblioteca. */
export function idRecenteBiblioteca(raiz: PastaId, pasta: string): string {
  return `biblioteca:${raiz}:${pasta}`;
}

/** Id estável de um arquivo aberto fora da pasta. */
export function idRecenteExterno(caminho: string): string {
  return `externo:${caminho}`;
}

/** Entrada de recente a partir de um projeto da biblioteca (mesmo com dados opcionais ausentes). */
export function recenteDoProjeto(raiz: PastaId, p: ProjetoDaBiblioteca): RecenteProjeto {
  return {
    id: idRecenteBiblioteca(raiz, p.pasta),
    nome: p.nome,
    origem: 'biblioteca',
    pasta: p.pasta,
    raiz,
    modificadoEm: p.modificadoEm,
    miniatura: p.miniatura,
    estado: 'ok',
  };
}

/**
 * Junta a lista local com os projetos da pasta atual: os da pasta entram/atualizam (e saem se a pasta não existe
 * mais), preservando os arquivos externos e a ordem do mais recente. No navegador, arquivo externo sem handle
 * reabrível não entra (só o que é possível reabrir com permissão).
 */
export function sincronizarRecentes(
  salvos: readonly RecenteProjeto[],
  raiz: PastaId | null,
  projetos: readonly ProjetoDaBiblioteca[],
  origem: OrigemBiblioteca,
): RecenteProjeto[] {
  const externos = salvos.filter((r) => {
    if (r.origem !== 'externo') return false;
    if (origem === 'navegador') return r.reabrivel === true;
    return true;
  });
  const porId = new Map(externos.map((r) => [r.id, r]));
  if (raiz) {
    for (const p of projetos) {
      const id = idRecenteBiblioteca(raiz, p.pasta);
      const anterior = salvos.find((r) => r.id === id);
      porId.set(id, { ...recenteDoProjeto(raiz, p), ...(anterior?.estado === 'sem-permissao' ? { estado: 'sem-permissao' } : {}) });
    }
    // Projetos da mesma raiz que sumiram da pasta saem da lista.
    for (const r of salvos) {
      if (r.origem === 'biblioteca' && r.raiz === raiz && !projetos.some((p) => p.pasta === r.pasta)) porId.delete(r.id);
    }
  }
  const ordem = [...new Map([...salvos.map((r) => [r.id, r] as const), ...externos.map((r) => [r.id, r] as const)]).keys()];
  for (const p of projetos) if (raiz) ordem.push(idRecenteBiblioteca(raiz, p.pasta));
  const vistos = new Set<string>();
  const out: RecenteProjeto[] = [];
  for (const id of [...new Set(ordem)]) {
    if (vistos.has(id)) continue;
    const r = porId.get(id);
    if (!r) continue;
    vistos.add(id);
    out.push(r);
    if (out.length >= LIMITE_RECENTES) break;
  }
  return out;
}
