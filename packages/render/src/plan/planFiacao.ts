import { eixoDoTrecho, fiacaoDoProjeto, tipoDoNoEletrico, configDaFiacao, type CondutorNoTrecho } from '@hestia/engine';
import { isComponent, isRoom, isWall, type Component, type ConjuntoSimbolos, type Id, type Lang, type PapelCondutor, type Project } from '@hestia/model';
import { nomesDeAmbiente } from './planFiacaoAmbientes.ts';
import { letrasPorComando } from './planComandos.ts';
import { chaveDosGrupos, desenharGrupos, gruposDosCondutores, TEXTO_FIO_MM, type GrupoDeFios } from './planFiacaoGrupos.ts';
import { comprimentoDoPercurso, juntarRepetidos,  apareceNaPlanta, percursosDoNivel } from './planFiacaoPercursos.ts';
import { separarPernas } from './planFiacaoPernas.ts';
import { ehEletrico, pontosDoNivel, type PontoEletrico } from './planFiacaoPontos.ts';
import { Ocupacao, type CaixaMm, type SegmentoMm } from './planFiacaoPosicao.ts';
import { escadasDoNivel } from './resolucao.ts';
import { planFootprint } from './stairs.ts';
import { RAIO_NUMERO_MM, rotulo, registrarTexto, type Contexto } from './planFiacaoBase.ts';
import { colocarCirculo, colocarDn, colocarGrupo } from './planFiacaoChamadas.ts';
import { colocarAmbiente, colocarPonto } from './planFiacaoTextos.ts';
import type { BordaDeSimbolo } from './planEletrodutoUnifilar.ts';
import { dnDoComponente } from './planTubosPercursos.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';

/*
 * Fiação e textos da planta elétrica: os fios saem FORA do eletroduto, numa chamada com traço horizontal (uma por percurso),
 * agrupados por circuito; percurso cheio ou sem espaço leva um número no círculo, listado na tabela "Legenda de fiação".
 * Os textos dos pontos e o diâmetro diferente do usual entram na mesma busca de espaço livre. Tudo em mm de papel; o
 * resultado fica em cache e só é refeito quando a parte elétrica ou a escala muda (tela e folha usam o mesmo desenho).
 */

/** Acima disto o grupo desenhado vira número no círculo. */
export const MAX_CIRCUITOS_NA_CHAMADA = 4;
export { RAIO_NUMERO_MM };
const MEIA_PAREDE_M = 0.09;

export interface ChamadaDeFiacao {
  trechoIds: Id[];
  modo: 'grupo' | 'numero';
  numero?: number;
  grupos: GrupoDeFios[];
}

export interface LinhaDaTabela {
  numero: number;
  grupos: GrupoDeFios[];
}

/** Texto colocado, com a caixa que ocupa (mm de papel); `conjunto` identifica as peças de um mesmo bloco. */
export interface TextoColocado {
  caixa: CaixaMm;
  tipo: 'ambiente' | 'ponto' | 'dn' | 'chamada' | 'numero';
  texto: string;
}

export interface LayoutEletrico {
  strokes: StrokeOp[];
  labels: LabelOp[];
  chamadas: ChamadaDeFiacao[];
  tabela: LinhaDaTabela[];
  secaoUsual: number;
  dnUsual: string | null;
  textos: TextoColocado[];
  simbolos: CaixaMm[];
  /** Onde o eletroduto para (luminárias), em metros do modelo. */
  bordas: BordaDeSimbolo[];
  /** Símbolos de quadro, em metros do modelo: o eletroduto encosta neles. */
  quadros: PontoEletrico['caixa'][];
  linhas: SegmentoMm[];
  /** Deslocamento (m) do nome de cada ambiente que saiu do lugar, pelo nome; só com `pontos`. */
  ambientes: Map<string, DeslocamentoDoAmbiente>;
}

export interface DeslocamentoDoAmbiente {
  x: number;
  y: number;
}

/** Move os rótulos de ambiente da planta para o lugar livre que o cálculo elétrico escolheu (cópias, na própria lista). */
export function reposicionarAmbientes(labels: LabelOp[], deAmbiente: ReadonlySet<LabelOp>, deslocamentos: ReadonlyMap<string, DeslocamentoDoAmbiente>): void {
  const porPonto = new Map<string, DeslocamentoDoAmbiente>();
  const chave = (l: LabelOp): string => `${l.at.x},${l.at.y}`;
  for (const l of deAmbiente) {
    const d = deslocamentos.get(l.text);
    if (d) porPonto.set(chave(l), d);
  }
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i]!;
    const d = deAmbiente.has(l) ? porPonto.get(chave(l)) : undefined;
    if (d) labels[i] = { ...l, at: { x: l.at.x + d.x, y: l.at.y + d.y } };
  }
}

