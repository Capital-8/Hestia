/**
 * Gera as candidatas de todas as tipologias, descarta as inviáveis (porta sem parede, fora do envelope), pontua cada
 * uma com a nota arquitetônica e devolve as melhores — a primeira é a escolhida; as outras são alternativas de
 * tipologias ou formas diferentes.
 */

import { notaArquitetonica, type ModeloNota, type NotaArquitetonica, type PedidoNota } from '@hestia/model';
import { caixaDe, geometriaDe, type GeometriaPavimento, type Trecho } from './geometria.ts';
import { candidatas } from './tipologias.ts';
import { areaRet, type Planta, type Programa } from './tipos.ts';

export interface Solucao {
  planta: Planta;
  geometrias: GeometriaPavimento[];
  nota: NotaArquitetonica;
  largura: number;
  profundidade: number;
  areaConstruida: number;
  criterio: number;
}

export function pedidoDe(p: Programa): PedidoNota {
  return {
    quartos: p.quartos + p.quartosTerreo,
    suites: p.suites,
    banheiros: p.banheiros,
    garagem: p.garagem,
    varanda: p.varanda,
    closet: p.closet && p.suites > 0,
    escritorio: p.escritorio,
    lavabo: p.lavabo,
    lavanderia: p.lavanderia,
  };
}

/** Modelo da nota a partir da planta abstrata e da geometria de cada pavimento. */
export function modeloDaPlanta(planta: Planta, geometrias: readonly GeometriaPavimento[], pedido: PedidoNota): ModeloNota {
  const ambientes = planta.pavimentos.flatMap((pav, i) =>
    pav.comodos.map((c) => ({ id: c.chave, nome: c.nome, uso: c.uso, pavimento: i, rets: c.rets, ...(c.suite ? { suite: true } : {}) })),
  );
  const ligacoes: ModeloNota['ligacoes'][number][] = planta.pavimentos.flatMap((pav) =>
    pav.ligacoes.map((l) => ({ a: l.a, b: l.b, tipo: l.tipo === 'aberta' ? ('aberta' as const) : ('porta' as const) })),
  );
  if (planta.pavimentos.length > 1) ligacoes.push({ a: 'sala', b: 'circulacao', tipo: 'escada' });
  const janelas = geometrias.flatMap((g) => g.janelas.map((j) => ({ ambienteId: j.ambiente, area: j.area })));
  const escadas = planta.escada ? [{ pavimento: 1, ret: planta.escada.vao }] : [];
  return { ambientes, ligacoes, janelas, escadas, pedido };
}

/** Assinatura da forma: separa alternativas que só diferem em centímetros. */
function forma(s: Solucao): string {
  const salas = s.planta.pavimentos[0]!.comodos.map((c) => `${c.chave}:${Math.round(c.rets[0]!.x0)},${Math.round(c.rets[0]!.y0)}`);
  return `${s.planta.tipologia}|${salas.sort().join(';')}`;
}

const FRESTA = 0.06;

/** Junta coordenadas quase iguais: frestas de poucos centímetros virariam paredes degeneradas. */
function alinhar(planta: Planta): void {
  const rets = [...planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets)), ...(planta.escada ? [planta.escada.vao] : [])];
  for (const eixo of [['x0', 'x1'], ['y0', 'y1']] as const) {
    const valores = rets.flatMap((r) => [r[eixo[0]], r[eixo[1]]]).sort((a, b) => a - b);
    const mapa = new Map<number, number>();
    let base = valores[0]!;
    let anterior = base;
    for (const v of valores) {
      if (v - anterior > FRESTA) base = v;
      mapa.set(v, base);
      anterior = v;
    }
    for (const r of rets as { x0: number; x1: number; y0: number; y1: number }[]) {
      r[eixo[0]] = mapa.get(r[eixo[0]]) ?? r[eixo[0]];
      r[eixo[1]] = mapa.get(r[eixo[1]]) ?? r[eixo[1]];
    }
  }
  for (const pav of planta.pavimentos) {
    for (const c of pav.comodos) c.rets = c.rets.filter((r) => r.x1 - r.x0 > FRESTA && r.y1 - r.y0 > FRESTA);
  }
}

const MOLHADOS = new Set(['banho', 'lavabo', 'cozinha', 'servico']);

/** Banheiros do superior com menos de um quarto da área sobre banheiro, cozinha ou serviço do térreo. */
export function banhosSemPrumada(planta: Planta): number {
  if (planta.pavimentos.length < 2) return 0;
  const baixo = planta.pavimentos[0]!.comodos.filter((c) => MOLHADOS.has(c.uso)).flatMap((c) => c.rets);
  return planta.pavimentos[1]!.comodos.filter((c) => c.uso === 'banho').filter((c) => {
    const sobre = c.rets.reduce(
      (s, a) => s + baixo.reduce((t, b) => t + Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)), 0),
      0,
    );
    return sobre < c.rets.reduce((s, r) => s + areaRet(r), 0) * 0.25;
  }).length;
}

