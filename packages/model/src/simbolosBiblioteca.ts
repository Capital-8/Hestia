import {
  LIMITES_CONJUNTO_SIMBOLOS, chaveDeDesenho, conjuntoPadraoDoPrograma, desenhoPadrao, normalizarDesenho,
  type ConjuntoSimbolos, type DesenhoSimbolo, type VinculoSimbolo,
} from './conjuntosSimbolos.ts';
import type { Id } from './types.ts';
import { normalizarVinculos } from './simbolosVariantes.ts';

/*
 * Biblioteca de símbolos do usuário no conjunto: duplicar um desenho do conjunto padrão, renomear, restaurar o padrão,
 * criar variante da mesma família e vincular/desvincular o desenho a outras famílias ou tipos. Puras sobre o conjunto.
 */

const cloneDesenho = (d: DesenhoSimbolo): DesenhoSimbolo => JSON.parse(JSON.stringify(d)) as DesenhoSimbolo;

function nomeLimpo(nome: string | undefined, id: string): string {
  const n = typeof nome === 'string' ? nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome) : '';
  return n === '' ? id : n;
}

/** Id de desenho livre dentro do conjunto (a partir de uma base). */
export function idDesenhoLivre(c: ConjuntoSimbolos, base: string): string {
  const usados = new Set(Object.values(c.desenhos).map((d) => d.id));
  const limpo = base.trim() === '' ? 'desenho' : base.trim();
  if (!usados.has(limpo)) return limpo;
  let n = 2;
  while (usados.has(`${limpo}_${n}`)) n += 1;
  return `${limpo}_${n}`;
}

/**
 * Duplica o desenho do conjunto padrão para a chave informada (`familiaId` ou `familiaId#variante`), com nome próprio.
 * Variante sem padrão próprio copia o desenho base da família.
 */
export function duplicarSimboloPadrao(c: ConjuntoSimbolos, chave: Id, nome?: string, chaveDestino: Id = chave): ConjuntoSimbolos | null {
  if (Object.keys(c.desenhos).length >= LIMITES_CONJUNTO_SIMBOLOS.desenhos && c.desenhos[chaveDestino] === undefined) return null;
  const padroes = conjuntoPadraoDoPrograma().desenhos;
  const baseFamilia = chave.split('#')[0] ?? chave;
  const padrao = padroes[chave] ?? padroes[baseFamilia];
  if (!padrao) return null;
  const base = cloneDesenho(padrao);
  const id = idDesenhoLivre(c, `${base.id}_usuario`);
  const copia: DesenhoSimbolo = { ...base, id, nome: nomeLimpo(nome ?? base.nome, id) };
  return { ...c, desenhos: { ...c.desenhos, [chaveDestino]: copia } };
}

/** Renomeia o símbolo pelo id do desenho (como na biblioteca); nome vazio é recusado devolvendo o mesmo conjunto. */
export function renomearSimbolo(c: ConjuntoSimbolos, idDesenho: string, nome: string): ConjuntoSimbolos {
  const limpo = typeof nome === 'string' ? nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome) : '';
  if (limpo === '') return c;
  const entrada = Object.entries(c.desenhos).find(([, d]) => d.id === idDesenho);
  if (!entrada) return c;
  return { ...c, desenhos: { ...c.desenhos, [entrada[0]]: { ...entrada[1], nome: limpo } } };
}

/** Restaura o desenho padrão na chave: se o programa tem padrão para ela, copia; senão, remove o desenho do usuário. */
export function restaurarSimboloPadrao(c: ConjuntoSimbolos, chave: Id): ConjuntoSimbolos {
  const padrao = conjuntoPadraoDoPrograma().desenhos[chave];
  if (padrao) {
    const normalizado = normalizarDesenho(cloneDesenho(padrao), chave.replace(/#/g, '_'));
    if (normalizado) return { ...c, desenhos: { ...c.desenhos, [chave]: normalizado } };
  }
  if (c.desenhos[chave] === undefined) return c;
  const desenhos = { ...c.desenhos };
  delete desenhos[chave];
  return { ...c, desenhos };
}

/** Vincula um desenho existente a outra família/tipo (o desenho continua na chave original). */
export function vincularSimbolo(c: ConjuntoSimbolos, chaveOrigem: Id, vinculo: VinculoSimbolo): ConjuntoSimbolos {
  const d = c.desenhos[chaveOrigem];
  if (!d) return c;
  const lista = normalizarVinculos([...(d.vinculos ?? []), vinculo]);
  if (!lista || lista.length === (d.vinculos?.length ?? 0)) return c;
  return { ...c, desenhos: { ...c.desenhos, [chaveOrigem]: { ...d, vinculos: lista } } };
}

/** Remove um vínculo do desenho. */
export function desvincularSimbolo(c: ConjuntoSimbolos, chaveOrigem: Id, familiaId: Id, tipoId?: Id): ConjuntoSimbolos {
  const d = c.desenhos[chaveOrigem];
  if (!d?.vinculos) return c;
  const restantes = d.vinculos.filter((v) => !(v.familiaId === familiaId && (v.tipoId ?? undefined) === (tipoId ?? undefined)));
  if (restantes.length === d.vinculos.length) return c;
  const copia = { ...d };
  if (restantes.length === 0) delete copia.vinculos;
  else copia.vinculos = restantes;
  return { ...c, desenhos: { ...c.desenhos, [chaveOrigem]: copia } };
}

/**
 * Cria a variante `familiaId#variante` copiando o desenho base da família (ou o padrão do programa, ou o exemplo do
 * editor). Situações típicas: teto, parede, piso, emergência, interruptor de 1/2/3 teclas.
 */
export function criarVarianteSimbolo(c: ConjuntoSimbolos, familiaId: Id, variante: string, nome?: string): ConjuntoSimbolos | null {
  const sufixo = variante.trim();
  if (sufixo === '' || sufixo.length > 60) return null;
  const chave = chaveDeDesenho(familiaId, sufixo);
  if (c.desenhos[chave]) return c;
  if (Object.keys(c.desenhos).length >= LIMITES_CONJUNTO_SIMBOLOS.desenhos) return null;
  const fonte = c.desenhos[familiaId] ?? conjuntoPadraoDoPrograma().desenhos[familiaId]
    ?? desenhoPadrao(chave, nome ?? `${familiaId} ${sufixo}`);
  const base = cloneDesenho(fonte);
  const id = idDesenhoLivre(c, `desenho_${familiaId.replace(/#/g, '_')}_${sufixo.replace(/#/g, '_')}`);
  const novo: DesenhoSimbolo = { ...base, id, nome: nomeLimpo(nome ?? `${base.nome} · ${sufixo}`, id) };
  const normalizado = normalizarDesenho(novo, familiaId);
  if (!normalizado) return null;
  return { ...c, desenhos: { ...c.desenhos, [chave]: normalizado } };
}
