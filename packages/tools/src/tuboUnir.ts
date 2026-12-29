import { emendaPossivel, portasNoMundo } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import type { Command, Component, Id, Project } from '@hestia/model';
import { planejarLigacao } from './ligarRota.ts';
import { ligDe, planejarCanto, planoDeRota } from './tuboAparar.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import type { PontoTubo } from './tuboGeometria.ts';
import { bloqueio, comandoDePose, planoVazio, projetoCom, sugestaoDoMotivo, vizinhoDaPonta, type PlanoTrecho, type V3 } from './tuboPegadoresPlano.ts';
import { renormalizar } from './tuboReplanejar.ts';
import { comandosDeColapso, sequenciaDe } from './tuboSequencia.ts';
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
    const conectadas = portas.length === 2 ? portas : portas.filter((x) => vizinhoDaPonta(p, v.comp, x.id) !== undefined);
    const saida = (portas.length === 2 || conectadas.length === 2) ? conectadas.find((x) => x.id !== v.ligacaoId) : undefined;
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

function ligarPorRota(p: Project, A: TrechoAlvo, fimA: 'a' | 'b', B: TrechoAlvo, fimB: 'a' | 'b'): PlanoTrecho[] {
  const ab = ligacoesAbertas(p);
  const orig = ab.find((l) => l.componentId === A.id && l.lig.id === ligDe(A, fimA));
  const dest = ab.find((l) => l.componentId === B.id && l.lig.id === ligDe(B, fimB));
  if (!orig || !dest) return [];
  return planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
}

function declividadeDoTrecho(t: TrechoAlvo): number {
  const h = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);
  return h > 1e-4 ? Math.atan2(Math.abs(t.b[2] - t.a[2]), h) : 0;
}

function anotarFaltaDeQueda(plano: PlanoTrecho, A: TrechoAlvo, fimA: 'a' | 'b', B: TrechoAlvo, fimB: 'a' | 'b'): PlanoTrecho {
  const decl = Math.max(declividadeDoTrecho(A), declividadeDoTrecho(B));
  if (decl <= 1e-4) return plano;
  const pA = pontaDe(A, fimA);
  const pB = pontaDe(B, fimB);
  const dPlano = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
  const quedaMin = Math.abs(Math.tan(decl)) * dPlano;
  const dzAtual = Math.abs(pB[2] - pA[2]);
  // units-ok: mensagem em mm por contrato do motor
  const faltamMm = Math.round((quedaMin - dzAtual) * 1000);
  if (faltamMm <= 1) return plano;
  const notaQueda = `Faltam ${faltamMm} mm de queda para a declividade do trecho.`;
  const sug = plano.sugestao ?? `Aplicar sugestão: ajuste a cota da saída em ${faltamMm} mm.`;
  if (plano.bloqueado !== undefined) {
    return { ...plano, bloqueado: `${plano.bloqueado} ${notaQueda}`, sugestao: sug };
  }
  return { ...plano, nota: plano.nota ? `${plano.nota} ${notaQueda}` : notaQueda };
}

