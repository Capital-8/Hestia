import { emendaPossivel } from '@hestia/engine';
import { renormalizar } from './tuboReplanejar.ts';
import type { Vec2 } from '@hestia/geom';
import { portasNoMundo } from '@hestia/engine';
import type { Command, Id, Project } from '@hestia/model';
import { bloqueio, comandoDePose, planoVazio, sugestaoDoMotivo, vizinhoDaPonta, type PlanoTrecho, type V3 } from './tuboPegadoresPlano.ts';
import { ligDe, planejarCanto, planoDeRota } from './tuboAparar.ts';
import type { PontoTubo } from './tuboGeometria.ts';
import { pontoDaPorta, trechoDoProjeto, ehCorrugado, type TrechoAlvo } from './tuboTrecho.ts';

/*
 * Unir sobre tubo e eletroduto (ficha F6a, PARTE 2). Dois cliques, cada um perto da PONTA que deve ser unida.
 * - Colineares, mesma família e DN: viram UM trecho; a conexão ou luva que sobrar entre eles (e o tubo curto) é apagada e a ligação
 *   da ponta de fora passa para o trecho que ficou. Acima do comprimento máximo da família: bloqueia pedindo a divisão (F6b emenda).
 * - Eixos que se cruzam: joelho do tipo (o mesmo do Aparar ao canto); corrugado liga direto (raio mínimo conferido pela rota).
 * - Colineares com DN diferente, ou o canto recusado: rota do resolvedor entre as duas pontas (redução, tubo curto da F1).
 * - Eixos paralelos e deslocados (F6b): desvio com duas curvas (de 45° se o tipo tem, senão de 90°) e tubo curto da F1; sem espaço, bloqueia com o mínimo.
 */

const TOL_LATERAL = 0.001;
const TOL_ANGULO = 0.0087;

const sub = (u: readonly number[], v: readonly number[]): V3 => [(u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0)];
const norma = (u: readonly number[]): number => Math.hypot(u[0] ?? 0, u[1] ?? 0, u[2] ?? 0);
const unit = (u: readonly number[]): V3 => {
  const n = norma(u) || 1;
  return [(u[0] ?? 0) / n, (u[1] ?? 0) / n, (u[2] ?? 0) / n];
};
const cruz = (u: readonly number[], v: readonly number[]): V3 => [(u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0), (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0), (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0)];

/** Ponta do trecho mais perto de `at` (o clique do Unir marca a ponta que une). */
export const fimMaisPerto = (t: TrechoAlvo, at: Vec2): 'a' | 'b' => (Math.hypot(at.x - t.a[0], at.y - t.a[1]) <= Math.hypot(at.x - t.b[0], at.y - t.b[1]) ? 'a' : 'b');

const pontaDe = (t: TrechoAlvo, fim: 'a' | 'b'): V3 => (fim === 'a' ? t.a : t.b);
const outro = (fim: 'a' | 'b'): 'a' | 'b' => (fim === 'a' ? 'b' : 'a');

/** Peças e tubos curtos entre as duas pontas (`[]` = ligadas direto); `null` se não estão ligadas entre si. */
export function cadeiaEntre(p: Project, A: TrechoAlvo, fimA: 'a' | 'b', B: TrechoAlvo, fimB: 'a' | 'b'): Id[] | null {
  let comp = A.tubo.c;
  let lig = ligDe(A, fimA);
  const meio: Id[] = [];
  for (let i = 0; i < 6; i++) {
    const v = vizinhoDaPonta(p, comp, lig);
    if (!v) return null;
    if (v.comp.id === B.id) return v.ligacaoId === ligDe(B, fimB) ? meio : null;
    meio.push(v.comp.id);
    const portas = portasNoMundo(p, v.comp);
    const saida = portas.length === 2 ? portas.find((x) => x.id !== v.ligacaoId) : undefined;
    if (!saida) return null;
    comp = v.comp;
    lig = saida.id;
  }
  return null;
}

function colineares(A: TrechoAlvo, B: TrechoAlvo, fimB: 'a' | 'b'): boolean {
  const ua = unit(sub(A.b, A.a));
  const ub = unit(sub(B.b, B.a));
  if (norma(cruz(ua, ub)) > TOL_ANGULO) return false;
  return norma(cruz(sub(pontaDe(B, fimB), A.a), ua)) <= TOL_LATERAL;
}

const paralelos = (A: TrechoAlvo, B: TrechoAlvo): boolean => norma(cruz(unit(sub(A.b, A.a)), unit(sub(B.b, B.a)))) <= TOL_ANGULO;

