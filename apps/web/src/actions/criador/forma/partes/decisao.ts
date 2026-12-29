/** Quando uma troca vale: a soma das partes sobe e nenhuma parte, em foto nenhuma, fica estragada. */

import { nomeBase } from './cobertura.ts';
import { pioraDeForma, type Forma } from './forma.ts';

/** Coincidência e forma por "vista|parte" (só o que se mede: vista confiável). */
export type Placar = Map<string, { coincidencia: number; forma?: Forma }>;

export const media = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0) / (v.length || 1);
/** Todas as medidas da peça: a mesma peça com nome de lado ("farol", "farol do lado") conta junta. */
export const daParte = (p: Placar, nome: string): number[] => [...p].filter(([k]) => nomeBase(k.split('|')[1]!) === nome).map(([, v]) => v.coincidencia);
/** A média de cada parte nas vistas que a medem. */
const porParte = (p: Placar): Map<string, number> => new Map([...new Set([...p.keys()].map((k) => nomeBase(k.split('|')[1]!)))].map((n) => [n, media(daParte(p, n))]));

/** Uma parte pode ceder um pouco: até 3 pontos, ou o que for, desde que continue boa e não caia mais de 10. */
const PISO = 85;
const caiu = (antes: number, depois: number): boolean => depois < antes - 3 && !(depois >= PISO && depois >= antes - 10);

/** O que esta vista e parte perdeu em relação ao começo, em palavras; nulo se nada que barre. */
export function perda(inicio: Placar, depois: Placar, chave: string): string | null {
  const [a, d] = [inicio.get(chave)!, depois.get(chave)];
  const [vista, parte] = chave.split('|');
  if (caiu(a.coincidencia, d?.coincidencia ?? 0)) return `${parte} em ${vista} ${Math.round(a.coincidencia)}→${Math.round(d?.coincidencia ?? 0)}`;
  const forma = a.forma && d?.forma ? pioraDeForma(a.forma, d.forma) : null;
  return forma ? `${parte} em ${vista}: ${forma}` : null;
}

/**
 * A parte sobe ao menos 2 pontos na média; a soma das médias de todas também; e nenhuma vista e parte passa do piso nem
 * fica deformada (contra `inicio`, o móvel antes de qualquer troca, para as perdas não se somarem). Nulo = aceita.
 */
export function recusa(inicio: Placar, antes: Placar, depois: Placar, nome: string): string | null {
  const [a, d] = [porParte(antes), porParte(depois)];
  const ganho = (d.get(nome) ?? 0) - (a.get(nome) ?? 0);
  if (ganho < 2) return `o traçado desta vista não melhora a soma das vistas (${ganho >= 0 ? '+' : ''}${Math.round(ganho)} pontos)`;
  const soma = [...a].reduce((s, [n, v]) => s + (d.get(n) ?? 0) - v, 0);
  const ruins = [...inicio.keys()].flatMap((k) => perda(inicio, depois, k) ?? []);
  if (ruins.length) return `melhora ${Math.round(ganho)} pontos, mas piora ${ruins.slice(0, 3).join(', ')}`;
  return soma < 2 ? `melhora ${Math.round(ganho)} pontos, mas a soma das partes não sobe (${Math.round(soma)})` : null;
}