/** Calcula até 4 planos alternativos para unir `a` e `b` (M14: Tab alterna rota quando há desnível ou desvio). */
export function planejarUniaoAlternativas(p: Project, a: { id: Id; at: Vec2 }, b: { id: Id; at: Vec2 }): PlanoTrecho[] {
  const A = trechoDoProjeto(p, a.id);
  const B = trechoDoProjeto(p, b.id);
  if (!A || !B || A.id === B.id) return [];
  const fimA = fimMaisPerto(A, a.at);
  const fimB = fimMaisPerto(B, b.at);
  const vermelho = (motivo: string, sug: string | null): PlanoTrecho => bloqueio(motivo, sug, pontaDe(A, fimA), pontaDe(B, fimB));
  if (A.ferramenta !== B.ferramenta) return [vermelho('Um trecho é tubo e o outro é eletroduto: não se unem.', null)];
  if (A.tubo.a.dominio !== B.tubo.a.dominio) return [vermelho('Os trechos são de sistemas diferentes: não se unem.', 'Sugestão: una apenas trechos do mesmo sistema.')];
  if (ehCorrugado(A.tubo) !== ehCorrugado(B.tubo)) return [vermelho('Não dá para unir eletroduto corrugado com rígido.', 'Sugestão: use dois trechos do mesmo tipo.')];
  const cadeia = cadeiaEntre(p, A, fimA, B, fimB);
  const mesma = A.tubo.c.familyId === B.tubo.c.familyId && A.tubo.dn === B.tubo.dn;
  const reto = colineares(A, B, fimB);
  if (reto && mesma) return [anotarFaltaDeQueda(fundirComBarras(p, A, fimA, B, fimB, cadeia ?? [], vermelho), A, fimA, B, fimB)];
  if (cadeia) return [vermelho('Os dois trechos já estão ligados entre si.', 'Sugestão: para unir em um só, os dois precisam estar alinhados e ter a mesma bitola.')];
  const ocupada = [vizinhoDaPonta(p, A.tubo.c, ligDe(A, fimA)), vizinhoDaPonta(p, B.tubo.c, ligDe(B, fimB))].find((v) => v !== undefined);
  if (ocupada) return [vermelho(`A ponta já está ligada a ${ocupada.comp.mark.trim() !== '' ? ocupada.comp.mark : 'outra peça'}.`, 'Sugestão: solte a ligação antes de unir (Alt no pegador) ou apague a peça.')];

  const longe = (t: TrechoAlvo, fim: 'a' | 'b'): Vec2 => ({ x: pontaDe(t, outro(fim))[0], y: pontaDe(t, outro(fim))[1] });
  const altsLig = ligarPorRota(p, A, fimA, B, fimB);
  const ligViaveis = altsLig.filter((x) => x.bloqueado === undefined);

  if (!reto && !paralelos(A, B)) {
    const canto = planejarCanto(p, { id: A.id, at: longe(A, fimA) }, { id: B.id, at: longe(B, fimB) });
    if (canto.bloqueado === undefined) return [canto, ...ligViaveis].slice(0, 4);
    if (ligViaveis.length > 0) return ligViaveis.slice(0, 4).map((x) => anotarFaltaDeQueda(x, A, fimA, B, fimB));
    return [anotarFaltaDeQueda(altsLig[0] ?? canto, A, fimA, B, fimB)];
  }
  if (!reto && paralelos(A, B)) {
    const saidaB = fimB === 'a' ? B.tubo.a.direcaoMundo : B.tubo.b.direcaoMundo;
    const alvoB: PontoTubo = { ...pontoDaPorta(pontaDe(B, fimB), B.id, ligDe(B, fimB)), saidaDeTubo: [saidaB[0] ?? 0, saidaB[1] ?? 0, saidaB[2] ?? 0] };
    const prim = planoDeRota(p, A, fimA, alvoB, false);
    const desnivel = Math.abs(pontaDe(A, fimA)[2] - pontaDe(B, fimB)[2]) > 1e-4;
    if (prim.bloqueado === undefined) return [anotarFaltaDeQueda(prim, A, fimA, B, fimB), ...(desnivel ? ligViaveis : [])].slice(0, 4);
    if (desnivel && ligViaveis.length > 0) return ligViaveis.slice(0, 4).map((x) => anotarFaltaDeQueda(x, A, fimA, B, fimB));
    return [anotarFaltaDeQueda(prim, A, fimA, B, fimB)];
  }
  const dir = planoDeRota(p, A, fimA, pontoDaPorta(pontaDe(B, fimB), B.id, ligDe(B, fimB)), true);
  if (dir.bloqueado !== undefined && ligViaveis.length > 0) return ligViaveis.slice(0, 4);
  return [anotarFaltaDeQueda(dir, A, fimA, B, fimB)];
}

