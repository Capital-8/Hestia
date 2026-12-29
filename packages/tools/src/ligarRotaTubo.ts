import { calcularCaminhoPelaLaje, cotaHorizontal, ligacaoNoMundo, nivelTemParedeObliqua, planejarRotasDoTubo, raioMinimoMm, resolverFamilia, tipoDaFamiliaDeTubo, tipoSemConexoes, type RotaDoTubo } from '@hestia/engine';
import { familiaDaBiblioteca, newId, type Component, type Id, type Project } from '@hestia/model';
import type { RegrasConexao } from '@hestia/engine';
import { passoDaVerificacao } from './ligarRotaGravar.ts';
import type { ContextoTraco } from './tuboApoio.ts';
import { type PassoDoPlano } from './tuboPegadoresPlano.ts';
import type { LigacaoAberta } from './tuboApoio.ts';
import type { PontoTubo } from './tuboGeometria.ts';
import { conferirCadeia, type EntradaRota, type PlanoCadeia, type Verificacao } from './tuboRota.ts';

/*
 * Ponte da ferramenta Ligar para o planejador por TIPO DE TUBO (engine `planejarRotasDoTubo`): a regra de caminho vem do método de
 * instalação do tubo (rígido × flexível), igual para qualquer par de pontas (luminária, caixa, tomada, interruptor, quadro...).
 */

export interface ContextoDoTubo {
  flexivel: boolean;
  /** Raio mínimo de curvatura (m) do flexível; sem tipo, 0,12 m. */
  raioM: number;
  /** O flexível sempre usa o planejador; o rígido só em pavimento com parede inclinada ou curva (nos ortogonais o caminho já validado continua). */
  usaPlanejador: boolean;
}

export function contextoDoTubo(p: Project, e: EntradaRota): ContextoDoTubo {
  const flexivel = e.ctx.pontas.inicio.flexivel === true || tipoSemConexoes(e.ctx.familia.id) !== undefined;
  const tipo = tipoDaFamiliaDeTubo(e.ctx.familia.id, p);
  const raioM = flexivel && tipo ? (raioMinimoMm(tipo, e.ctx.familia, e.dn) ?? 120) / 1000 : 0.12;
  const doDominio = e.respeitaEntradas && e.embutido !== false && e.ctx.pontas.inicio.dominio === 'eletroduto';
  return { flexivel, raioM, usaPlanejador: doDominio && (flexivel || nivelTemParedeObliqua(p, e.levelId)) };
}

const comoCadeia = (e: EntradaRota, a: PontoTubo, b: PontoTubo, pontos: ReadonlyArray<readonly number[]>): PlanoCadeia => {
  const pts = pontos.map((q): PontoTubo => ({ xyz: [q[0] ?? 0, q[1] ?? 0, q[2] ?? 0], alvo: null }));
  pts[0] = a;
  pts[pts.length - 1] = b;
  return { pts, dns: pts.slice(1).map(() => e.dn) };
};

/** Rotas do planejador (embutido, margeando as faces, atravessando) como cadeias de pontos de tubo; a primeira é a preferida. */
export function cadeiasDoPlanejador(p: Project, e: EntradaRota, a: PontoTubo, b: PontoTubo, ctx: ContextoDoTubo): Array<{ plano: PlanoCadeia; rota: RotaDoTubo }> {
  const dirA = a.direcao ?? a.saidaDeTubo;
  const dirB = b.direcao ?? b.saidaDeTubo;
  const rotas = planejarRotasDoTubo(
    p,
    e.levelId,
    { xyz: a.xyz, ...(dirA ? { direcao: dirA } : {}) },
    { xyz: b.xyz, ...(dirB ? { direcao: dirB } : {}) },
    { flexivel: ctx.flexivel, raioMinimoM: ctx.raioM, curva45: Boolean(e.regras && e.regras.curva45 !== ''), caixas: !ctx.flexivel && e.declividade === 0 },
  );
  return rotas.map((r) => ({ plano: comoCadeia(e, a, b, r.pontos), rota: r }));
}