/** Metros do trecho de cima que não caem sobre parede do térreo. */
export function metrosSemApoio(t: Trecho, baixo: readonly Trecho[]): number {
  const horizontal = Math.abs(t.a.y - t.b.y) < 1e-6;
  const eixo = horizontal ? 'x' : 'y';
  const linha = horizontal ? 'y' : 'x';
  const ini = Math.min(t.a[eixo], t.b[eixo]);
  const fim = Math.max(t.a[eixo], t.b[eixo]);
  let falta = fim - ini;
  // Os trechos de um nível não se sobrepõem entre si: basta somar as interseções.
  for (const u of baixo) {
    if (u.tipo === 'aberta' || Math.abs(u.a[linha] - t.a[linha]) > 0.1 || Math.abs(u.b[linha] - t.a[linha]) > 0.1) continue;
    falta -= Math.max(0, Math.min(fim, Math.max(u.a[eixo], u.b[eixo])) - Math.max(ini, Math.min(u.a[eixo], u.b[eixo])));
  }
  return Math.max(0, falta);
}

/** Metros de parede do superior sem parede do térreo embaixo (pedem viga de transição). */
export function paredeSemApoio(geometrias: readonly GeometriaPavimento[]): number {
  if (geometrias.length < 2) return 0;
  return geometrias[1]!.trechos.filter((t) => t.tipo !== 'aberta').reduce((s, t) => s + metrosSemApoio(t, geometrias[0]!.trechos), 0);
}

/** Área coberta aberta além disto é obra sem uso: pesa na escolha. */
const ABERTA_FOLGADA = 25;

export function avaliar(planta: Planta, p: Programa, pedido: PedidoNota): Solucao | null {
  alinhar(planta);
  // O envelope é a conferência barata: vem antes da geometria.
  const caixa = caixaDe(planta.pavimentos.flatMap((pav) => pav.comodos));
  const largura = caixa.x1 - caixa.x0;
  const profundidade = caixa.y1 - caixa.y0;
  if (largura > p.larguraMax + 1e-4 || profundidade > p.profundidadeMax + 1e-4) return null;
  const geometrias: GeometriaPavimento[] = [];
  for (const pav of planta.pavimentos) {
    if (pav.comodos.some((c) => c.rets.length === 0)) return null;
    const g = geometriaDe(pav, planta.escada?.vao);
    if (g.falhas.length > 0) return null;
    geometrias.push(g);
  }
  const areaConstruida = planta.pavimentos.reduce((s, pav) => s + pav.comodos.reduce((t, c) => t + c.rets.reduce((u, r) => u + areaRet(r), 0), 0), 0);
  const nota = notaArquitetonica(modeloDaPlanta(planta, geometrias, pedido));
  // Banheiro de cima fora das áreas molhadas de baixo pede desvio de tubulação pelo forro.
  const semPrumada = banhosSemPrumada(planta);
  // Desempate: sem defeito eliminatório, depois a nota; área e corredor pesam pouco.
  let criterio = nota.nota + nota.itens.proporcao * 0.04 + nota.itens.circulacao * 0.02 - areaConstruida * 0.004 - nota.medidas.maiorCorredor * 0.02 - semPrumada * 0.35;
  criterio -= paredeSemApoio(geometrias) * 0.015;
  const aberta = planta.pavimentos.flatMap((pav) => pav.comodos.filter((c) => c.uso === 'varanda').flatMap((c) => c.rets)).reduce((s, r) => s + areaRet(r), 0);
  criterio -= Math.max(0, aberta - ABERTA_FOLGADA) * 0.012;
  if (p.larguraFixa) criterio -= (p.larguraMax - largura) * 0.3;
  return { planta, geometrias, nota, largura, profundidade, areaConstruida, criterio };
}

/** Teto de candidatas avaliadas: cada uma custa cerca de meio milissegundo e a ação roda na interface. */
export const MAX_AVALIADAS = 1600;

/** Amostra espalhada e determinística, para o teto não cortar famílias inteiras de formas. */
function amostrar<T>(lista: readonly T[], teto: number): readonly T[] {
  if (lista.length <= teto) return lista;
  const passo = lista.length / teto;
  return Array.from({ length: teto }, (_, i) => lista[Math.floor(i * passo)]!);
}

export function gerarPlantas(p: Programa, quantas = 6): Solucao[] {
  const pedido = pedidoDe(p);
  const porForma = new Map<string, Solucao>();
  for (const planta of amostrar([...candidatas(p)], MAX_AVALIADAS)) {
    const s = avaliar(planta, p, pedido);
    if (!s) continue;
    const id = forma(s);
    const atual = porForma.get(id);
    if (!atual || s.criterio > atual.criterio) porForma.set(id, s);
  }
  return [...porForma.values()].sort((a, b) => b.criterio - a.criterio).slice(0, quantas);
}
