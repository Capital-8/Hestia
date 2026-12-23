/**
 * Gera as candidatas de todas as tipologias, descarta as inviáveis (porta sem parede, fora do envelope), pontua cada
 * uma com a nota arquitetônica e devolve as melhores — a primeira é a escolhida; as outras são alternativas de
 * tipologias ou formas diferentes.
 */

import { notaArquitetonica, TETO_REPROVADO, type ModeloNota, type NotaArquitetonica, type PedidoNota } from '@hestia/model';
import { caixaDe, geometriaDe, type GeometriaPavimento, type PortaNoTrecho, type Trecho } from './geometria.ts';
import { pesoDasExigenciasDeParede } from './exigencias.ts';
import { nomearSuiteMaster } from './nomes.ts';
import { comporJanelas, panosCegos, type JanelaPosta } from './janelas.ts';
import { banhosNaFrente, defeitosDaPlanta, dentes, pesoDoBanhoNaFrente, pesoDosDefeitos, type Defeito } from './medidas.ts';
import { mobiliarPlanta, type PlantaMobiliada } from './mobilia/index.ts';
import { candidatas, composicoes } from './tipologias.ts';
import { areaComodo, areaRet, type Planta, type Programa, type Ret } from './tipos.ts';

export interface Solucao {
  planta: Planta;
  geometrias: GeometriaPavimento[];
  nota: NotaArquitetonica;
  largura: number;
  profundidade: number;
  areaConstruida: number;
  criterio: number;
  /** Móveis de cada pavimento e o que não coube (só nas finalistas). */
  moveis?: PlantaMobiliada['moveis'];
  faltas?: PlantaMobiliada['faltas'];
  /** Defeitos medidos na planta pronta (só nas finalistas). */
  defeitos?: readonly Defeito[];
}

/** Comprimento do vão além dos lances (m). */
const FOLGA_DA_CHEGADA = 0.25;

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
  let noHall = false;
  if (planta.pavimentos.length > 1) {
    // A escada sai do cômodo que contém o vão: o hall, quando há um, ou a sala.
    const v = planta.escada?.vao;
    const xm = v ? (v.x0 + v.x1) / 2 : 0;
    const ym = v ? (v.y0 + v.y1) / 2 : 0;
    const em = planta.pavimentos.map((pav) => pav.comodos.find((c) => c.rets.some((r) => xm > r.x0 && xm < r.x1 && ym > r.y0 && ym < r.y1)));
    noHall = em[0]?.uso === 'circulacao';
    ligacoes.push({ a: em[0]?.chave ?? 'sala', b: em[1]?.chave ?? 'circulacao', tipo: 'escada' });
  }
  const janelas = geometrias.flatMap((g) => g.janelas.map((j) => ({ ambienteId: j.ambiente, area: j.area })));
  // A projeção dos lances, como o crítico a mede: o vão tem ainda a folga da chegada.
  const v = planta.escada?.vao;
  const lances = v ? { x0: v.x0 + 0.045, y0: v.y0, x1: v.x1 - 0.045, y1: v.y1 - FOLGA_DA_CHEGADA } : null;
  const escadas = lances ? [...(noHall ? [{ pavimento: 0, ret: lances }] : []), { pavimento: 1, ret: lances }] : [];
  return { ambientes, ligacoes, janelas, escadas, pedido };
}

/** Assinatura da forma: separa alternativas que só diferem em centímetros. */
function forma(s: Solucao): string {
  const salas = s.planta.pavimentos[0]!.comodos.map((c) => `${c.chave}:${Math.round(c.rets[0]!.x0)},${Math.round(c.rets[0]!.y0)}`);
  return `${s.planta.tipologia}|${salas.sort().join(';')}`;
}

/** Duas paredes paralelas a menos disto viram uma só (senão sobra um dente na planta). */
const FRESTA = 0.21;

