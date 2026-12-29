/**
 * Resumos do projeto para o detalhamento: a tabela de ferros geral (uma por marca), o resumo de aço (total e por nível) e
 * o quadro de lances dos pilares. Os números são os da tabela de ferros do app; aqui só se arruma o desenho.
 */
import { barrasDoElemento, isColumn, posicoesComBarrasDoElemento, tabelaFerrosDoProjeto, type ArmaduraBarra, type ElementoEstrutural, type Id, type PosicaoBarra, type Project, unitsOf } from '@hestia/model';
import { blocoDe, comporBlocosQuebrando, comporBlocosEmLinhas } from './compor.ts';
import { ehBloco } from './chamadas.ts';
import { montarContextoPilar } from './pilarContexto.ts';
import { desenharQuadroLances } from './pilarQuadro.ts';
import { pilhaDoPilar } from './pilarPilha.ts';
import { desenharTabelaFerros, desenharTabelaPesos, type DadosTabelaElemento } from './tabelaFerrosDesenho.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';

export type TipoResumo = 'ferros' | 'pesos' | 'pilares';
export const PREFIXO_RESUMO = 'resumo:';

/** Largura (mm de papel) em que os quadros quebram para a linha seguinte. */
const LARGURA_MM = 640;

const marcados = (project: Project, ids?: readonly Id[]) => tabelaFerrosDoProjeto(project, { lang: project.lang ?? 'pt', ...(ids ? { elementoIds: ids } : {}) });

function compor(id: string, marca: string, desenhos: DesenhoDetalhe[]): DetalheElemento {
  if (desenhos.length === 0) return { elementoId: id, marca, desenhos: [], avisos: ['sem-armadura'] };
  const linhas = comporBlocosQuebrando(desenhos.map(blocoDe), LARGURA_MM);
  const r = comporBlocosEmLinhas(linhas);
  return { elementoId: id, marca, desenhos: r.desenhos, composicao: r.composicao, avisos: [] };
}

function tabelaGeral(project: Project, opcoes: OpcoesDetalhe): DesenhoDetalhe[] {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  return marcados(project).grupos.map((g, i) => {
    const barras = new Map<string, ArmaduraBarra>();
    for (const { posicao, barra } of posicoesComBarrasDoElemento(project, g.elementoIds[0]!)) if (barra) barras.set(posicao.chave, barra);
    const d: DadosTabelaElemento = { marca: g.rotulo ?? g.marca, pecas: g.pecas, posicoes: g.posicoes, volumeM3: null, areaFormaM2: null, barras, ...(ehBloco(project, g.elementoIds[0]!) ? { bloco: true } : {}) };
    return { ...desenharTabelaFerros(d, lang, perfil), id: `tabela-${i}-${g.marca}` };
  });
}

function resumoDeAco(project: Project, opcoes: OpcoesDetalhe): DesenhoDetalhe[] {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  const todos = marcados(project);
  const quadro = (titulo: string, posicoes: PosicaoBarra[], volume: number, forma: number, id: string): DesenhoDetalhe => ({
    ...desenharTabelaPesos({ marca: titulo, pecas: 1, posicoes, volumeM3: volume > 0 ? volume : null, areaFormaM2: forma > 0 ? forma : null, subtitulo: titulo, unidades: unitsOf(project, lang) }, lang, perfil, opcoes.perdaPct),
    id,
  });
  const out = [quadro(tx(lang, 'pesoTotal'), todos.grupos.flatMap((g) => g.posicoes), todos.volumeConcretoM3, todos.areaFormaM2, 'pesos-total')];
  const porNivel = new Map<Id, Id[]>();
  for (const id of todos.grupos.flatMap((g) => g.elementoIds)) {
    const lv = (project.elements[id] as ElementoEstrutural & { levelId: Id }).levelId;
    const l = porNivel.get(lv);
    if (l) l.push(id);
    else porNivel.set(lv, [id]);
  }
  for (const nivel of [...project.levels].sort((a, b) => a.elevation - b.elevation)) {
    const ids = porNivel.get(nivel.id);
    if (!ids) continue;
    const t = marcados(project, ids);
    out.push(quadro(nivel.name, t.grupos.flatMap((g) => g.posicoes), t.volumeConcretoM3, t.areaFormaM2, `pesos-${nivel.id}`));
  }
  return out;
}

const marcaDe = (p: ReturnType<typeof pilhaDoPilar>): string => p[0]!.coluna.marca ?? (p[0]!.coluna.mark || p[0]!.coluna.id);

function quadrosDaPilha(project: Project, pilha: ReturnType<typeof pilhaDoPilar>, opcoes: OpcoesDetalhe): DesenhoDetalhe[] {
  const out: DesenhoDetalhe[] = [];
  pilha.forEach((l, i) => {
    const c = montarContextoPilar(project, l.coluna.id, opcoes);
    if (!c) return;
    const titulo = pilha.length > 1 ? `${marcaDe(pilha)} - ${tx(c.base.lang, 'lanceTitulo')} ${i + 1}` : marcaDe(pilha);
    out.push({ ...desenharQuadroLances({ ...c, tituloMarca: titulo }, i + 1), id: `quadro-${l.coluna.id}` });
  });
  return out;
}

/** O quadro de um lance só (a vista `quadro-<pilar>` da prancha), igual ao da aba de resumo. */
export function quadroDoPilar(project: Project, colunaId: Id, opcoes: OpcoesDetalhe = {}): DesenhoDetalhe[] {
  const e = project.elements[colunaId];
  if (!e || !isColumn(e)) return [];
  return quadrosDaPilha(project, pilhaDoPilar(project, e), opcoes).filter((d) => d.id === `quadro-${colunaId}`);
}

/** Um quadro por pilha de pilares, um por lance, do mais baixo ao mais alto, em ordem natural de marca. */
function quadroDePilares(project: Project, opcoes: OpcoesDetalhe): DesenhoDetalhe[] {
  const pilhas = new Map<Id, ReturnType<typeof pilhaDoPilar>>();
  for (const e of Object.values(project.elements)) {
    if (!e || !isColumn(e) || barrasDoElemento(project, e).length === 0) continue;
    const pilha = pilhaDoPilar(project, e);
    pilhas.set(pilha[0]!.coluna.id, pilha);
  }
  const ordem = new Intl.Collator('pt', { numeric: true });
  const out: DesenhoDetalhe[] = [];
  for (const pilha of [...pilhas.values()].sort((a, b) => ordem.compare(marcaDe(a), marcaDe(b)))) {
    out.push(...quadrosDaPilha(project, pilha, opcoes));
  }
  return out;
}

export function detalharResumo(project: Project, tipo: TipoResumo, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const desenhos = tipo === 'ferros' ? tabelaGeral(project, opcoes) : tipo === 'pesos' ? resumoDeAco(project, opcoes) : quadroDePilares(project, opcoes);
  return compor(`${PREFIXO_RESUMO}${tipo}`, tx(lang, tipo === 'pilares' ? 'lance' : 'aco'), desenhos);
}