export interface OpcoesDoLayout {
  /** Conjunto de símbolos da vista (muda o tamanho das caixas). */
  conjunto?: ConjuntoSimbolos;
  /** Escreve circuito, letra, potência nos pontos e o diâmetro diferente do usual (planta elétrica). */
  pontos?: boolean;
  lang?: Lang;
}

const vazio = (): LayoutEletrico => ({ strokes: [], labels: [], chamadas: [], tabela: [], secaoUsual: 2.5, dnUsual: null, textos: [], simbolos: [], bordas: [], quadros: [], linhas: [], ambientes: new Map() });

const moda = <T>(valores: Iterable<T>, padrao: T): T => {
  const n = new Map<T, number>();
  for (const v of valores) n.set(v, (n.get(v) ?? 0) + 1);
  let melhor = padrao;
  let max = 0;
  for (const [v, q] of n) if (q > max) [melhor, max] = [v, q];
  return melhor;
};

/** Seção e diâmetro mais comuns do projeto: não são escritos na planta, vão em nota. */
export function usuaisDoProjeto(p: Project): { secaoMm2: number; dn: string | null } {
  const fiacao = fiacaoDoProjeto(p);
  const secoes = Object.values(fiacao.trechos).flatMap((t) => t.condutores.map((c) => c.secaoMm2));
  const dns: string[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || !ehEletrico(p, e) || tipoDoNoEletrico(p, e) !== 'eletroduto') continue;
    const dn = dnDoComponente(e, p.componentFamilies?.[e.familyId]);
    if (dn !== '?') dns.push(dn);
  }
  // 2,5 mm² é o padrão que a obra presume: havendo condutor dessa seção, é ela que a planta omite (vale para todas as folhas). // units-ok: comentário do código, não é texto de interface
  return { secaoMm2: secoes.includes(2.5) ? 2.5 : moda(secoes, 2.5), dn: moda<string | null>(dns, null) };
}