/** Sem parede que leve o caminho (luminária no meio do ambiente): por dentro da laje, na cota do forro. Precisa das direções das portas. */
export function cadeiaPelaLaje(p: Project, e: EntradaRota, a: PontoTubo, b: PontoTubo, orig: LigacaoAberta, dest: LigacaoAberta | null): PlanoCadeia | null {
  const dirA = a.direcao ?? a.saidaDeTubo;
  const dirB = b.direcao ?? b.saidaDeTubo;
  if (!dirA || !dirB) return null;
  const pontos = calcularCaminhoPelaLaje(
    p,
    e.levelId,
    { componentId: orig.componentId, ligacaoId: orig.lig.id, xyz: [a.xyz[0], a.xyz[1], a.xyz[2]], direcao: [dirA[0], dirA[1], dirA[2]] },
    { componentId: dest?.componentId ?? '', ligacaoId: dest?.lig.id ?? '', xyz: [b.xyz[0], b.xyz[1], b.xyz[2]], direcao: [dirB[0], dirB[1], dirB[2]] },
    cotaHorizontal(p, e.levelId),
  );
  return pontos.length >= 2 ? comoCadeia(e, a, b, pontos) : null;
}

// ---- rotas rígidas com caixa de passagem de ângulo ---------------------------------------------------------------------------

/** Rota partida nas caixas: cada trecho entre duas caixas (ou ponta) é uma cadeia conferida; as caixas são componentes comuns. */
export interface RotaComCaixas {
  subs: Verificacao[];
  caixas: Component[];
}

/** Verificações que são rotas com caixa (a chave é a primeira cadeia); a alternativa grava as caixas e todas as cadeias numa transação. */
export const ROTAS_COM_CAIXAS = new WeakMap<Verificacao, RotaComCaixas>();

const ID_CAIXA_PASSAGEM_ANGULO = 'fam_caixa_passagem_angulo';
const METADE_CAIXA_M = 0.075;
const DN_DA_CAIXA = [20, 25, 32, 40, 50];

/**
 * Parte a rota nos vértices com caixa de passagem de ângulo: a caixa fica no vértice, com a entrada alinhada ao trecho que chega e a
 * saída no novo ângulo; o tubo chega reto e sai reto. Devolve `null` se alguma cadeia não se confere.
 */
