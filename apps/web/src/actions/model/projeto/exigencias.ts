/**
 * Exigências de uma casa bem resolvida, medidas na planta pronta: serviço com janela, ambientes de apoio com luz,
 * nada diante de porta ou janela, circulação com teto de área, banho da suíte nunca menor que o social e frente de rua
 * com aberturas, sem banho nem quarto quando há alternativa. Valem para qualquer programa; o peso é alto para a
 * escolha só ficar com uma planta que as quebre quando não houver outra.
 */

import type { GeometriaPavimento, JanelaNoTrecho, Trecho } from './geometria.ts';
import { tapaJanela } from './mobilia/alturas.ts';
import { caixaDoMovel, cruza, type Movel } from './mobilia/espaco.ts';
import { dianteDaPeca } from './mobilia/molhados.ts';
import { areaComodo, type Comodo, type Planta, type Ret } from './tipos.ts';
import type { Defeito, PlantaMedivel } from './medidas.ts';

/** Teto de um hall ou corredor e da soma deles num pavimento (m²), fora a caixa da escada. */ // units-ok: comentário do código, não é texto de interface
export const TETO_DO_HALL = 8;
export const TETO_DA_CIRCULACAO = 11;
/** Corredor comprido a partir do qual falta luz própria (m). */
const CORREDOR_LONGO = 4;
/** Parte mínima da parede de rua ocupada por portas e janelas. */
const ABERTURA_NA_FRENTE = 0.28;
/** Faixa diante da janela em que um móvel a tapa, do eixo da parede para cada lado (m). */
const FAIXA_DA_JANELA = 0.4;
/** Passo livre diante da porta, do eixo da parede para cada lado (m). */
const PASSO_DA_PORTA = 0.55;

const deitado = (t: Trecho): boolean => Math.abs(t.a.y - t.b.y) < 1e-6;

/** Retângulo diante de um vão: `meia` para cada lado da parede. */
function diante(t: Trecho, posicao: number, largura: number, meia: number): Ret {
  const c = (deitado(t) ? t.a.x : t.a.y) + posicao;
  return deitado(t)
    ? { x0: c - largura / 2, x1: c + largura / 2, y0: t.a.y - meia, y1: t.a.y + meia }
    : { y0: c - largura / 2, y1: c + largura / 2, x0: t.a.x - meia, x1: t.a.x + meia };
}

export function moveisNaJanela(janelas: readonly JanelaNoTrecho[], moveis: readonly Movel[]): Movel[] {
  return moveis.filter((m) => tapaJanela(m) && janelas.some((j) => cruza(caixaDoMovel(m), diante(j.trecho, j.posicao, j.largura, FAIXA_DA_JANELA), 0.06)));
}

export function moveisNaPorta(g: Pick<GeometriaPavimento, 'portas'>, moveis: readonly Movel[]): Movel[] {
  return moveis.filter((m) => !m.solto && g.portas.some((d) => cruza(caixaDoMovel(m), diante(d.trecho, d.posicao, d.largura, PASSO_DA_PORTA), 0.06)));
}

const abertos = (comodos: readonly Comodo[]): Set<string> => new Set(comodos.filter((c) => c.uso === 'varanda').map((c) => c.chave));

/** O cômodo tem janela para o céu ou para a varanda (garagem não conta). */
function temJanela(g: GeometriaPavimento, c: Comodo, varandas: ReadonlySet<string>): boolean {
  return g.janelas.some((j) => {
    if (j.ambiente !== c.chave) return false;
    const fora = j.trecho.entre[0] === c.chave ? j.trecho.entre[1] : j.trecho.entre[0];
    return fora === 'exterior' || varandas.has(fora);
  });
}

/** Paredes de rua do pavimento: comprimento total e quanto dele é porta ou janela. */
export function frenteDeRua(planta: Planta, g: GeometriaPavimento, i: number): { parede: number; vaos: number; comodos: Set<string> } {
  const comodos = planta.pavimentos[i]!.comodos;
  const usoDe = new Map(comodos.map((c) => [c.chave, c.uso] as const));
  const rua = Math.min(...comodos.filter((c) => c.uso !== 'varanda' && c.uso !== 'garagem').flatMap((c) => c.rets.map((r) => r.y0)));
  let parede = 0;
  let vaos = 0;
  const donos = new Set<string>();
  for (const t of g.trechos) {
    if (t.tipo !== 'externa' || !deitado(t) || Math.abs(t.a.y - rua) > 1.9) continue;
    const [sul, dentro] = t.entre;
    if (sul !== 'exterior' && usoDe.get(sul) !== 'varanda') continue;
    const uso = usoDe.get(dentro);
    if (uso === undefined || uso === 'varanda' || uso === 'garagem') continue;
    donos.add(dentro);
    parede += t.b.x - t.a.x;
    vaos += [...g.janelas, ...g.portas].filter((v) => v.trecho.chave === t.chave).reduce((s, v) => s + v.largura, 0);
  }
  return { parede, vaos, comodos: donos };
}

/** Armário com menos de 0,6 m livres diante das portas. */
export function armariosObstruidos(moveis: readonly Movel[]): Movel[] {
  const noChao = moveis.filter((m) => !m.solto || m.familia.startsWith('fam_cadeira'));
  return moveis.filter((a) => a.familia === 'fam_guarda_roupa_conjunto' && noChao.some((m) => m !== a && m.ambiente === a.ambiente && cruza(caixaDoMovel(m), dianteDaPeca(a, FRENTE_DO_ARMARIO), 0.02)));
}

