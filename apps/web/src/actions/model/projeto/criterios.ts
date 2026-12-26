/**
 * Critérios que valem para todos os arranjos: a escolha fica com a planta de menor violação (por peso) antes de
 * comparar notas, e a prova das casas geradas exige que a escolhida não quebre nenhum.
 */

import type { GeometriaPavimento } from './geometria.ts';
import { areaComodo, type Comodo, type PavimentoPlano, type Planta, type Ret } from './tipos.ts';

export interface Violacao {
  criterio: 'entrada' | 'escada' | 'lavabo' | 'suite' | 'closet' | 'varanda';
  peso: number;
  detalhe: string;
}

/**
 * Pisos de área de eixo a eixo (m²). A principal pede cama de casal com armário e circulação folgada; as demais // units-ok: comentário do código, não é texto de interface
 * suítes servem de quarto de filho ou hóspede, com cama, armário e passagem.
 */
export const PISO_DA_SUITE_PRINCIPAL = 12.8;
export const PISO_DAS_SUITES = 10.5;
const CLOSET_MINIMO = 2.3;
const CLOSET_MAXIMO = 6;

const m2 = (v: number): string => `${v.toFixed(1)} m²`; // units-ok: detalhe de diagnóstico lido só pelos testes das casas geradas; não vai para o resultado da ação

/** Sobrado: quem vem da rua chega num hall, nunca direto na sala. */
function entrada(pav: PavimentoPlano): Violacao[] {
  const uso = new Map(pav.comodos.map((c) => [c.chave, c.uso] as const));
  const daRua = (chave: string): boolean => chave === 'exterior' || uso.get(chave) === 'varanda';
  const portas = pav.ligacoes.filter((l) => l.tipo === 'entrada');
  const noHall = portas.some((l) => (uso.get(l.a) === 'circulacao' && daRua(l.b)) || (uso.get(l.b) === 'circulacao' && daRua(l.a)));
  return noHall ? [] : [{ criterio: 'entrada', peso: 3, detalhe: 'a porta de entrada não dá num hall' }];
}

/** A escada tem pelo menos um lado longo encostado em parede. */
function escada(g: GeometriaPavimento, v: Ret): Violacao[] {
  const comprimento = v.y1 - v.y0;
  const coberto = (x: number): number =>
    g.trechos
      .filter((t) => t.tipo !== 'aberta' && Math.abs(t.a.x - x) < 0.05 && Math.abs(t.b.x - x) < 0.05)
      .reduce((s, t) => s + Math.max(0, Math.min(v.y1, Math.max(t.a.y, t.b.y)) - Math.max(v.y0, Math.min(t.a.y, t.b.y))), 0);
  return Math.max(coberto(v.x0), coberto(v.x1)) >= comprimento * 0.6 ? [] : [{ criterio: 'escada', peso: 3, detalhe: 'escada solta, sem parede em nenhum dos lados' }];
}

/** Lavabo com um lado na fachada ou num cômodo de apoio: nunca uma caixa no meio da sala. */
function lavabos(pav: PavimentoPlano): Violacao[] {
  const em = (x: number, y: number): Comodo | undefined => pav.comodos.find((c) => c.rets.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1));
  const ilha = (c: Comodo): boolean =>
    c.rets.every((r) => {
      const meio = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
      const vizinhos = [em(r.x0 - 0.1, meio.y), em(r.x1 + 0.1, meio.y), em(meio.x, r.y0 - 0.1), em(meio.x, r.y1 + 0.1)];
      return vizinhos.every((v) => v !== undefined && (v === c || v.uso === 'sala' || v.uso === 'jantar'));
    });
  return pav.comodos.filter((c) => c.uso === 'lavabo' && ilha(c)).map((c) => ({ criterio: 'lavabo', peso: 2, detalhe: `${c.nome} no meio da sala` }));
}

