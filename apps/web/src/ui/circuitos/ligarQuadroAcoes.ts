import { diagnosticarRede, planejarLigacaoDeTodos, planejarLigacaoDoCircuito, resumoDaLigacao, type Diagnostico, type PlanoLigacao } from '@hestia/engine';
import { gravarLigacoes } from '@hestia/tools';
import type { Id, ProjectStore } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { t as traduzir, useI18n, type Lang } from '../../editor/i18n.ts';
import { goToIssue } from '../../editor/goToIssue.ts';
import { useUi } from '../../editor/state.ts';

/*
 * "Ligar circuito ao quadro" e "Ligar todos os circuitos ao quadro" (ficha M54). O plano é calculado pelo motor (sem alterar o
 * projeto) e gravado numa transação só; o resumo diz, por circuito, o que foi ligado e o que ficou sem caminho, com "Ir para".
 */

export interface LinhaResumoLigacao {
  circuitoId: Id;
  texto: string;
  /** Elemento para onde "Ir para" leva (o primeiro ponto sem caminho, ou o primeiro ponto do circuito). */
  irPara?: Id;
}

export interface ResultadoLigarQuadro {
  gravados: number;
  linhas: LinhaResumoLigacao[];
}

function textoDaLinha(nome: string, base: string, motivo: string | undefined, lang: Lang): string {
  if (motivo === undefined) return base.replace('a ligar', 'ligado');
  if (motivo) return traduzir(lang, 'm54_sem_caminho_motivo', { nome, motivo });
  return traduzir(lang, 'm54_sem_caminho_recusado', { nome });
}

/**
 * Linhas do resumo. Quando a gravação recusa um circuito, o texto traz o motivo real devolvido pelo motor (em vez do
 * genérico "o traçado foi recusado"), com o rótulo no idioma da interface.
 */
export function linhasDoResumo(
  store: ProjectStore,
  planos: readonly PlanoLigacao[],
  motivosRecusados: ReadonlyMap<Id, string>,
  lang: Lang,
): LinhaResumoLigacao[] {
  const p = store.project;
  return planos.map((plano) => {
    const motivo = motivosRecusados.get(plano.circuitoId);
    const semCaminho = plano.semLigacao[0]?.componenteId;
    const nome = p.circuitosEletricos?.[plano.circuitoId]?.nome ?? plano.circuitoId;
    const base = textoDaLinha(nome, resumoDaLigacao(p, plano), motivo === 'fora_da_laje' ? traduzir(lang, 'm54_fora_da_laje') : motivo, lang);
    const avisoLaje = plano.rotas.some((r) => r.motivoLaje === 'parede_nao_comporta')
      ? ` — ${traduzir(lang, 'm54_laje_parede_nao_comporta')}`
      : '';
    const texto = base + avisoLaje;
    const primeiro = semCaminho ?? p.circuitosEletricos?.[plano.circuitoId]?.pontos[0]?.componenteId;
    return { circuitoId: plano.circuitoId, texto, ...(primeiro !== undefined ? { irPara: primeiro } : {}) };
  });
}

/** Primeiro motivo de cada circuito recusado (o motor pode devolver mais de um; a linha mostra o primeiro). */
function motivosPorCircuito(recusados: readonly { circuitoId: Id; motivo: string; codigo?: string }[]): Map<Id, string> {
  const motivos = new Map<Id, string>();
  for (const r of recusados) if (!motivos.has(r.circuitoId)) motivos.set(r.circuitoId, r.codigo ?? r.motivo);
  return motivos;
}

const chaveDoCruzamento = (d: Diagnostico): string => `${d.elementId} ${d.outroId}`;

function cruzamentos(store: ProjectStore): Diagnostico[] {
  return diagnosticarRede(store.project).filter((d) => d.codigo === 'cruza_viga' || d.codigo === 'cruza_pilar');
}

/** A rota é gravada mesmo cruzando pilar ou viga, mas o resumo avisa quantos cruzamentos novos ela criou. */
function linhaDosCruzamentos(store: ProjectStore, antes: readonly Diagnostico[], lang: Lang): LinhaResumoLigacao[] {
  const velhos = new Set(antes.map(chaveDoCruzamento));
  const novos = cruzamentos(store).filter((d) => !velhos.has(chaveDoCruzamento(d)));
  const primeiro = novos[0];
  if (!primeiro) return [];
  return [{ circuitoId: 'cruzamentos', texto: traduzir(lang, 'm54_cruza_estrutura', { n: novos.length }), irPara: primeiro.elementId }];
}

function gravar(store: ProjectStore, planos: PlanoLigacao[]): ResultadoLigarQuadro {
  const antes = cruzamentos(store);
  const r = gravarLigacoes(store, useUi.getState().levelId, planos);
  const lang = useI18n.getState().lang;
  const linhas = linhasDoResumo(store, planos, motivosPorCircuito(r.recusados), lang);
  return { gravados: r.gravados, linhas: [...linhas, ...linhaDosCruzamentos(store, antes, lang)] };
}

/** Liga TODOS os circuitos ao quadro numa transação (Ctrl+Z desfaz o conjunto). */
export function ligarTodosAoQuadro(store: ProjectStore = editor.store): ResultadoLigarQuadro {
  return gravar(store, planejarLigacaoDeTodos(store.project));
}

/** Liga um circuito ao quadro (o dele, ou o único do projeto). */
export function ligarCircuitoAoQuadro(circuitoId: Id, store: ProjectStore = editor.store): ResultadoLigarQuadro {
  return gravar(store, [planejarLigacaoDoCircuito(store.project, circuitoId)]);
}

/** Leva a vista ao elemento (troca de pavimento só quando preciso) e o seleciona. */
export function irParaElemento(id: Id, mensagem: string): void {
  goToIssue({ severity: 'warning', code: 'ligar-quadro', message: mensagem, elementId: id });
  const el = editor.project.elements[id];
  const v = editor.viewport();
  // Seleciona a peça e dá zoom (ao menos 120 px/m) para ela ficar legível no centro da tela.
  if (el?.kind === 'component' && v) editor.setViewport({ ...v, cx: el.x, cy: el.y, zoom: Math.max(v.zoom, 120) });
}