const FRENTE_DO_ARMARIO = 0.58;

export function exigencias(s: PlantaMedivel, pedido: { semServico?: boolean } = {}): Defeito[] {
  const out: Defeito[] = [];
  const por = (regra: string, peso: number, detalhe: string): void => {
    out.push({ regra, peso, detalhe });
  };
  const todos = s.planta.pavimentos.flatMap((pav) => pav.comodos);
  if (!pedido.semServico && !todos.some((c) => c.uso === 'servico')) por('servico.ausente', 3, 'sem área de serviço');

  s.planta.pavimentos.forEach((pav, i) => {
    const g = s.geometrias[i]!;
    const moveis = s.moveis?.[i] ?? [];
    const varandas = abertos(pav.comodos);
    const nome = new Map(pav.comodos.map((c) => [c.chave, c.nome] as const));
    for (const c of pav.comodos) {
      if (c.uso === 'servico' && !temJanela(g, c, varandas)) por('servico.sem_janela', 2, c.nome);
      if (c.uso === 'lavabo' && !temJanela(g, c, varandas)) por('lavabo.sem_janela', 1.2, c.nome);
      if (c.uso === 'circulacao') {
        const comprido = c.rets.some((r) => Math.max(r.x1 - r.x0, r.y1 - r.y0) >= CORREDOR_LONGO);
        const claro = temJanela(g, c, varandas) || pav.ligacoes.some((l) => l.tipo === 'aberta' && (l.a === c.chave || l.b === c.chave));
        if (comprido && !claro) por('corredor.sem_luz', 0.8, c.nome);
      }
    }
    for (const m of moveisNaJanela(g.janelas, moveis)) por('movel.na_janela', 1.2, `${nome.get(m.ambiente)}: ${m.familia}`);
    for (const m of armariosObstruidos(moveis)) por('movel.armario_obstruido', 1.5, `${nome.get(m.ambiente)}`);
    for (const m of moveisNaPorta(g, moveis)) por('movel.na_porta', 2, `${nome.get(m.ambiente)}: ${m.familia}`);

    const circ = circulacaoDe(s.planta, i);
    if (circ.alem > 0.3) por('circulacao.teto', pesoDaCirculacao(circ.alem), `${circ.soma.toFixed(1)} m² de circulação (maior ${circ.maior.toFixed(1)})`); // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação

    const frente = frenteDeRua(s.planta, g, i);
    for (const c of pav.comodos) if (c.uso === 'quarto' && frente.comodos.has(c.chave)) por('quarto.na_frente', 0.2, c.nome);
    if (i === 0 && s.moveis && frente.parede > 2 && frente.vaos / frente.parede < ABERTURA_NA_FRENTE) {
      por('fachada.vazia', 0.8, `${frente.vaos.toFixed(1)} m de vãos em ${frente.parede.toFixed(1)} m de frente`); // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação
    }
  });
  for (const d of banhoDaSuiteMenor(s.planta)) por('suite.banho_menor', PESO_DO_BANHO_MENOR, d);
  return out;
}

/** Banho de suíte menor que um banho social da mesma casa. */
export function banhoDaSuiteMenor(planta: Planta): string[] {
  const banhos = planta.pavimentos.flatMap((pav) => pav.comodos.filter((c) => c.uso === 'banho'));
  const social = Math.max(0, ...banhos.filter((c) => !c.suite).map(areaComodo));
  return banhos.filter((c) => c.suite && areaComodo(c) < social - 0.15).map((c) => `${c.nome} ${areaComodo(c).toFixed(1)} m² < social ${social.toFixed(1)} m²`); // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação
}

const PESO_DO_BANHO_MENOR = 1.2;
const pesoDaCirculacao = (alem: number): number => Math.min(3, 1 + alem * 0.25);

/** Halls e corredores de um pavimento e quanto passam do teto (a caixa da escada dentro do hall não é sobra). */
export function circulacaoDe(planta: Planta, i: number): { soma: number; maior: number; alem: number } {
  const circ = planta.pavimentos[i]!.comodos.filter((c) => c.uso === 'circulacao');
  const vao = planta.escada?.vao;
  const maior = Math.max(0, ...circ.map(areaComodo));
  const soma = circ.reduce((t, c) => t + areaComodo(c), 0);
  const escada = vao && circ.some((c) => c.rets.some((r) => cruza(r, vao, 0.05))) ? (vao.x1 - vao.x0) * (vao.y1 - vao.y0) : 0;
  return { soma, maior, alem: Math.max(maior - TETO_DO_HALL, soma - TETO_DA_CIRCULACAO, 0) - escada };
}

/** Peso das exigências não atendidas na planta pronta (quarto na frente é só preferência). */
export const pesoDasExigencias = (ds: readonly Defeito[]): number => ds.reduce((t, d) => (d.regra === 'quarto.na_frente' ? t : t + d.peso), 0);

/** As exigências que já se medem só pelas paredes: pesam antes de mobiliar, para as finalistas não as quebrarem. */
export function pesoDasExigenciasDeParede(planta: Planta): number {
  const circ = planta.pavimentos.reduce((t, _, i) => {
    const c = circulacaoDe(planta, i);
    return t + (c.alem > 0.3 ? pesoDaCirculacao(c.alem) : 0);
  }, 0);
  return circ + banhoDaSuiteMenor(planta).length * PESO_DO_BANHO_MENOR;
}
