import { ligacoesDoComponenteNoMundo, resolverComponente, type RegrasConexao } from '@hestia/engine';
import { isComponent, type Project, type Familia } from '@hestia/model';
import type { PontoTubo } from './tuboGeometria.ts';
import { recuosDoJoelho } from './tuboPrumada.ts';
import { diametroExterno } from './tuboViabilidade.ts';

/*
 * Porta que aponta na vertical (saída do vaso, ralo, aparelho com boca para baixo ou para cima): o tubo tem de sair dela, ou
 * chegar nela, pelo eixo. Quando o trecho pedido entraria de lado (mesma cota da boca), o programa abre a descida (ou a subida)
 * e a curva sozinho, correndo o horizontal numa cota afastada da boca, com o caimento do trecho a partir dela.
 */

/** Componente vertical mínima da direção da porta para ela contar como vertical. */
const VERTICAL = 0.9;
const HORIZONTAL_NULA = 0.001;
/** Folga (m) e afastamento mínimo (m) entre a boca e o trecho horizontal. PROVISÓRIOS, não vêm de catálogo: CONFERIR. */
const FOLGA = 0.02;
const AFASTAMENTO_MINIMO = 0.1;
/** Folga (m) a mais, somada ao maior DN, quando a boca tem DN diferente do tubo e a redução precisa caber na descida. PROVISÓRIA: CONFERIR. */
const FOLGA_REDUCAO = 0.15;

export interface EntradaPortaVertical {
  projeto: Project;
  familia: Familia;
  regras: RegrasConexao | null;
  dn: number;
  declividade: number;
}

/** +1 boca para cima, -1 para baixo, 0 se a porta não é vertical (ou o ponto não é porta). */
const sentido = (p: PontoTubo): number => (p.direcao && Math.abs(p.direcao[2] ?? 0) >= VERTICAL ? Math.sign(p.direcao[2] ?? 0) : 0);
const presa = (p: PontoTubo): boolean => p.alvo !== null || p.derivacao === true;
const ponto = (x: number, y: number, z: number): PontoTubo => ({ xyz: [x, y, z], alvo: null });

/** Espaço (m) que a redução da boca ocupa no trecho vertical: 0 quando a boca tem o DN do tubo. */
function espacoDaReducao(projeto: Project, p: PontoTubo, dn: number): number {
  const dono = p.alvo ? projeto.elements[p.alvo.componentId] : undefined;
  if (!isComponent(dono)) return 0;
  const boca = ligacoesDoComponenteNoMundo(resolverComponente(projeto, dono), dono).find((l) => l.id === p.alvo?.ligacaoId)?.dnNominal;
  return boca === undefined || Math.abs(boca - dn) < 0.5 ? 0 : FOLGA_REDUCAO + Math.max(boca, dn) / 1000;
}

/** Cadeia de pontos (com `a` e `b` possivelmente reposicionados) ou `null` quando o trecho já sai/chega pelo eixo. */
export function caminhoDePortaVertical(e: EntradaPortaVertical, a: PontoTubo, b: PontoTubo): PontoTubo[] | null {
  const sa = sentido(a);
  const sb = sentido(b);
  if ((sa === 0) === (sb === 0)) return null;
  const [ax, ay, az] = a.xyz;
  const [bx, by, bz] = b.xyz;
  if (Math.hypot(bx - ax, by - ay) < HORIZONTAL_NULA) return null;
  const [r0, r1] = recuosDoJoelho(e.projeto, e.regras, e.dn, [0, 0, 0], [1, 0, 0], [1, 1, 0]);
  const recuo = Math.max(r0, r1);
  const d = Math.max(3 * recuo, 2 * recuo + diametroExterno(e.familia, e.dn) / 1000 + FOLGA, AFASTAMENTO_MINIMO) + espacoDaReducao(e.projeto, sa !== 0 ? a : b, e.dn);
  const queda = (e.declividade / 100) * Math.hypot(bx - ax, by - ay);
  const alem = (z: number, boca: number, s: number): number => (s > 0 ? Math.max(z, boca + d) : Math.min(z, boca - d));
  if (sa !== 0) {
    // Sai da boca: já sai pelo eixo se o outro ponto está além dela o bastante (a prumada de sempre faz a curva).
    if ((bz - az) * sa >= d - 1e-6) return null;
    const zh = alem(bz, az, sa);
    const fim = presa(b) ? [ponto(bx, by, zh), b] : [{ ...b, xyz: [bx, by, zh + queda] as [number, number, number] }];
    return [a, ponto(ax, ay, zh), ...fim];
  }
  // Chega na boca: o último trecho é vertical, vindo do lado para onde ela aponta.
  let zh = alem(az, bz, sb);
  const canto = alem(zh + queda, bz, sb);
  zh = canto - queda;
  // Ponta livre no começo do traçado: ela já nasce na cota do horizontal, sem prumada sobrando.
  const inicio = !presa(a) ? { ...a, xyz: [ax, ay, zh] as [number, number, number] } : a;
  const descida = presa(a) && Math.abs(az - zh) > 1e-4 ? [ponto(ax, ay, zh)] : [];
  return [inicio, ...descida, ponto(bx, by, canto), b];
}

