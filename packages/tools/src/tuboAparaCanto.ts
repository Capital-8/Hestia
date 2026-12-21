import { intersectLines, type Vec2 } from '@hestia/geom';
import { avaliarEncontro } from '@hestia/engine';
import { type Component, type Id, type Project } from '@hestia/model';
import { pontasDoTubo, type ContextoTraco } from './tuboApoio.ts';
import { aparar, garantirFamilias, inserirConexao } from './tuboDerivacao.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import {
  bloqueio,
  comandoDePose,
  planoVazio,
  projetoCom,
  vizinhoDaPonta,
  type PassoDoPlano,
  type PlanoTrecho,
  type V3,
} from './tuboPegadoresPlano.ts';
import { renormalizar } from './tuboReplanejar.ts';
import { comandosDeColapso, sequenciaDe } from './tuboSequencia.ts';
import { ehCorrugado, regrasDoTrecho, trechoDoProjeto, type TrechoAlvo } from './tuboTrecho.ts';

/*
 * Planejamento do canto entre dois tubos (extraído de `tuboAparar.ts` na M14): fecha o encontro
 * com o joelho do tipo, recolhe sequências de múltiplas barras (`comandosDeColapso`) antes do
 * ajuste e recalcula barras e luvas (`renormalizar`) em uma única transação.
 */

const TOL_COTA = 0.001;
const SUGESTAO_OCUPADA = 'Sugestão: arraste a ponta com o pegador (a conexão acompanha) ou solte a ligação com Alt.';

const v2 = (q: readonly number[]): Vec2 => ({ x: q[0] ?? 0, y: q[1] ?? 0 });
const plano2 = (t: TrechoAlvo): number => Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);
const cotaEm = (t: TrechoAlvo, s: number): number => t.a[2] + s * (t.b[2] - t.a[2]);
const horizontal = (t: TrechoAlvo): boolean => plano2(t) > 1e-3;
// units-ok: mensagem em mm por contrato do motor
const mm = (m: number): string => String(Math.round(m * 1000));
const fimQueSai = (t: TrechoAlvo, at: Vec2): 'a' | 'b' =>
  Math.hypot(at.x - t.a[0], at.y - t.a[1]) > Math.hypot(at.x - t.b[0], at.y - t.b[1]) ? 'a' : 'b';
const ligDe = (t: TrechoAlvo, fim: 'a' | 'b'): string => (fim === 'a' ? t.tubo.idA : t.tubo.idB);

function contextoDe(p: Project, t: TrechoAlvo): ContextoTraco | null {
  const familia = p.componentFamilies?.[t.tubo.c.familyId];
  const pontas = familia ? pontasDoTubo(familia, t.tubo.dn) : null;
  return familia && pontas ? { familia, pontas } : null;
}

function ladoCerto(t: TrechoAlvo, fim: 'a' | 'b', at: Vec2, sT: number): boolean {
  const h = plano2(t);
  const sc = ((at.x - t.a[0]) * (t.b[0] - t.a[0]) + (at.y - t.a[1]) * (t.b[1] - t.a[1])) / (h * h);
  return fim === 'b' ? sT >= sc - 1e-6 : sT <= sc + 1e-6;
}

function levarPonta(t: TrechoAlvo, fim: 'a' | 'b', X: Vec2): [V3, V3] {
  const h = plano2(t);
  const s = ((X.x - t.a[0]) * (t.b[0] - t.a[0]) + (X.y - t.a[1]) * (t.b[1] - t.a[1])) / (h * h);
  const novo: V3 = [X.x, X.y, cotaEm(t, s)];
  return fim === 'a' ? [novo, t.b] : [t.a, novo];
}

function pontaOcupada(p: Project, t: TrechoAlvo, fim: 'a' | 'b'): string | null {
  const v = vizinhoDaPonta(p, t.tubo.c, ligDe(t, fim));
  return v ? `a ponta que sairia está ligada a ${v.comp.mark.trim() !== '' ? v.comp.mark : (p.componentFamilies?.[v.comp.familyId]?.nome ?? v.comp.familyId)}.` : null;
}

function passoCanto(A: TrechoAlvo, fimA: 'a' | 'b', poseA: [V3, V3], B: TrechoAlvo, fimB: 'a' | 'b', poseB: [V3, V3], X: V3): PassoDoPlano {
  return (env, avisos) => {
    const pr0 = env.project();
    const ctx = contextoDe(pr0, A);
    const cmdA = comandoDePose(pr0, A, poseA[0], poseA[1]);
    const cmdB = comandoDePose(pr0, B, poseB[0], poseB[1]);
    if (!ctx || !cmdA || !cmdB) return false;
    const regras = regrasDoTrecho(A.tubo, pr0);
    if (regras) garantirFamilias(env, ctx, regras, true);
    env.exec(cmdA);
    env.exec(cmdB);
    const ligA = ligDe(A, fimA);
    const ligB = ligDe(B, fimB);
    if (!regras) {
      env.exec({ type: 'connectComponents', a: A.id, ligacaoA: ligA, b: B.id, ligacaoB: ligB });
      return true;
    }
    const pr = env.project();
    const extA = extremosDoTubo(pr, pr.elements[A.id] as Component);
    const extB = extremosDoTubo(pr, pr.elements[B.id] as Component);
    if (!extA || !extB) return false;
    const dominio = A.tubo.a.dominio;
    const r = avaliarEncontro({ a: extA.a, b: extA.b, dn: extA.dn, dominio }, fimA, { a: extB.a, b: extB.b, dn: extB.dn, dominio: B.tubo.a.dominio }, fimB, regras, pr.componentFamilies);
    if (r.aviso) avisos.push(r.aviso);
    if (!r.conexao) return false;
    if (r.conexao.tipo === 'luva' && A.ferramenta !== 'eletroduto') {
      env.exec({ type: 'connectComponents', a: A.id, ligacaoA: ligA, b: B.id, ligacaoB: ligB });
      return true;
    }
    const pos = inserirConexao(env, r.conexao, X, [{ componentId: A.id, ligacaoId: ligA }, { componentId: B.id, ligacaoId: ligB }], avisos);
    if (!pos) return false;
    aparar(env, A.id, fimA, pos.recuos[0] ?? 0, avisos);
    aparar(env, B.id, fimB, pos.recuos[1] ?? 0, avisos);
    return true;
  };
}