function calcular(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number, ink: string, opc: OpcoesDoLayout): LayoutEletrico {
  const out = vazio();
  const fiacao = fiacaoDoProjeto(p);
  const marcas = p.dimensionamentoEletrico?.fiacao?.marcasNaPlanta !== false;
  if (!marcas && !opc.pontos) return out;
  const k = 1000 / escala;
  const ctx: Contexto = { oc: new Ocupacao(), k, escala, ink, out };
  for (const e of Object.values(p.elements)) {
    if (isWall(e) && e.levelId === levelId) {
      // O eixo e as duas faces aproximadas: texto e chamada saem de cima da parede, não só do eixo dela.
      const l = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) || 1;
      const [nx, ny] = [-(e.b.y - e.a.y) / l, (e.b.x - e.a.x) / l];
      for (const d of [-MEIA_PAREDE_M, 0, MEIA_PAREDE_M]) ctx.oc.parede([(e.a.x + nx * d) * k, (e.a.y + ny * d) * k, (e.b.x + nx * d) * k, (e.b.y + ny * d) * k]);
    }
    if (!isComponent(e) || e.levelId !== levelId || hidden?.has(e.id) || !ehEletrico(p, e)) continue;
    const tipo = tipoDoNoEletrico(p, e);
    if (tipo !== 'eletroduto' && tipo !== 'eletrocalha') continue;
    const eixo = eixoDoTrecho(p, e);
    if (!eixo || Math.hypot(eixo[1][0] - eixo[0][0], eixo[1][1] - eixo[0][1]) < 1e-4) continue;
    const s: SegmentoMm = [eixo[0][0] * k, eixo[0][1] * k, eixo[1][0] * k, eixo[1][1] * k];
    ctx.oc.linha(s);
    out.linhas.push(s);
  }
  for (const s of escadasDoNivel(p, levelId)) {
    const pts = planFootprint(s).flat(2);
    if (pts.length === 0) continue;
    const [xs, ys] = [pts.map((q) => q.x * k), pts.map((q) => q.y * k)];
    ctx.oc.area({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
  }
  const pontos = pontosDoNivel(p, levelId, hidden, escala, opc.lang ?? 'pt', opc.conjunto);
  for (const q of pontos) {
    // Um símbolo fino (caixa vista de lado) ainda ocupa pelo menos um milímetro em cada direção.
    const [fx, fy] = [Math.max(0, 1 - (q.caixa.maxX - q.caixa.minX) * k) / 2, Math.max(0, 1 - (q.caixa.maxY - q.caixa.minY) * k) / 2];
    const c = { x0: q.caixa.minX * k - fx, y0: q.caixa.minY * k - fy, x1: q.caixa.maxX * k + fx, y1: q.caixa.maxY * k + fy };
    ctx.oc.simbolo(c);
    out.simbolos.push(c);
    if (q.borda) out.bordas.push(q.borda);
    if (q.quadro) out.quadros.push(q.caixa);
  }
  for (const a of nomesDeAmbiente(p, levelId, escala)) colocarAmbiente(ctx, a.nome, a.x * k, a.y * k, a.poligono, opc.pontos === true, a.graus);
  // Primeiro os pontos (ficam junto do símbolo), depois o diâmetro e por fim as chamadas, que podem ir mais longe.
  if (opc.pontos) for (const q of pontos) if (q.linhas.length > 0) colocarPonto(ctx, q);
  if (!marcas) return out;
  const usuais = usuaisDoProjeto(p);
  out.secaoUsual = usuais.secaoMm2;
  out.dnUsual = usuais.dn;
  const percursos = percursosDoNivel(p, levelId, hidden, fiacao).filter((r) => apareceNaPlanta(r, k, out.simbolos));
  if (opc.pontos) {
    for (const r of percursos) {
      const dns = new Set(r.trechoIds.map((id) => p.elements[id] as Component).map((e) => dnDoComponente(e, p.componentFamilies?.[e.familyId])));
      for (const dn of dns) if (dn !== '?' && usuais.dn !== null && dn !== usuais.dn) colocarDn(ctx, r, `DN ${dn}`);
    }
  }
  const letras = new Map<Id, string>();
  for (const l of p.levels) for (const [id, letra] of letrasPorComando(p, l.id)) if (l.id === levelId || !letras.has(id)) letras.set(id, letra);
  const cores = configDaFiacao(p).cores;
  const proprias = p.dimensionamentoEletrico?.fiacao?.cores ?? {};
  // Preto para fase, retorno e viajante (a forma do traço os distingue); azul e verde para neutro e terra; a cor do projeto vale.
  const cor = (c: CondutorNoTrecho): string => proprias[c.papel as PapelCondutor] ?? (c.papel === 'neutro' || c.papel === 'terra' ? cores[c.papel] : ink);
  const fiosDo = (r: (typeof percursos)[number]) => gruposDosCondutores(fiacao.trechos[r.trechoIds[0]!]!.condutores, (id) => p.circuitosEletricos?.[id]?.nome ?? id, (id) => (id === undefined ? undefined : letras.get(id)), cor);
  const comFios = percursos.filter((r) => (fiacao.trechos[r.trechoIds[0]!]?.condutores.length ?? 0) > 0).map((r) => {
    const grupos = fiosDo(r);
    // Diâmetro diferente é outro percurso, mesmo com os mesmos fios.
    const dns = [...new Set(r.trechoIds.map((id) => p.elements[id] as Component).map((e) => dnDoComponente(e, p.componentFamilies?.[e.familyId])))].sort();
    return { r, grupos, chave: `${chaveDosGrupos(grupos)}|${dns.join('/')}` };
  });
  const posicaoDoNo = (id: Id): [number, number] | null => {
    const e = p.elements[id];
    return e && isComponent(e) ? [e.x, e.y] : null;
  };
  const emMetros = out.simbolos.map((c) => ({ x0: c.x0 / k, y0: c.y0 / k, x1: c.x1 / k, y1: c.y1 / k }));
  // Sem posição de caixa na junção: cada lado de uma caixa mostra os seus fios, mesmo seguindo em linha reta.
  const itens = separarPernas(juntarRepetidos(comFios, () => null), posicaoDoNo, emMetros);
  // Os mais largos e, entre eles, os de percurso curto escolhem primeiro: são os que têm menos lugar.
  itens.sort((a, b) => b.grupos.length - a.grupos.length || comprimentoDoPercurso(a.r) - comprimentoDoPercurso(b.r) || a.r.trechoIds[0]!.localeCompare(b.r.trechoIds[0]!));
  const numerados: { chamada: ChamadaDeFiacao; centro: [number, number] }[] = [];
  for (const { r, grupos } of itens) {
    const cheio = grupos.length > MAX_CIRCUITOS_NA_CHAMADA;
    if (!cheio && colocarGrupo(ctx, r, desenharGrupos(grupos, usuais.secaoMm2, opc.lang))) {
      out.chamadas.push({ trechoIds: r.trechoIds, modo: 'grupo', grupos });
      continue;
    }
    const centro = colocarCirculo(ctx, r);
    const chamada: ChamadaDeFiacao = { trechoIds: r.trechoIds, modo: 'numero', grupos };
    out.chamadas.push(chamada);
    registrarTexto(ctx, { x0: centro[0] - RAIO_NUMERO_MM, y0: centro[1] - RAIO_NUMERO_MM, x1: centro[0] + RAIO_NUMERO_MM, y1: centro[1] + RAIO_NUMERO_MM }, 'numero', '');
    numerados.push({ chamada, centro });
  }
  // Números de cima para baixo e da esquerda para a direita; o mesmo conjunto de fios repete o número.
  numerados.sort((a, b) => Math.round(b.centro[1] / 12) - Math.round(a.centro[1] / 12) || a.centro[0] - b.centro[0]);
  const numeros = new Map<string, number>();
  for (const { chamada, centro } of numerados) {
    const chave = chaveDosGrupos(chamada.grupos);
    let n = numeros.get(chave);
    if (n === undefined) {
      n = numeros.size + 1;
      numeros.set(chave, n);
      out.tabela.push({ numero: n, grupos: chamada.grupos });
    }
    chamada.numero = n;
    rotulo(ctx, centro[0], centro[1], String(n), TEXTO_FIO_MM + 0.2);
  }
  return out;
}

const REFS = new WeakMap<object, number>();
let proxima = 1;
const ref = (o: object | undefined): number => {
  if (!o) return 0;
  let id = REFS.get(o);
  if (id === undefined) REFS.set(o, (id = proxima++));
  return id;
};

/** Só o que muda o desenho elétrico: mover um móvel, por exemplo, não refaz as chamadas. */
function assinatura(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined): string {
  const partes: (number | string)[] = [ref(p.circuitosEletricos), ref(p.comandosEletricos), ref(p.dimensionamentoEletrico), ref(p.quadrosEletricos), ref(p.componentFamilies), ref(p.conjuntosSimbolos), JSON.stringify(p.settings?.etiquetasMep ?? null)];
  for (const e of Object.values(p.elements)) {
    if (isRoom(e) && e.levelId === levelId) partes.push(ref(e));
    else if (isComponent(e) && ehEletrico(p, e)) partes.push(ref(e), hidden?.has(e.id) ? 'h' : '');
  }
  return partes.join(',');
}

const CACHE = new Map<string, { assinatura: string; layout: LayoutEletrico }>();
const TETO_CACHE = 16;
const estatisticas = { calculos: 0, acertos: 0 };

export function estatisticasLayoutEletrico(): { calculos: number; acertos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasLayoutEletrico(): void {
  estatisticas.calculos = 0;
  estatisticas.acertos = 0;
  CACHE.clear();
}

/** Chamadas de fiação (e, com `pontos`, os textos dos pontos) do pavimento na escala da vista. */
export function layoutEletrico(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number, theme: Pick<PlanTheme, 'ink'>, opc: OpcoesDoLayout = {}): LayoutEletrico {
  if (!p.circuitosEletricos || !(escala > 0)) return vazio();
  const chave = `${levelId}|${escala}|${theme.ink}|${opc.pontos === true}|${opc.lang ?? ''}|${opc.conjunto?.id ?? ''}|${hidden?.size ?? 0}`;
  const sig = assinatura(p, levelId, hidden);
  const guardado = CACHE.get(chave);
  if (guardado && guardado.assinatura === sig) {
    estatisticas.acertos += 1;
    return guardado.layout;
  }
  estatisticas.calculos += 1;
  const layout = calcular(p, levelId, hidden, escala, theme.ink, opc);
  CACHE.delete(chave);
  CACHE.set(chave, { assinatura: sig, layout });
  if (CACHE.size > TETO_CACHE) CACHE.delete(CACHE.keys().next().value!);
  return layout;
}