/** Categoria das peças sanitárias: só nelas a boca horizontal ganha o toco e a curva (caixa, tê e equipamento seguem as regras deles). */
const APARELHO = 'loucas';

/** Direção em planta (unitária) da boca horizontal de um aparelho sanitário, ou `null`. */
function saidaHorizontal(projeto: Project, p: PontoTubo): [number, number] | null {
  const dono = p.alvo ? projeto.elements[p.alvo.componentId] : undefined;
  if (!p.direcao || sentido(p) !== 0 || !isComponent(dono) || projeto.componentFamilies?.[dono.familyId]?.categoria !== APARELHO) return null;
  const n = Math.hypot(p.direcao[0] ?? 0, p.direcao[1] ?? 0);
  return n < 0.99 ? null : [(p.direcao[0] ?? 0) / n, (p.direcao[1] ?? 0) / n];
}

/** Tira pontos repetidos e o ponto do meio de dois trechos em linha reta. */
function enxugar(pts: PontoTubo[]): PontoTubo[] {
  const passo = (p: PontoTubo, q: PontoTubo): number[] => q.xyz.map((v, i) => v - (p.xyz[i] as number));
  const unicos = pts.filter((p, i) => i === 0 || Math.hypot(...passo(pts[i - 1] as PontoTubo, p)) > HORIZONTAL_NULA);
  return unicos.filter((p, i) => {
    if (i === 0 || i === unicos.length - 1) return true;
    const u = passo(unicos[i - 1] as PontoTubo, p);
    const v = passo(p, unicos[i + 1] as PontoTubo);
    return (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (Math.hypot(...u) * Math.hypot(...v)) < 1 - 1e-6;
  });
}

/**
 * Boca HORIZONTAL de aparelho sanitário (lavatório, pia): o tubo sai dela, ou chega nela, pelo eixo. Pedido de lado ou em outra cota,
 * o programa abre o toco no eixo da boca, sobe ou desce e faz a curva. A ponta livre vai para o plano do toco quando o clique ficou
 * aquém dele. `null` quando o trecho já está no eixo, ou quando não há o que fazer (o outro ponto preso atrás da boca).
 */
export function caminhoDePortaHorizontal(e: EntradaPortaVertical, a: PontoTubo, b: PontoTubo): PontoTubo[] | null {
  const ua = saidaHorizontal(e.projeto, a);
  const ub = saidaHorizontal(e.projeto, b);
  if ((ua === null) === (ub === null)) return null;
  const porta = ua ? a : b;
  const outro = ua ? b : a;
  const [ux, uy] = (ua ?? ub) as [number, number];
  const [px, py, pz] = porta.xyz;
  const [ox, oy, oz] = outro.xyz;
  const t = (ox - px) * ux + (oy - py) * uy;
  const lado = Math.abs((ox - px) * uy - (oy - py) * ux);
  // Diferença de cota que é só o caimento do trecho não abre prumada: o trecho depois do toco segue inclinado.
  const mesmaCota = Math.abs(oz - pz) <= (Math.abs(e.declividade) / 100) * Math.hypot(ox - px, oy - py) + HORIZONTAL_NULA;
  if (lado < HORIZONTAL_NULA && mesmaCota && t > 0) return null;
  const [r0, r1] = recuosDoJoelho(e.projeto, e.regras, e.dn, [0, 0, 0], [1, 0, 0], [1, 1, 0]);
  const d = Math.max(3 * Math.max(r0, r1), 2 * Math.max(r0, r1) + diametroExterno(e.familia, e.dn) / 1000 + FOLGA, AFASTAMENTO_MINIMO) + espacoDaReducao(e.projeto, porta, e.dn);
  const fundo = Math.max(t, d);
  if (t < d && (presa(outro) || (lado < HORIZONTAL_NULA && mesmaCota))) return null;
  const x = px + ux * fundo;
  const y = py + uy * fundo;
  const fim: PontoTubo = t < d ? { ...outro, xyz: [ox + ux * (d - t), oy + uy * (d - t), oz] } : outro;
  // O toco acompanha o caimento do trecho (saindo da boca desce no sentido do traçado; chegando, chega descendo).
  const zs = pz + (ua ? 1 : -1) * (e.declividade / 100) * fundo;
  const saida = enxugar(mesmaCota ? [porta, ponto(x, y, zs), fim] : [porta, ponto(x, y, zs), ponto(x, y, oz), fim]);
  return ua ? saida : saida.reverse();
}