/** Plano de unir o trecho `a.id` ao `b.id`, cada clique perto da ponta que une. */
export function planejarUniao(p: Project, a: { id: Id; at: Vec2 }, b: { id: Id; at: Vec2 }): PlanoTrecho {
  const A = trechoDoProjeto(p, a.id);
  const B = trechoDoProjeto(p, b.id);
  if (!A || !B || A.id === B.id) return planoVazio();
  const fimA = fimMaisPerto(A, a.at);
  const fimB = fimMaisPerto(B, b.at);
  const vermelho = (motivo: string, sug: string | null): PlanoTrecho => bloqueio(motivo, sug, pontaDe(A, fimA), pontaDe(B, fimB));
  if (A.ferramenta !== B.ferramenta) return vermelho('Um trecho é tubo e o outro é eletroduto: não se unem.', null);
  if (ehCorrugado(A.tubo) !== ehCorrugado(B.tubo)) return vermelho('Não dá para unir eletroduto corrugado com rígido.', 'Sugestão: use dois trechos do mesmo tipo.');
  const cadeia = cadeiaEntre(p, A, fimA, B, fimB);
  const mesma = A.tubo.c.familyId === B.tubo.c.familyId && A.tubo.dn === B.tubo.dn;
  const reto = colineares(A, B, fimB);
  if (reto && mesma) return fundir(p, A, fimA, B, fimB, cadeia ?? [], vermelho);
  if (cadeia) return vermelho('Os dois trechos já estão ligados entre si.', 'Sugestão: para unir em um só, os dois precisam estar alinhados e ter a mesma bitola.');
  const ocupada = [vizinhoDaPonta(p, A.tubo.c, ligDe(A, fimA)), vizinhoDaPonta(p, B.tubo.c, ligDe(B, fimB))].find((v) => v !== undefined);
  if (ocupada) return vermelho(`A ponta já está ligada a ${ocupada.comp.mark.trim() !== '' ? ocupada.comp.mark : 'outra peça'}.`, 'Sugestão: solte a ligação antes de unir (Alt no pegador) ou apague a peça.');
  const longe = (t: TrechoAlvo, fim: 'a' | 'b'): Vec2 => ({ x: pontaDe(t, outro(fim))[0], y: pontaDe(t, outro(fim))[1] });
  if (!reto && !paralelos(A, B)) {
    const canto = planejarCanto(p, { id: A.id, at: longe(A, fimA) }, { id: B.id, at: longe(B, fimB) });
    if (canto.bloqueado === undefined) return canto;
  }
  if (!reto && paralelos(A, B)) {
    // Ficha F6b: eixos paralelos e deslocados, pontas que se encaram: desvio com duas curvas (45° ou 90°) e tubo curto; sem espaço, bloqueia com o mínimo.
    const saidaB = fimB === 'a' ? B.tubo.a.direcaoMundo : B.tubo.b.direcaoMundo;
    const alvoB: PontoTubo = { ...pontoDaPorta(pontaDe(B, fimB), B.id, ligDe(B, fimB)), saidaDeTubo: [saidaB[0] ?? 0, saidaB[1] ?? 0, saidaB[2] ?? 0] };
    return planoDeRota(p, A, fimA, alvoB, false);
  }
  return planoDeRota(p, A, fimA, pontoDaPorta(pontaDe(B, fimB), B.id, ligDe(B, fimB)), true);
}

function fundir(p: Project, A: TrechoAlvo, fimA: 'a' | 'b', B: TrechoAlvo, fimB: 'a' | 'b', meio: Id[], vermelho: (m: string, s: string | null) => PlanoTrecho): PlanoTrecho {
  const farA = pontaDe(A, outro(fimA));
  const farB = pontaDe(B, outro(fimB));
  const pa: [V3, V3] = fimA === 'b' ? [A.a, farB] : [farB, A.b];
  const comp = norma(sub(farB, farA)) * 1000;
  const lMax = A.tubo.lMax;
  // F6c: acima da barra o trecho unido é emendado em barras (as sequências inteiras são recalculadas); sem emenda possível, bloqueia.
  if (lMax !== undefined && comp > lMax + 0.5 && !emendaPossivel(p, A.tubo.c)) {
    // units-ok: mensagem em mm por contrato do motor
    const motivo = `O trecho unido teria ${Math.round(comp)} mm e o comprimento máximo da família é ${Math.round(lMax)} mm.`;
    return vermelho(motivo, sugestaoDoMotivo(motivo));
  }
  const pose = comandoDePose(p, A, pa[0], pa[1]);
  if (!pose) return vermelho('O trecho unido ficaria com comprimento nulo.', null);
  const vizFora = vizinhoDaPonta(p, B.tubo.c, ligDe(B, outro(fimB)));
  const comandos: Command[] = [{ type: 'deleteElements', ids: [B.id, ...meio] }, pose];
  if (vizFora) comandos.push({ type: 'connectComponents', a: A.id, ligacaoA: ligDe(A, fimA), b: vizFora.comp.id, ligacaoB: vizFora.ligacaoId });
  const nota = meio.length > 0 ? `Trechos unidos em um só; ${meio.length} peça(s) entre eles removida(s).` : 'Trechos unidos em um só.';
  return planoVazio({ comandos, nota, fantasmas: [{ a: pa[0], b: pa[1], dn: A.tubo.dn }], finais: [(env, avisos) => renormalizar(env, A.id, undefined, avisos)] });
}
