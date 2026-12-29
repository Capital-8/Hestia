import { orcamentoDoProjeto, type FerragemResolvida, type OrcamentoCalculado, type OrcamentoFerragem, type OrcamentoProjeto } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { tm } from './moveisTextos.ts';
import { nomeDoArquivo } from './familia/familiaLista.ts';

/*
 * Parte lógica (pura) da janela "Orçamento do projeto": opções do seletor de nível, adaptação das ferragens
 * agregadas para as tabelas reaproveitadas do editor de famílias, nome do CSV e quando mostrar o aviso de
 * projeto sem componentes. Testes em `orcamentoProjeto.test.ts`.
 */

export interface OpcaoNivel {
  /** `null` = todos os níveis. */
  id: Id | null;
  rotulo: string;
}

/** Opções do seletor de nível: "Todos os níveis" primeiro, depois os níveis na ordem do projeto. */
export function nivelOptions(p: Project): OpcaoNivel[] {
  const todos: OpcaoNivel = { id: null, rotulo: tm('mov_nivel_todos') };
  return [todos, ...p.levels.map((l) => ({ id: l.id, rotulo: l.name }))];
}

/** Ferragens agregadas do orçamento no formato que a tabela da lista de peças entende. */
export function ferragensParaTabela(ferragens: readonly OrcamentoFerragem[]): FerragemResolvida[] {
  return ferragens.map((f) => ({ id: f.id, nome: f.nome, codigo: null, custo: null, quantidade: f.quantidade }));
}

/** Nome do CSV do projeto: `orcamento-<nome do projeto>.csv`, sem acentos nem caracteres estranhos. */
export function nomeArquivoOrcamento(p: Project): string {
  return nomeDoArquivo('orcamento', p.name || 'projeto', 'csv');
}

/** Sem nenhum componente (nem quebrado): a janela mostra o aviso em vez das abas. */
export function mostraSemComponentes(orc: OrcamentoProjeto): boolean {
  return orc.moveis.length === 0 && orc.avisos.length === 0;
}

/** Texto do nível no título da janela. */
export function rotuloNivel(p: Project, nivelId: Id | null): string {
  if (nivelId === null) return tm('mov_nivel_todos_min');
  const nivel = p.levels.find((l) => l.id === nivelId);
  return nivel === undefined ? tm('mov_nivel_removido') : nivel.name;
}


const CACHE_ORCAMENTO = new Map<string, { fontes: readonly unknown[]; valor: OrcamentoCalculado }>();
const CACHE_ORCAMENTO_MAX = 32;
const estatisticasOrcamento = { calculos: 0, acertos: 0 };

/** Contadores do orçamento do painel: cálculos efetivos e reaproveitamentos por fontes iguais. */
export function estatisticasOrcamentoPainel(): { calculos: number; acertos: number } {
  return { ...estatisticasOrcamento };
}

export function zerarEstatisticasOrcamentoPainel(): void {
  estatisticasOrcamento.calculos = 0;
  estatisticasOrcamento.acertos = 0;
}

function mesmasFontes(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Fontes do orçamento: tudo do projeto menos os elementos que não são componentes (mover parede ou ambiente não
 * altera móveis, peças, ferragens nem quantitativos MEP) e os componentes de todos os níveis. O projeto é imutável:
 * cada edição troca só os objetos alterados, então a mesma lista de referências devolve o mesmo orçamento.
 */
function fontesDoOrcamento(p: Project, nivel: Id | null): readonly unknown[] {
  const out: unknown[] = [nivel ?? '*'];
  for (const k of Object.keys(p).sort()) {
    if (k === 'elements' || k === 'name' || k === 'thumbnail' || k === 'nextOrder') continue;
    out.push((p as unknown as Record<string, unknown>)[k]);
  }
  for (const id of Object.keys(p.elements)) {
    const e = p.elements[id];
    if (e?.kind === 'component') out.push(e);
  }
  return out;
}

/** Orçamento do projeto (ou do nível) reaproveitado enquanto nenhum componente, família ou opção relevante mudar. */
export function orcamentoDoProjetoMemo(p: Project, nivel: Id | null): OrcamentoCalculado {
  const chave = nivel ?? '*';
  const fontes = fontesDoOrcamento(p, nivel);
  const guardado = CACHE_ORCAMENTO.get(chave);
  if (guardado && mesmasFontes(guardado.fontes, fontes)) {
    estatisticasOrcamento.acertos += 1;
    return guardado.valor;
  }
  estatisticasOrcamento.calculos += 1;
  const valor = orcamentoDoProjeto(p, { nivel: nivel ?? undefined });
  if (!CACHE_ORCAMENTO.has(chave) && CACHE_ORCAMENTO.size >= CACHE_ORCAMENTO_MAX) {
    const primeira = CACHE_ORCAMENTO.keys().next().value;
    if (primeira !== undefined) CACHE_ORCAMENTO.delete(primeira);
  }
  CACHE_ORCAMENTO.set(chave, { fontes, valor });
  return valor;
}
