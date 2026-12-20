import type { Vec2 } from '@hestia/geom';
import { centroDaPeca } from '@hestia/engine';
import { isComponent, type Id, type Project } from '@hestia/model';
import { planejarTransformacao } from './mepConjunto.ts';
import { bloqueio, planejarPonta, planoVazio, type PlanoTrecho, type V3 } from './tuboPegadoresPlano.ts';
import { pegadaDoEixo, trechoDoProjeto, type TrechoAlvo } from './tuboTrecho.ts';
import { fimMaisPerto } from './tuboUnir.ts';

/*
 * Alinhar sobre tubo e eletroduto (ficha F6a, PARTE 2). Referência (primeiro clique): outro tubo, uma peça, uma linha de parede ou o
 * nível digitado. Alvo (segundo clique): o trecho a mover; com ele selecionado, a seleção inteira anda junto.
 * - 'cota': o trecho (ou a seleção) sobe/desce até a cota da referência; as ligações acompanham pelo planejador da F4.
 * - 'eixo': o trecho anda de lado, em planta, até o eixo ficar sobre a referência (eixos paralelos).
 * - 'ponta': só a PONTA mais perto do clique vai à cota da referência (o trecho inclina; a conexão da ponta vem junto).
 */

export type RefAlinha =
  | { tipo: 'tubo'; id: Id }
  | { tipo: 'peca'; id: Id }
  | { tipo: 'linha'; p: Vec2; d: Vec2 }
  | { tipo: 'nivel'; z: number };

export type ModoAlinha = 'cota' | 'eixo' | 'ponta';

export const NOME_DO_MODO: Readonly<Record<ModoAlinha, string>> = { cota: 'cota do trecho', eixo: 'eixo em planta', ponta: 'cota da ponta' };

const TOL = 0.0005;
const TOL_ANGULO = 0.0087;

const cotaEm = (t: TrechoAlvo, s: number): number => t.a[2] + s * (t.b[2] - t.a[2]);
const h2 = (t: TrechoAlvo): number => Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);

/** Modo que vale por padrão para a referência (linha de parede só alinha o eixo). */
export const modoPadrao = (ref: RefAlinha): ModoAlinha => (ref.tipo === 'linha' ? 'eixo' : 'cota');

function cotaDaReferencia(p: Project, ref: RefAlinha, perto: Vec2): number | null {
  if (ref.tipo === 'nivel') return ref.z;
  if (ref.tipo === 'peca') {
    const c = p.elements[ref.id];
    return isComponent(c) ? centroDaPeca(p, c)[2] : null;
  }
  if (ref.tipo === 'tubo') {
    const t = trechoDoProjeto(p, ref.id);
    return t ? cotaEm(t, pegadaDoEixo(t, perto).s) : null;
  }
  return null;
}

/** Linha de referência em planta (ponto e direção); a peça vira a reta de mesma direção do alvo que passa por ela. */
function linhaDaReferencia(p: Project, ref: RefAlinha, dir: Vec2): { p: Vec2; d: Vec2 } | null {
  if (ref.tipo === 'linha') return { p: ref.p, d: ref.d };
  if (ref.tipo === 'tubo') {
    const t = trechoDoProjeto(p, ref.id);
    return t && h2(t) > 1e-3 ? { p: { x: t.a[0], y: t.a[1] }, d: { x: t.b[0] - t.a[0], y: t.b[1] - t.a[1] } } : null;
  }
  if (ref.tipo === 'peca') {
    const c = p.elements[ref.id];
    if (!isComponent(c)) return null;
    const q = centroDaPeca(p, c);
    return { p: { x: q[0], y: q[1] }, d: dir };
  }
  return null;
}