/** Plano de unir o trecho `a.id` ao `b.id`, cada clique perto da ponta que une. */
export function planejarUniao(p: Project, a: { id: Id; at: Vec2 }, b: { id: Id; at: Vec2 }): PlanoTrecho {
  return planejarUniaoAlternativas(p, a, b)[0] ?? planoVazio();
}

function fundirComBarras(
  p: Project,
  A: TrechoAlvo,
  fimA: 'a' | 'b',
  B: TrechoAlvo,
  fimB: 'a' | 'b',
  meio: Id[],
  vermelho: (m: string, s: string | null) => PlanoTrecho,
): PlanoTrecho {
  if (meio.length > 0) return fundir(p, A, fimA, B, fimB, meio, vermelho);
  const sA = sequenciaDe(p, A.id);
  const sB = sequenciaDe(p, B.id);
  const colA = sA && sA.barras.length >= 2 ? comandosDeColapso(p, sA) : null;
  const colB = sB && sB.barras.length >= 2 && sB.barras[0]?.id !== sA?.barras[0]?.id ? comandosDeColapso(p, sB) : null;
  const cmds = [...(colA ?? []), ...(colB ?? [])];
  if (cmds.length === 0) return fundir(p, A, fimA, B, fimB, meio, vermelho);
  const pc = projetoCom(p, cmds);
  if (pc.p === null) return vermelho(pc.erro, null);
  const repA = colA ? trechoDoProjeto(pc.p, sA!.barras[0]!.id) : A;
  const repB = colB ? trechoDoProjeto(pc.p, sB!.barras[0]!.id) : B;
  if (!repA || !repB) return fundir(p, A, fimA, B, fimB, meio, vermelho);
  const reusoA = colA ? sA!.barras.map((x) => p.elements[x.id] as Component) : undefined;
  const pl = fundir(pc.p, repA, colA ? 'b' : fimA, repB, colB ? 'a' : fimB, [], vermelho);
  if (pl.bloqueado !== undefined) return pl;
  return {
    ...pl,
    comandos: [...cmds, ...pl.comandos],
    finais: [(env, avisos) => renormalizar(env, repA.id, reusoA, avisos, true)],
  };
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

/** Calcula e aplica o ajuste mínimo de cota na ponta móvel para cumprir a declividade ("Aplicar sugestão"). */
export function aplicarAjusteQuedaUniao(
  env: { project: () => Project; exec: (c: Command) => void; transaction: (r: string, fn: () => void) => void },
  a: { id: Id; at: Vec2 },
  b: { id: Id; at: Vec2 },
): { ok: boolean; ajusteMm: number } {
  const p = env.project();
  const A = trechoDoProjeto(p, a.id);
  const B = trechoDoProjeto(p, b.id);
  if (!A || !B) return { ok: false, ajusteMm: 0 };
  const fimA = fimMaisPerto(A, a.at);
  const fimB = fimMaisPerto(B, b.at);
  const decl = Math.max(declividadeDoTrecho(A), declividadeDoTrecho(B));
  if (decl <= 1e-4) return { ok: false, ajusteMm: 0 };
  const pA = pontaDe(A, fimA);
  const pB = pontaDe(B, fimB);
  const dPlano = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
  const dzReq = Math.abs(Math.tan(decl)) * dPlano;
  const dzAtual = Math.abs(pB[2] - pA[2]);
  if (dzAtual >= dzReq - 1e-4) return { ok: false, ajusteMm: 0 };
  const alvoZ = pA[2] >= pB[2] ? pA[2] - dzReq : pA[2] + dzReq;
  const nA: V3 = fimB === 'a' ? [B.a[0], B.a[1], alvoZ] : [...B.a];
  const nB: V3 = fimB === 'b' ? [B.b[0], B.b[1], alvoZ] : [...B.b];
  const cmd = comandoDePose(p, B, nA, nB);
  if (!cmd) return { ok: false, ajusteMm: 0 };
  env.transaction('Aplicar sugestão de queda', () => env.exec(cmd));
  // units-ok: valor informativo em mm
  return { ok: true, ajusteMm: Math.round((dzReq - dzAtual) * 1000) };
}