/** Suíte com área mínima e nenhum quarto maior que a maior suíte (a principal). */
function suites(planta: Planta): Violacao[] {
  const quartos = planta.pavimentos.flatMap((p) => p.comodos.filter((c) => c.uso === 'quarto'));
  const com = quartos.filter((c) => c.suite);
  if (!com.length) return [];
  const principal = com.find((c) => c.nome.includes('Master')) ?? com.reduce((a, b) => (areaComodo(b) > areaComodo(a) ? b : a));
  const piso = (c: Comodo): number => (c === principal ? PISO_DA_SUITE_PRINCIPAL : PISO_DAS_SUITES);
  const out: Violacao[] = com
    .filter((c) => areaComodo(c) < piso(c) - 0.05)
    .map((c) => ({ criterio: 'suite', peso: 3, detalhe: `${c.nome} com ${m2(areaComodo(c))} (mínimo ${m2(piso(c))})` }));
  const maior = quartos.reduce((a, b) => (areaComodo(b) > areaComodo(a) ? b : a));
  if (areaComodo(maior) > areaComodo(principal) + 0.3) out.push({ criterio: 'suite', peso: 3, detalhe: `${maior.nome} (${m2(areaComodo(maior))}) maior que ${principal.nome} (${m2(areaComodo(principal))})` });
  return out;
}

/** No máximo um closet por quarto, proporcional a ele. */
function closets(pav: PavimentoPlano): Violacao[] {
  const out: Violacao[] = [];
  const porChave = new Map(pav.comodos.map((c) => [c.chave, c] as const));
  const donos = new Set<string>();
  for (const c of pav.comodos.filter((q) => q.uso === 'closet')) {
    const dono = pav.ligacoes
      .filter((l) => l.a === c.chave || l.b === c.chave)
      .map((l) => porChave.get(l.a === c.chave ? l.b : l.a))
      .find((q) => q?.uso === 'quarto');
    const area = areaComodo(c);
    if (!dono) continue;
    if (donos.has(dono.chave)) out.push({ criterio: 'closet', peso: 1, detalhe: `${dono.nome} com mais de um closet` });
    donos.add(dono.chave);
    if (area < CLOSET_MINIMO - 0.05 || area > CLOSET_MAXIMO + 0.05 || area >= areaComodo(dono) / 2)
      out.push({ criterio: 'closet', peso: 1, detalhe: `${c.nome} com ${m2(area)} para ${dono.nome} de ${m2(areaComodo(dono))}` });
  }
  return out;
}

/** Varanda de cima: social pela circulação; presa a um quarto só se ele for suíte. */
function varandas(pav: PavimentoPlano): Violacao[] {
  const porChave = new Map(pav.comodos.map((c) => [c.chave, c] as const));
  return pav.comodos
    .filter((c) => c.uso === 'varanda')
    .filter((v) => {
      const lados = pav.ligacoes.filter((l) => l.a === v.chave || l.b === v.chave).flatMap((l) => porChave.get(l.a === v.chave ? l.b : l.a) ?? []);
      return lados.some((c) => c.uso === 'quarto' && !c.suite) && !lados.some((c) => c.uso === 'circulacao' || c.uso === 'sala');
    })
    .map((v) => ({ criterio: 'varanda', peso: 2, detalhe: `${v.nome} só alcançada por um quarto comum` }));
}

export function violacoes(planta: Planta, geometrias: readonly GeometriaPavimento[]): Violacao[] {
  const sobrado = planta.pavimentos.length > 1;
  return [
    ...(sobrado ? entrada(planta.pavimentos[0]!) : []),
    ...(sobrado && planta.escada ? escada(geometrias[0]!, planta.escada.vao) : []),
    ...planta.pavimentos.flatMap(lavabos),
    ...suites(planta),
    ...planta.pavimentos.flatMap(closets),
    ...planta.pavimentos.slice(1).flatMap(varandas),
  ];
}

export const pesoDasViolacoes = (v: readonly Violacao[]): number => v.reduce((s, x) => s + x.peso, 0);

/** A partir deste peso a violação é grave (entrada, escada, suíte); abaixo, é leve (lavabo, closet, varanda). */
export const PESO_GRAVE = 3;
export const pesoGrave = (v: readonly Violacao[]): number => pesoDasViolacoes(v.filter((x) => x.peso >= PESO_GRAVE));