/** Plano de alinhar o trecho `alvo.id` (clique em `alvo.at`) à referência `ref`; `conjunto` são os ids que andam junto (a seleção, se o alvo está nela). */
export function planejarAlinhamento(p: Project, alvo: { id: Id; at: Vec2 }, ref: RefAlinha, modo: ModoAlinha, conjunto?: readonly Id[], solta = false): PlanoTrecho {
  const T = trechoDoProjeto(p, alvo.id);
  if (!T) return planoVazio();
  if ((ref.tipo === 'tubo' || ref.tipo === 'peca') && ref.id === T.id) return planoVazio();
  const ids = conjunto && conjunto.includes(T.id) ? conjunto : [T.id];
  const vermelho = (motivo: string, sug: string | null = null): PlanoTrecho => bloqueio(motivo, sug, T.a, T.b);
  const s = pegadaDoEixo(T, alvo.at).s;
  if (modo === 'cota' || modo === 'ponta') {
    const zRef = cotaDaReferencia(p, ref, alvo.at);
    if (zRef === null) return vermelho('Esta referência não tem cota: use outro tubo, uma peça ou digite o nível.');
    if (modo === 'cota') {
      const dz = zRef - cotaEm(T, s);
      if (Math.abs(dz) < TOL) return planoVazio({ nota: 'O trecho já está nessa cota.' });
      const plano = planejarTransformacao(p, ids, { kind: 'translate', d: { x: 0, y: 0 } }, dz, { solta });
      return plano.bloqueado === undefined ? { ...plano, fantasmas: [{ a: [T.a[0], T.a[1], T.a[2] + dz], b: [T.b[0], T.b[1], T.b[2] + dz], dn: T.tubo.dn }] } : plano;
    }
    const fim = fimMaisPerto(T, alvo.at);
    const E: V3 = fim === 'a' ? T.a : T.b;
    if (Math.abs(E[2] - zRef) < TOL) return planoVazio({ nota: 'A ponta já está nessa cota.' });
    const pt = planejarPonta(p, T.id, fim, { x: E[0], y: E[1] }, { cota: zRef, solta });
    return pt.bloqueado !== undefined && !pt.sugestao ? { ...pt, sugestao: 'Sugestão: alinhe a cota do trecho inteiro (sem Ctrl) ou desenhe a prumada com a ferramenta Tubo.' } : pt;
  }
  const verticalEmPlanta = h2(T) < 1e-3;
  const cAlvo = p.elements[alvo.id];
  let u: Vec2;
  if (verticalEmPlanta) {
    if (!isComponent(cAlvo)) return vermelho('O trecho é vertical: o alinhamento em planta não se aplica.');
    // Trecho de eixo vertical em planta (eletroduto, calha ou peça apoiada): alinha pelo eixo local X da instância, como no Alinhar de componentes.
    u = { x: Math.cos(cAlvo.rotation), y: Math.sin(cAlvo.rotation) };
  } else {
    u = { x: (T.b[0] - T.a[0]) / h2(T), y: (T.b[1] - T.a[1]) / h2(T) };
  }
  const linha = linhaDaReferencia(p, ref, u);
  if (!linha) return vermelho('Esta referência não tem eixo em planta: use outro tubo, uma peça ou uma parede.');
  const dl = Math.hypot(linha.d.x, linha.d.y);
  if (dl < 1e-9 || Math.abs(u.x * (linha.d.y / dl) - u.y * (linha.d.x / dl)) > TOL_ANGULO) return vermelho('Os eixos não são paralelos em planta: não há como alinhar sem girar o trecho.', 'Sugestão: gire o trecho com Girar ou use Aparar ao canto.');
  const n: Vec2 = { x: -u.y, y: u.x };
  const signed = (linha.p.x - T.a[0]) * n.x + (linha.p.y - T.a[1]) * n.y;
  if (Math.abs(signed) < TOL) return planoVazio({ nota: 'O eixo já está sobre a referência.' });
  const d = { x: n.x * signed, y: n.y * signed };
  const plano = planejarTransformacao(p, ids, { kind: 'translate', d }, 0, { solta });
  return plano.bloqueado === undefined ? { ...plano, fantasmas: [{ a: [T.a[0] + d.x, T.a[1] + d.y, T.a[2]], b: [T.b[0] + d.x, T.b[1] + d.y, T.b[2]], dn: T.tubo.dn }] } : plano;
}