export function verificarRotaComCaixas(e: EntradaRota, a: PontoTubo, b: PontoTubo, rota: RotaDoTubo, exigirPecas: boolean): Verificacao | null {
  const fam = familiaDaBiblioteca(ID_CAIXA_PASSAGEM_ANGULO);
  if (!fam || !rota.caixas || rota.caixas.length === 0) return null;
  const dnCaixa = DN_DA_CAIXA.includes(e.dn) ? e.dn : 20;
  const pts = rota.pontos;
  const caixas: Component[] = [];
  const subs: PontoTubo[][] = [[a]];
  for (const cx of rota.caixas) {
    const prev = pts[cx.indice - 1]!;
    const v = pts[cx.indice]!;
    const u = [v[0] - prev[0], v[1] - prev[1]];
    const nu = Math.hypot(u[0]!, u[1]!);
    const th = Math.atan2(u[1]! / nu, u[0]! / nu);
    const c = Math.cos(th);
    const s = Math.sin(th);
    // Origem da caixa: o centro (L/2, P/2) cai no vértice.
    const loc = [METADE_CAIXA_M, 0.03];
    const id: Id = newId('cx');
    const comp = {
      id, kind: 'component', familyId: fam.id, typeId: `dn${dnCaixa}`, levelId: e.levelId,
      x: v[0] - (c * loc[0]! - s * loc[1]!), y: v[1] - (s * loc[0]! + c * loc[1]!), z: v[2] - METADE_CAIXA_M,
      // A geometria da caixa de passagem parte de `hInst` (padrão 2,00 m); aqui o centro é o vértice da rota, na cota do trecho.
      rotation: th, mirrored: false, values: { ang: cx.angulo, hInst: 0 }, mark: '',
    } as unknown as Component;
    caixas.push(comp);
    const res = resolverFamilia(fam, { tipoId: comp.typeId ?? undefined, valores: comp.values });
    const porta = (lid: string): { xyz: [number, number, number]; dir: [number, number, number] } => {
      const l = (res.ligacoes ?? []).find((q) => q.id === lid)!;
      const m = ligacaoNoMundo(l, comp);
      return { xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]], dir: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] };
    };
    const pa = porta('a');
    const pb = porta('b');
    subs[subs.length - 1]!.push({ xyz: pa.xyz, alvo: { componentId: id, ligacaoId: 'a' }, direcao: pa.dir });
    subs.push([{ xyz: pb.xyz, alvo: { componentId: id, ligacaoId: 'b' }, direcao: pb.dir }]);
    // Pontos intermediários entre esta caixa e a próxima (ou o fim) entram no trecho seguinte.
    const proxIdx = rota.caixas.find((o) => o.indice > cx.indice)?.indice ?? pts.length - 1;
    for (let k = cx.indice + 1; k < proxIdx; k++) subs[subs.length - 1]!.push({ xyz: [pts[k]![0], pts[k]![1], pts[k]![2]], alvo: null });
  }
  subs[subs.length - 1]!.push(b);
  // Pontos intermediários antes da primeira caixa.
  const primeiro = rota.caixas[0]!.indice;
  subs[0]!.splice(1, 0, ...pts.slice(1, primeiro).map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })));
  const verificadas: Verificacao[] = [];
  for (const sp of subs) {
    if (sp.length < 2) return null;
    // Perna que não comporta meia caixa (ou que inverte o sentido) não serve: a rota é descartada.
    for (let k = 1; k < sp.length; k++) if (Math.hypot(sp[k]!.xyz[0] - sp[k - 1]!.xyz[0], sp[k]!.xyz[1] - sp[k - 1]!.xyz[1], sp[k]!.xyz[2] - sp[k - 1]!.xyz[2]) < 0.04) return null;
    const v = conferirCadeia(e, { pts: sp, dns: sp.slice(1).map(() => e.dn) }, [], exigirPecas);
    if (v.bloqueio) return null;
    verificadas.push(v);
  }
  const chave: Verificacao = {
    bloqueio: null,
    pts: verificadas.flatMap((v) => v.pts),
    cadeia: verificadas.flatMap((v) => v.cadeia),
    dns: verificadas.flatMap((v, k) => [...(v.dns ?? v.pts.slice(1).map(() => e.dn)), ...(k < verificadas.length - 1 ? [e.dn] : [])]),
  };
  ROTAS_COM_CAIXAS.set(chave, { subs: verificadas, caixas });
  return chave;
}

/** Passo gravável da alternativa: o de sempre, ou (rota com caixas) as caixas seguidas de cada trecho entre elas, na mesma transação. */
export function passoDaRota(ctx: ContextoTraco, levelId: Id, regras: RegrasConexao | null, dn: number, v: Verificacao, luvaEmLinha: boolean): PassoDoPlano {
  const comp = ROTAS_COM_CAIXAS.get(v);
  if (!comp) return passoDaVerificacao(ctx, levelId, regras, dn, v, luvaEmLinha);
  const passos = [passoDasCaixas(comp.caixas), ...comp.subs.map((sv) => passoDaVerificacao(ctx, levelId, regras, dn, sv, luvaEmLinha))];
  return (env, avisos) => passos.every((passo) => passo(env, avisos));
}

/** Passo que grava as caixas (e a família, se ainda não está no projeto) antes das cadeias. */
export function passoDasCaixas(caixas: readonly Component[]): PassoDoPlano {
  return (env) => {
    for (const c of caixas) {
      if (!env.project().componentFamilies?.[c.familyId]) {
        const f = familiaDaBiblioteca(c.familyId);
        if (!f) return false;
        env.exec({ type: 'upsertFamily', family: structuredClone(f) });
      }
      env.exec({ type: 'addComponent', component: c });
    }
    return true;
  };
}