function planejarCantoSimples(p: Project, a: { id: Id; at: Vec2 }, b: { id: Id; at: Vec2 }): PlanoTrecho {
  const A = trechoDoProjeto(p, a.id);
  const B = trechoDoProjeto(p, b.id);
  if (!A || !B || A.id === B.id) return planoVazio();
  const fimA = fimQueSai(A, a.at);
  const fimB = fimQueSai(B, b.at);
  const vermelho = (motivo: string, sugestao: string | null, X?: V3): PlanoTrecho =>
    bloqueio(motivo, sugestao, fimA === 'a' ? A.a : A.b, X ?? (fimB === 'a' ? B.a : B.b));
  if (!horizontal(A) || !horizontal(B)) return vermelho('um dos trechos é vertical: não há canto em planta.', null);
  const ocA = pontaOcupada(p, A, fimA);
  const ocB = pontaOcupada(p, B, fimB);
  if (ocA ?? ocB) return vermelho((ocA ?? ocB) as string, SUGESTAO_OCUPADA);
  const dA = { x: A.b[0] - A.a[0], y: A.b[1] - A.a[1] };
  const dB = { x: B.b[0] - B.a[0], y: B.b[1] - B.a[1] };
  const hit = intersectLines(v2(A.a), dA, v2(B.a), dB);
  if (!hit) return vermelho('os dois eixos são paralelos em planta: não há canto.', 'Sugestão: use Alinhar ou a ferramenta Tubo.');
  const zA = cotaEm(A, hit.t);
  const zB = cotaEm(B, hit.u);
  const X: V3 = [hit.point.x, hit.point.y, zA];
  if (!ladoCerto(A, fimA, a.at, hit.t) || !ladoCerto(B, fimB, b.at, hit.u)) {
    return vermelho('o canto fica do lado de um trecho que deve ficar.', 'Sugestão: clique, em cada trecho, na parte que deve ficar.', X);
  }
  if (Math.abs(zA - zB) > TOL_COTA) {
    return vermelho(
      `os eixos estão em cotas diferentes no cruzamento (${mm(Math.abs(zA - zB))} mm): o canto não fecha com joelho.`,
      'Sugestão: iguale a cota dos dois trechos (pegador do meio com a tecla de cota gera a prumada).',
      X,
    );
  }
  if (ehCorrugado(A.tubo) !== ehCorrugado(B.tubo)) {
    return vermelho('o canto mistura eletroduto corrugado e rígido.', 'Sugestão: use dois trechos do mesmo tipo.', X);
  }
  if (A.tubo.a.dominio !== B.tubo.a.dominio) {
    return vermelho('os trechos são de sistemas diferentes: não formam canto.', 'Sugestão: una apenas trechos do mesmo sistema.', X);
  }
  const poseA = levarPonta(A, fimA, hit.point);
  const poseB = levarPonta(B, fimB, hit.point);
  return planoVazio({
    passos: [passoCanto(A, fimA, poseA, B, fimB, poseB, X)],
    fantasmas: [
      { a: poseA[0], b: poseA[1], dn: A.tubo.dn },
      { a: poseB[0], b: poseB[1], dn: B.tubo.dn },
    ],
  });
}

/** Aparar/Estender ao CANTO com suporte a sequências de barras (recolhe antes e renormaliza no fim). */
export function planejarCanto(p: Project, a: { id: Id; at: Vec2 }, b: { id: Id; at: Vec2 }): PlanoTrecho {
  const sA = sequenciaDe(p, a.id);
  const sB = sequenciaDe(p, b.id);
  const colA = sA && sA.barras.length >= 2 ? comandosDeColapso(p, sA) : null;
  const repA = colA ? sA!.barras[0]!.id : a.id;
  const reusoA = colA ? sA!.barras.map((x) => p.elements[x.id] as Component) : undefined;
  const colB = sB && sB.barras.length >= 2 && sB.barras[0]?.id !== sA?.barras[0]?.id ? comandosDeColapso(p, sB) : null;
  const repB = colB ? sB!.barras[0]!.id : b.id;
  const reusoB = colB ? sB!.barras.map((x) => p.elements[x.id] as Component) : undefined;

  const cmds = [...(colA ?? []), ...(colB ?? [])];
  let pc = p;
  if (cmds.length > 0) {
    const r = projetoCom(p, cmds);
    if (r.p === null) return bloqueio(r.erro, null, [a.at.x, a.at.y, 0], [b.at.x, b.at.y, 0]);
    pc = r.p;
  }

  const plano = planejarCantoSimples(pc, { id: repA, at: a.at }, { id: repB, at: b.at });
  if (plano.bloqueado !== undefined) return plano;
  return {
    ...plano,
    comandos: [...cmds, ...plano.comandos],
    finais: [
      ...(plano.finais ?? []),
      (env, avisos) => renormalizar(env, repA, reusoA, avisos, Boolean(colA)) && renormalizar(env, repB, reusoB, avisos, Boolean(colB)),
    ],
  };
}
