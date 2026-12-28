/**
 * Fotos de versões diferentes do mesmo objeto (ano, mercado, acabamento) pedem peças diferentes. Quem olha as fotos
 * declara a versão de cada uma e o que muda; a peça que muda segue uma foto só, e as outras não contam para ela.
 */

import { nomeBase } from './cobertura.ts';
import type { Mapa } from './mapa.ts';

export function avisosDeVersao(mapas: readonly (readonly [string, Mapa])[]): string[] {
  if (mapas.length < 2) return [];
  const avisos: string[] = [];
  const sem = mapas.filter(([, m]) => !m.versao).map(([id]) => id);
  if (sem.length) avisos.push(`declare a versão (ano, mercado, acabamento) das fotos ${sem.join(', ')} em criador.mapear: "versao"`);
  const versoes = new Set(mapas.flatMap(([, m]) => (m.versao ? [m.versao] : [])));
  const mudam = new Set(mapas.flatMap(([, m]) => m.divergem ?? []).map(nomeBase));
  if (versoes.size > 1 && mudam.size === 0) avisos.push(`as fotos são de versões diferentes (${[...versoes].join('; ')}): compare as peças e liste em "divergem" as que mudam, deixando cada uma contar em uma foto só`);
  for (const nome of mudam) {
    const contam = mapas.filter(([, m]) => [...m.partes.keys()].some((p) => nomeBase(p) === nome) && !(m.divergem ?? []).map(nomeBase).includes(nome)).map(([id]) => id);
    if (contam.length > 1) avisos.push(`"${nome}" muda entre as versões e ainda conta em ${contam.join(' e ')}: deixe uma foto só`);
    if (contam.length === 0) avisos.push(`"${nome}" muda entre as versões e não conta em foto nenhuma: tire de "divergem" na foto principal`);
  }
  return avisos;
}

/** A parte não conta nesta foto. */
export const foraNaFoto = (mapa: Mapa, parte: string): boolean => (mapa.divergem ?? []).map(nomeBase).includes(nomeBase(parte));
