import type { Vec2 } from '@hestia/geom';
import { resolverFamilia } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { planejarCopia, planejarTransformacao } from './mepConjunto.ts';
import { bloqueio, planoVazio, type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { trechoDoProjeto, type TrechoAlvo } from './tuboTrecho.ts';

/*
 * Deslocar e Paralelo sobre tubo e eletroduto (ficha F6a, PARTE 2). O conjunto (a seleção, se o trecho base está nela; senão só o
 * trecho) é deslocado ou COPIADO de lado, perpendicular ao eixo do trecho base. A distância é medida face a face (padrão, como
 * a parede: entre as superfícies externas, `De` do catálogo) ou de centro a centro (`offsetFrom` = 'axis'). A cópia leva as ligações
 * internas do conjunto; as pontas para fora ficam abertas, com aviso.
 */

export type MedidaParalelo = 'face' | 'eixo';

/** Diâmetro externo (mm) do trecho pelo catálogo da família; o DN se a família não informa `De`. */
export function diametroExterno(p: Project, t: TrechoAlvo): number {
  const f = p.componentFamilies?.[t.tubo.c.familyId];
  const de = f ? resolverFamilia(f, { valores: { DN: t.tubo.dn, L: 1000 } }).env.De : undefined;
  return typeof de === 'number' && de > 0 ? de : t.tubo.dn;
}

const plano2 = (t: TrechoAlvo): number => Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);

/** Normal unitária (esquerda de a→b) do trecho em planta; `null` se vertical. */
export function normalDoTrecho(t: TrechoAlvo): Vec2 | null {
  const h = plano2(t);
  return h < 1e-3 ? null : { x: -(t.b[1] - t.a[1]) / h, y: (t.b[0] - t.a[0]) / h };
}

/** Distância de centro a centro (m, com sinal: + à esquerda de a→b) do cursor `at` ao eixo do trecho. */
export function distanciaDoCursor(t: TrechoAlvo, at: Vec2): number {
  const n = normalDoTrecho(t);
  return n ? (at.x - t.a[0]) * n.x + (at.y - t.a[1]) * n.y : 0;
}

/** Distância de centro a centro (m) para a medida `valor` (m) pedida pela pessoa. */
export const centroACentro = (p: Project, t: TrechoAlvo, valor: number, medida: MedidaParalelo): number => (medida === 'face' ? valor + diametroExterno(p, t) / 1000 : valor);

/** Quanto o cursor (centro a centro, em módulo) vale na medida da pessoa; negativo = dentro do trecho base. */
export const medidaDoCursor = (p: Project, t: TrechoAlvo, centro: number, medida: MedidaParalelo): number => (medida === 'face' ? centro - diametroExterno(p, t) / 1000 : centro);

export interface PedidoParalelo {
  base: Id;
  /** Lado: +1 à esquerda de a→b, -1 à direita. */
  lado: 1 | -1;
  /** Distância centro a centro (m), positiva. */
  centro: number;
  copiar: boolean;
  conjunto?: readonly Id[];
  solta?: boolean;
}

/** Plano de deslocar (ou copiar) o conjunto de lado: `PlanoTrecho` com os comandos, as ligações acompanhando e o aviso das pontas abertas da cópia. */
export function planejarParalelo(p: Project, q: PedidoParalelo): PlanoTrecho {
  const T = trechoDoProjeto(p, q.base);
  if (!T) return planoVazio();
  const n = normalDoTrecho(T);
  if (!n) return bloqueio('O trecho é vertical: o deslocamento lateral em planta não se aplica.', 'Sugestão: use Mover com o campo de cota.', T.a, T.b);
  if (q.centro < 1e-4) return bloqueio('A distância precisa ser maior que zero.', null, T.a, T.b);
  const ids = q.conjunto && q.conjunto.includes(T.id) ? q.conjunto : [T.id];
  const d = { x: n.x * q.lado * q.centro, y: n.y * q.lado * q.centro };
  const plano = q.copiar ? planejarCopia(p, ids, { kind: 'translate', d }) : planejarTransformacao(p, ids, { kind: 'translate', d }, 0, { solta: q.solta });
  if (plano.bloqueado !== undefined) return plano;
  return { ...plano, fantasmas: [{ a: [T.a[0] + d.x, T.a[1] + d.y, T.a[2]], b: [T.b[0] + d.x, T.b[1] + d.y, T.b[2]], dn: T.tubo.dn }] };
}