/** Junta coordenadas quase iguais: frestas de poucos centímetros virariam paredes degeneradas ou dentes. */
function alinhar(planta: Planta): void {
  const rets = [...planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets)), ...(planta.escada ? [planta.escada.vao] : [])];
  for (const eixo of [['x0', 'x1'], ['y0', 'y1']] as const) {
    const valores = rets.flatMap((r) => [r[eixo[0]], r[eixo[1]]]).sort((a, b) => a - b);
    const mapa = new Map<number, number>();
    let base = valores[0]!;
    for (const v of valores) {
      // Compara com o início do grupo: uma sequência de pequenos passos não arrasta a parede.
      if (v - base > FRESTA) base = v;
      mapa.set(v, base);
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

/** Os retângulos do ambiente formam uma peça só (lados comuns com passagem); pedaço solto viraria vão fechado. */
export function contiguo(rets: readonly Ret[]): boolean {
  const toca = (a: Ret, b: Ret): boolean => {
    const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return (dx >= -0.01 && dy >= 0.5) || (dy >= -0.01 && dx >= 0.5);
  };
  const vistos = new Set([0]);
  const fila = [0];
  while (fila.length > 0) {
    const i = fila.pop()!;
    rets.forEach((r, j) => {
      if (!vistos.has(j) && toca(rets[i]!, r)) {
        vistos.add(j);
        fila.push(j);
      }
    });
  }
  return vistos.size === rets.length;
}

/** Lavabos sem nenhuma parede na face externa do pavimento. */
function lavabosSemJanela(planta: Planta): number {
  return planta.pavimentos.reduce((n, pav) => {
    const caixa = caixaDe(pav.comodos);
    const naFace = (r: Ret): boolean => r.x0 <= caixa.x0 + 0.05 || r.x1 >= caixa.x1 - 0.05 || r.y0 <= caixa.y0 + 0.05 || r.y1 >= caixa.y1 - 0.05;
    return n + pav.comodos.filter((c) => c.uso === 'lavabo' && !c.rets.some(naFace)).length;
  }, 0);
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

/** Linha de viga de transição alinhada a um eixo: `fixo` é a coordenada perpendicular; `de` e `ate`, as pontas. */
export interface LinhaDeViga {
  readonly eixo: 'x' | 'y';
  readonly fixo: number;
  de: number;
  ate: number;
}

/** Junta os trechos colineares que se tocam: uma viga só, apoiada nas pontas. */
function linhasDe(trechos: readonly Trecho[]): LinhaDeViga[] {
  const soltas: LinhaDeViga[] = trechos.map((t) => {
    const eixo = Math.abs(t.a.y - t.b.y) < 1e-6 ? 'x' : 'y';
    const outro = eixo === 'x' ? 'y' : 'x';
    return { eixo, fixo: t.a[outro], de: Math.min(t.a[eixo], t.b[eixo]), ate: Math.max(t.a[eixo], t.b[eixo]) };
  });
  soltas.sort((a, b) => a.eixo.localeCompare(b.eixo) || a.fixo - b.fixo || a.de - b.de);
  const juntas: LinhaDeViga[] = [];
  for (const l of soltas) {
    const ultima = juntas[juntas.length - 1];
    if (ultima && ultima.eixo === l.eixo && Math.abs(ultima.fixo - l.fixo) < 0.05 && l.de <= ultima.ate + 0.05) ultima.ate = Math.max(ultima.ate, l.ate);
    else juntas.push({ ...l });
  }
  return juntas;
}

/** Ponto cercado de construção pelos quatro lados: no meio da planta, onde um pilar solto atrapalha o uso. */
export function noMiolo(rets: readonly Ret[], x: number, y: number): boolean {
  return [-1, 1].every((dx) => [-1, 1].every((dy) => rets.some((r) => x + dx * 0.02 > r.x0 && x + dx * 0.02 < r.x1 && y + dy * 0.02 > r.y0 && y + dy * 0.02 < r.y1)));
}

/** Parede de cima com pelo menos isto sem parede embaixo ganha viga de transição. */
const TRECHO_SEM_APOIO = 0.5;

/**
 * Vigas e apoios das paredes do superior sem parede embaixo. Ponta sem apoio prolonga a viga até a parede, viga que
 * cruza ou canto/contorno do pavimento de baixo; só cria pilar novo quando não há apoio existente no caminho.
 */
export function vigasDeTransicaoAbstratas(
  baixo: { trechos: readonly Trecho[]; rets: readonly Ret[] },
  cima: readonly Trecho[],
): { linhas: LinhaDeViga[]; apoios: { x: number; y: number }[] } {
  const paredes = baixo.trechos.filter((t) => t.tipo !== 'aberta');
  const todos = baixo.rets;
  const linhas = linhasDe(cima.filter((t) => t.tipo !== 'aberta' && metrosSemApoio(t, baixo.trechos) >= TRECHO_SEM_APOIO));
  const ponto = (l: LinhaDeViga, v: number): { x: number; y: number } => (l.eixo === 'x' ? { x: v, y: l.fixo } : { x: l.fixo, y: v });
  const naParede = (q: { x: number; y: number }): boolean =>
    paredes.some((p) => q.x >= Math.min(p.a.x, p.b.x) - 0.1 && q.x <= Math.max(p.a.x, p.b.x) + 0.1 && q.y >= Math.min(p.a.y, p.b.y) - 0.1 && q.y <= Math.max(p.a.y, p.b.y) + 0.1);
  const ehCanto = (q: { x: number; y: number }): boolean => todos.some((r) => [r.x0, r.x1].some((x) => Math.abs(x - q.x) < 0.05) && [r.y0, r.y1].some((y) => Math.abs(y - q.y) < 0.05));
  // Apoio em viga só vale no meio do vão dela: duas pontas que se encontram num canto não seguram nada.
  const emViga = (l: LinhaDeViga, v: number): boolean =>
    linhas.some((o) => o.eixo !== l.eixo && Math.abs(o.fixo - v) < 0.05 && l.fixo > o.de + 0.2 && l.fixo < o.ate - 0.2);
  const cotas = (eixo: 'x' | 'y'): number[] => {
    const [p0, p1] = eixo === 'x' ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const);
    return [...todos.flatMap((r) => [r[p0], r[p1]]), ...paredes.flatMap((p) => [p.a[eixo], p.b[eixo]]), ...linhas.filter((o) => o.eixo !== eixo).map((o) => o.fixo)];
  };
  const apoios: { x: number; y: number }[] = [];
  for (const l of linhas) {
    for (const lado of ['de', 'ate'] as const) {
      const sentido = lado === 'de' ? -1 : 1;
      const inicio = l[lado];
      const adiante = [inicio, ...cotas(l.eixo).filter((v) => (v - inicio) * sentido > 0.05).sort((a, b) => (a - b) * sentido)];
      let resolvido = false;
      for (const v of adiante) {
        const q = ponto(l, v);
        if (v === inicio) {
          // Já apoiada onde está: fica. Sem apoio no próprio ponto, a viga segue até a próxima referência (canto ou parede).
          if (naParede(q) || emViga(l, v)) {
            resolvido = true;
            break;
          }
          // Canto do pavimento de baixo (boca da garagem): o pilar fica nele, sem avançar até a saliência da entrada.
          if (ehCanto(q) && !noMiolo(todos, q.x, q.y)) {
            apoios.push(q);
            resolvido = true;
            break;
          }
          continue;
        }
        l[lado] = v;
        if (naParede(q) || emViga(l, v)) {
          resolvido = true;
          break;
        }
        // Pilar novo vai num canto do térreo quando há um adiante: no meio de um pano ele cai na boca da garagem.
        if (!noMiolo(todos, q.x, q.y) && (ehCanto(q) || !adiante.some((w) => (w - v) * sentido > 0.05 && ehCanto(ponto(l, w))))) {
          apoios.push(q);
          resolvido = true;
          break;
        }
      }
      // Sem outra referência no caminho, a ponta fica onde está e apoia num pilar novo se estiver fora do miolo.
      if (!resolvido && l[lado] === inicio) {
        const q = ponto(l, inicio);
        if (!naParede(q) && !emViga(l, inicio) && !noMiolo(todos, q.x, q.y)) apoios.push(q);
      }
    }
  }
  return { linhas, apoios };
}

export interface PilaresDeTransicao {
  total: number;
  naPorta: number;
  /** Pontos de apoio que caem na boca de alguma garagem, bloqueando a entrada. */
  naGaragem: number;
  /** Há garagem com menos de 2,4 m livres por vaga na boca. */
  bloqueiaGaragem: boolean;
}

/** Pilares de transição (parede de cima sobre área aberta): quantos surgem, diante de porta e na boca da garagem. */
export function pilaresDeTransicao(planta: Planta, geometrias: readonly GeometriaPavimento[]): PilaresDeTransicao {
  if (geometrias.length < 2) return { total: 0, naPorta: 0, naGaragem: 0, bloqueiaGaragem: false };
  const [baixo, cima] = [geometrias[0]!, geometrias[1]!];
  const paredes = baixo.trechos.filter((t) => t.tipo !== 'aberta');
  const naParede = (q: { x: number; y: number }): boolean =>
    paredes.some((u) => q.x >= Math.min(u.a.x, u.b.x) - 0.1 && q.x <= Math.max(u.a.x, u.b.x) + 0.1 && q.y >= Math.min(u.a.y, u.b.y) - 0.1 && q.y <= Math.max(u.a.y, u.b.y) + 0.1);
  const pontos = new Map<string, { x: number; y: number }>();
  // Endpoints das paredes do superior sem apoio: dentro ou fora da planta, todos contam.
  for (const t of cima.trechos) {
    if (t.tipo === 'aberta' || metrosSemApoio(t, baixo.trechos) < 0.5) continue;
    for (const q of [t.a, t.b]) {
      if (!naParede(q)) pontos.set(`${q.x.toFixed(1)},${q.y.toFixed(1)}`, q);
    }
  }
  const unicos = [...pontos.values()];
  const portas = baixo.portas.map((d) => {
    const deitado = Math.abs(d.trecho.a.y - d.trecho.b.y) < 1e-6;
    return deitado ? { x: d.trecho.a.x + d.posicao, y: d.trecho.a.y } : { x: d.trecho.a.x, y: d.trecho.a.y + d.posicao };
  });
  const naPorta = unicos.filter((q) => portas.some((d) => Math.hypot(d.x - q.x, d.y - q.y) < 1.3)).length;
  // Viga horizontal no encontro leva o apoio para o canto da garagem em vez de deixar um pilar no meio da boca.
  const sustentadoNaHorizontal = (q: { x: number; y: number }): boolean =>
    cima.trechos.some(
      (t) =>
        t.tipo !== 'aberta' &&
        Math.abs(t.a.y - t.b.y) < 1e-6 &&
        Math.abs(t.a.y - q.y) < 0.05 &&
        q.x >= Math.min(t.a.x, t.b.x) - 0.05 &&
        q.x <= Math.max(t.a.x, t.b.x) + 0.05 &&
        metrosSemApoio(t, baixo.trechos) >= 0.5,
    );
  let naGaragem = 0;
  let bloqueiaGaragem = false;
  for (const g of planta.pavimentos[0]!.comodos.filter((c) => c.uso === 'garagem')) {
    const x0 = Math.min(...g.rets.map((r) => r.x0));
    const x1 = Math.max(...g.rets.map((r) => r.x1));
    const yF = Math.min(...g.rets.map((r) => r.y0));
    const naBoca = unicos.filter(
      (q) => !sustentadoNaHorizontal(q) && q.x >= x0 - 0.15 && q.x <= x1 + 0.15 && q.y >= yF - 1.2 && q.y <= yF + 0.45,
    );
    const ini = x0 + 0.15;
    const fim = x1 - 0.15;
    naGaragem += naBoca.filter((q) => q.x + 0.15 > ini + 1e-6 && q.x - 0.15 < fim - 1e-6).length;
    let intervalos: [number, number][] = fim > ini ? [[ini, fim]] : [];
    for (const q of naBoca) {
      const a = Math.max(ini, q.x - 0.15);
      const b = Math.min(fim, q.x + 0.15);
      if (b <= a) continue;
      intervalos = intervalos.flatMap(([p, r]): [number, number][] => {
        if (b <= p || a >= r) return [[p, r]];
        const partes: [number, number][] = [[p, Math.min(r, a)], [Math.max(p, b), r]];
        return partes.filter(([u, v]) => v - u > 1e-6);
      });
    }
    const espacos = /2 vagas/i.test(g.nome) || x1 - x0 >= 4.8 ? 2 : 1;
    const capacidade = intervalos.reduce((s, [a, b]) => s + Math.floor((b - a + 1e-6) / 2.4), 0);
    if (capacidade < espacos) bloqueiaGaragem = true;
  }
  return { total: unicos.length, naPorta, naGaragem, bloqueiaGaragem };
}

/** Quantas portas de quarto ou banho ficam na linha de visão de quem abre a porta de entrada. */
export function portasVistasDaEntrada(planta: Planta, g: GeometriaPavimento): number {
  const usoDe = new Map(planta.pavimentos[0]!.comodos.map((c) => [c.chave, c.uso] as const));
  const centro = (d: PortaNoTrecho) => {
    const deitado = Math.abs(d.trecho.a.y - d.trecho.b.y) < 1e-6;
    return deitado ? { x: d.trecho.a.x + d.posicao, y: d.trecho.a.y, deitado } : { x: d.trecho.a.x, y: d.trecho.a.y + d.posicao, deitado };
  };
  const entrada = g.portas.find((d) => d.tipo === 'entrada' && (d.destino === 'sala' || d.destino === 'hall'));
  if (!entrada) return 0;
  const e = centro(entrada);
  const sala = planta.pavimentos[0]!.comodos.find((c) => c.chave === entrada.destino)!;
  const dentro = (x: number, y: number): boolean => sala.rets.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);
  const n = e.deitado ? { x: 0, y: dentro(e.x, e.y + 0.3) ? 1 : -1 } : { x: dentro(e.x + 0.3, e.y) ? 1 : -1, y: 0 };
  const meia = entrada.largura / 2 + 0.3;
  return g.portas.filter((d) => {
    const uso = [usoDe.get(d.destino), usoDe.get(d.trecho.entre[0]), usoDe.get(d.trecho.entre[1])];
    if (d === entrada || !uso.some((u) => u === 'quarto' || u === 'banho' || u === 'lavabo')) return false;
    const q = centro(d);
    const adiante = (q.x - e.x) * n.x + (q.y - e.y) * n.y;
    const desvio = Math.abs((q.x - e.x) * n.y - (q.y - e.y) * n.x);
    return adiante > 0.5 && desvio < meia;
  }).length;
}

/** Pontos que uma planta reprovada perde na escolha: nenhuma vantagem de desempate a põe na frente de uma aprovada. */
const REPROVADA_NA_ESCOLHA = 10;

/** Área coberta aberta além disto é obra sem uso: pesa na escolha. */
const ABERTA_FOLGADA = 25;

/** A suíte principal é a maior: se outra saiu com mais área, as duas trocam de nome (com banho e closet). */
function batizarSuites(planta: Planta): void {
  const comodos = planta.pavimentos.flatMap((pav) => pav.comodos);
  const suites = comodos.filter((c) => c.uso === 'quarto' && c.suite);
  const mestre = suites.find((c) => c.nome.includes('(Master)'));
  if (!mestre) return;
  const maior = suites.reduce((a, b) => (areaComodo(b) > areaComodo(a) + 0.3 ? b : a), mestre);
  if (maior === mestre) return;
  const [i, j] = [mestre.nome, maior.nome].map((n) => n.match(/\d+/)?.[0] ?? '');
  for (const dona of [mestre, maior]) {
    const [de, para] = dona === mestre ? [i, j] : [j, i];
    for (const c of comodos) if (c.chave === `banho_${dona.chave}` || c.chave === `closet_${dona.chave}`) c.nome = c.nome.replace(de!, para!);
  }
  [mestre.nome, maior.nome] = [maior.nome, mestre.nome];
}

export function avaliar(planta: Planta, p: Programa, pedido: PedidoNota): Solucao | null {
  alinhar(planta); batizarSuites(planta);
  // O envelope é a conferência barata: vem antes da geometria.
  const caixa = caixaDe(planta.pavimentos.flatMap((pav) => pav.comodos));
  const largura = caixa.x1 - caixa.x0, profundidade = caixa.y1 - caixa.y0;
  if (largura > p.larguraMax + 1e-4 || profundidade > p.profundidadeMax + 1e-4) return null;
  const geometrias: GeometriaPavimento[] = [];
  for (const pav of planta.pavimentos) {
    if (pav.comodos.some((c) => c.rets.length === 0 || (c.uso !== 'varanda' && !contiguo(c.rets)))) return null;
    let g = geometriaDe(pav, planta.escada?.vao);
    if (g.falhas.length > 0) return null;
    // Entrada que mostra porta de quarto ou banho: tenta a porta mais para um lado da parede.
    if (geometrias.length === 0 && portasVistasDaEntrada(planta, g) > 0) {
      const porta = pav.ligacoes.find((l) => l.tipo === 'entrada' && l.a === 'sala');
      // Porta já presa ao canto fica onde está: a vista pesa na escolha entre as candidatas.
      for (const alinhamento of porta && !porta.alinhamento ? (['inicio', 'fim', 'centro'] as const) : []) {
        const antes = porta!.alinhamento;
        porta!.alinhamento = alinhamento;
        const outra = geometriaDe(pav, planta.escada?.vao);
        if (outra.falhas.length === 0 && portasVistasDaEntrada(planta, outra) === 0) {
          g = outra;
          break;
        }
        porta!.alinhamento = antes;
      }
    }
    geometrias.push(g);
  }
  const areaConstruida = planta.pavimentos.reduce((s, pav) => s + pav.comodos.reduce((t, c) => t + c.rets.reduce((u, r) => u + areaRet(r), 0), 0), 0);
  const transicao = pilaresDeTransicao(planta, geometrias);
  let nota = notaArquitetonica(modeloDaPlanta(planta, geometrias, pedido));
  if (transicao.bloqueiaGaragem) nota = { ...nota, reprovado: true, nota: Math.min(nota.nota, TETO_REPROVADO) };
  // Banheiro de cima fora das áreas molhadas de baixo pede desvio de tubulação pelo forro.
  const semPrumada = banhosSemPrumada(planta);
  // Desempate: sem defeito eliminatório, depois a nota; área e corredor pesam pouco.
  // Reprovar custa um ponto fixo, sem igualar entre si as plantas que reprovam.
  const media = transicao.bloqueiaGaragem ? nota.nota : (nota.semTeto ?? nota.nota);
  let criterio = media - (nota.reprovado ? REPROVADA_NA_ESCOLHA : 0) - nota.medidas.moveisNaoCabem * 0.6 - nota.medidas.semJanela * 0.8 - (10 - nota.itens.luz) * 0.15 + nota.itens.proporcao * 0.04 + nota.itens.circulacao * 0.02 - areaConstruida * 0.004 - nota.medidas.maiorCorredor * 0.02 - semPrumada * 0.35;
  criterio -= lavabosSemJanela(planta) * 0.15;
  criterio -= paredeSemApoio(geometrias) * 0.015;
  criterio -= transicao.naPorta * 0.8 + transicao.total * 0.05 + transicao.naGaragem * 1.5;
  if (portasVistasDaEntrada(planta, geometrias[0]!) > 0) criterio -= 0.5;
  const aberta = planta.pavimentos.flatMap((pav) => pav.comodos.filter((c) => c.uso === 'varanda').flatMap((c) => c.rets)).reduce((s, r) => s + areaRet(r), 0);
  criterio -= Math.max(0, aberta - ABERTA_FOLGADA) * 0.012;
  // A suíte principal é o maior quarto da casa.
  const quartos = planta.pavimentos.flatMap((pav) => pav.comodos.filter((c) => c.uso === 'quarto'));
  const mestre = quartos.find((c) => c.suite && c.nome.includes('Master')) ?? quartos.find((c) => c.suite);
  if (mestre) criterio -= Math.max(0, Math.max(...quartos.map(areaComodo)) - areaComodo(mestre)) * 0.25;
  // Casa comprida em lote largo é um trem: longe da rua, com fachada curta.
  if (largura < p.larguraMax - 1) criterio -= Math.max(0, profundidade / largura - 1.6) * 0.8;
  if (p.larguraFixa) criterio -= (p.larguraMax - largura) * 0.3;
  // Os defeitos que só dependem das paredes já pesam aqui, para as finalistas não virem todas com eles.
  criterio -= banhosNaFrente(planta, geometrias).reduce((s, c) => s + pesoDoBanhoNaFrente(c), 0) + Math.min(1.5, dentes(planta) * 0.45);
  criterio -= pesoDasExigenciasDeParede(planta);
  // Piso de área dos cômodos pedidos: quarto e suíte encolhidos não ganham a escolha.
  const abaixoDoPiso = planta.pavimentos.flatMap((pav) => pav.comodos).reduce((s, c) => s + Math.max(0, (c.uso === 'quarto' ? (c.suite ? 12.8 : 10.9) : c.uso === 'cozinha' ? 9.0 : 0) - areaComodo(c)), 0);
  if (abaixoDoPiso > 0) criterio -= abaixoDoPiso * 1.5 + 1.5;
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

/** Plantas que chegam a receber móveis e janelas antes da escolha. */
const FINALISTAS = 16;

/** Mobília, abre as janelas no que sobrou das paredes e refaz a nota com elas. */
export function finalizar(s: Solucao, p: Programa, pedido: PedidoNota): Solucao {
  const mobilia = mobiliarPlanta(s.planta, s.geometrias, p);
  const janelas: JanelaPosta[][] = [];
  let cego = 0;
  s.planta.pavimentos.forEach((pav, i) => {
    const js = comporJanelas(pav, s.geometrias[i]!, mobilia.moveis[i]!, s.planta.escada?.vao, janelas[i - 1] ?? []);
    janelas.push(js);
    cego += panosCegos(s.geometrias[i]!, js, new Map(pav.comodos.map((c) => [c.chave, c.uso] as const)));
  });
  const geometrias = s.geometrias.map((g, i) => ({ ...g, janelas: janelas[i]! }));
  const transicao = pilaresDeTransicao(s.planta, s.geometrias);
  let nota = notaArquitetonica(modeloDaPlanta(s.planta, geometrias, pedido));
  if (transicao.bloqueiaGaragem) nota = { ...nota, reprovado: true, nota: Math.min(nota.nota, TETO_REPROVADO) };
  const media = transicao.bloqueiaGaragem ? nota.nota : (nota.semTeto ?? nota.nota);
  const antes = s.nota.semTeto ?? s.nota.nota;
  const criterio = s.criterio + (media - antes) - (nota.reprovado && !s.nota.reprovado ? REPROVADA_NA_ESCOLHA : 0) - (nota.medidas.semJanela - s.nota.medidas.semJanela) * 0.8 - mobilia.perda - cego * 0.25;
  const pronta = { ...s, geometrias, nota, moveis: mobilia.moveis, faltas: mobilia.faltas };
  const defeitos = defeitosDaPlanta(pronta, p);
  // Banho na frente e dente já foram descontados na primeira passada.
  const novos = defeitos.filter((d) => !['banho.na_frente', 'volume.dente', 'circulacao.teto', 'suite.banho_menor'].includes(d.regra));
  return { ...pronta, defeitos, criterio: criterio - pesoDosDefeitos(novos) };
}

/** Nota a partir da qual uma composição dispensa as demais tipologias. */
const NOTA_DA_COMPOSICAO = 8.5;

export function gerarPlantas(p: Programa, quantas = 6): Solucao[] {
  const pedido = pedidoDe(p);
  const porForma = new Map<string, Solucao>();
  const avaliarTodas = (lista: readonly Planta[], teto: number): void => {
    for (const planta of amostrar(lista, teto)) {
      const s = avaliar(planta, p, pedido);
      if (!s) continue;
      const id = forma(s);
      const atual = porForma.get(id);
      if (!atual || s.criterio > atual.criterio) porForma.set(id, s);
    }
  };
  avaliarTodas([...composicoes(p)], MAX_AVALIADAS);
  if (![...porForma.values()].some((s) => !s.nota.reprovado && s.nota.nota >= NOTA_DA_COMPOSICAO)) avaliarTodas([...candidatas(p)], MAX_AVALIADAS);
  // Planta reprovada só entra quando não há outra: nenhuma soma de preferências passa isso.
  const melhorPrimeiro = (a: Solucao, b: Solucao): number => Number(a.nota.reprovado === true) - Number(b.nota.reprovado === true) || b.criterio - a.criterio;
  const ordem = [...porForma.values()].sort(melhorPrimeiro);
  return ordem
    .slice(0, Math.max(quantas, FINALISTAS))
    .map((s) => finalizar({ ...s, planta: nomearSuiteMaster(s.planta) }, p, pedido))
    .sort(melhorPrimeiro)
    .slice(0, quantas);
}
