import {
  categoriaDaFamilia,
  posicionarConexao,
  resolverComponente,
  resolverFamiliaEmCache,
  tipoDaFamiliaDeTubo,
  trechoMinimoDe,
} from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import {
  BIBLIOTECA_MEP,
  isComponent,
  newId,
  type Command,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { aplicarPlanoPecaEmLinha, aplicarRemoverPlanoPeca, ehCaixaPassagem, passoInserirPecaEmLinha, posicionarPecaEmLinha, recuosEfetivosDaPeca } from './pecaLinhaAplicar.ts';
import { pontoDoTresD, type Raio3D } from './planoTresD.ts';
import { paraRelativo, zRelativo } from './quadroZ.ts';
import { mundoParaVista, type QuadroVista } from './planoVista.ts';
import { MARGEM } from './tuboDividir.ts';
import {
  bloqueio,
  planoVazio,
  projetoCom,
  vizinhoDaPonta,
  type PassoDoPlano,
  type PlanoTrecho,
  type V3,
} from './tuboPegadoresPlano.ts';
import { ambienteCompleto, renormalizar } from './tuboReplanejar.ts';
import { comandosDeColapso, sequenciaDe } from './tuboSequencia.ts';
import { ehCorrugado, regrasDoTrecho, trechoDoProjeto, trechoEm, type TrechoAlvo } from './tuboTrecho.ts';
import { planejarUniao } from './tuboUnir.ts';
import type { ToolEnv } from './types.ts';

/** Referência de distância ao longo do tubo ao digitar um valor em Peça em linha (M15). */
export type RefPecaLinha = 'pontaA' | 'pontaB' | 'centro' | 'ultimaConexao';

export interface PecaLinhaOpcao {
  familyId: Id;
  nome: string;
  dominio: string;
  categoria: string;
  precisaReducao: boolean;
  dns: number[];
}

export interface OpcPecaLinha {
  at?: Vec2;
  /** Altura alvo (m) quando o tubo é vertical (prumada) e não veio clique/distância explícita. */
  zAlvo?: number;
  /** Posição explícita ao longo do trecho (m a partir de `a`). */
  s?: number;
  /** Distância digitada (m) a partir de `ref`. */
  distancia?: number;
  ref?: RefPecaLinha;
  /** Giro em torno do eixo do tubo em múltiplos de 90°. */
  giro?: number;
  /** DN desejado da peça (opcional; padrão = DN do tubo ou o único DN suportado pela peça). */
  dnPeca?: number;
}

const REGISTROS_ALTURA_MM: Readonly<Record<string, { chave: string; padraoMm: number }>> = {
  // CONFERIR: valor típico de mercado (conferir)
  fam_agua_fria_registro_gaveta: { chave: 'altura.registroGaveta', padraoMm: 1800 },
  // CONFERIR: valor típico de mercado (conferir)
  fam_agua_fria_registro_pressao: { chave: 'altura.registroPressao', padraoMm: 1100 },
};

const sub = (a: readonly number[], b: readonly number[]): V3 => [
  (a[0] ?? 0) - (b[0] ?? 0),
  (a[1] ?? 0) - (b[1] ?? 0),
  (a[2] ?? 0) - (b[2] ?? 0),
];
const norma = (v: readonly number[]): number => Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: readonly number[]): V3 => {
  const n = norma(v) || 1;
  return [(v[0] ?? 0) / n, (v[1] ?? 0) / n, (v[2] ?? 0) / n];
};

const ehTuboRealFam = (f: Familia): boolean => f.categoria === 'tubulacao' || f.categoria === 'eletroduto';

function familiaPorId(p: Project, id: Id): Familia | undefined {
  return p.componentFamilies?.[id] ?? BIBLIOTECA_MEP.find((f) => f.id === id);
}

/**
 * Reconhecimento de peça em linha: `conexao_tubo` com duas ligações opostas (registros, válvulas, reduções),
 * além de ralos e tampões da biblioteca. Exclui curvas, tês, junções e tubos.
 */
function ehPecaEmLinhaFamilia(f: Familia): boolean {
  if (ehTuboRealFam(f)) return false;
  if (/tampao/i.test(f.id)) return false;
  if (ehCaixaPassagem(f.id)) return (f.ligacoes?.length ?? 0) >= 2;
  if (/registro|valvula|reducao/i.test(f.id)) return (f.ligacoes?.length ?? 0) === 2;
  if (f.categoria !== 'conexao_tubo') return false;
  const cat = categoriaDaFamilia(f.id)?.categoria;
  if (cat && ['curva90', 'curva45', 'te', 'juncao45', 'luva', 'tampao'].includes(cat)) return false;
  if ((f.ligacoes?.length ?? 0) !== 2) return false;
  const dnAmostra = typeof f.tipos[0]?.valores.DN === 'number' ? f.tipos[0].valores.DN : 50;
  const res = resolverFamiliaEmCache(f, { valores: { DN: dnAmostra, L: 1000 } }).ligacoes ?? [];
  if (res.length !== 2) return false;
  return dot(unit(res[0]!.direcao), unit(res[1]!.direcao)) < -0.95;
}

function dnsSuportados(f: Familia): number[] {
  const s = new Set<number>();
  for (const t of f.tipos) {
    if (typeof t.valores.DN === 'number') s.add(t.valores.DN);
  }
  const dnParam = f.parametros.find((q) => q.id === 'DN');
  for (const op of dnParam?.opcoes ?? []) s.add(Number(op.valor));
  return [...s].filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
}

/** Lista peças de linha compatíveis com o tubo `tuboId` (ou todas da biblioteca quando sem tubo). */
export function pecasDeLinhaCompativeis(p: Project, tuboId?: Id): PecaLinhaOpcao[] {
  const T = tuboId ? trechoDoProjeto(p, tuboId) : null;
  const dom = T?.tubo.a.dominio;
  const dn = T?.tubo.dn ?? 0;
  const vistas = new Set<Id>();
  const out: PecaLinhaOpcao[] = [];
  for (const f of [...Object.values(p.componentFamilies ?? {}), ...BIBLIOTECA_MEP]) {
    if (vistas.has(f.id) || !ehPecaEmLinhaFamilia(f)) continue;
    vistas.add(f.id);
    const lDom = f.ligacoes?.[0]?.dominio ?? '';
    if (dom && lDom && lDom !== dom) continue;
    const dns = dnsSuportados(f);
    const precisaReducao = dn > 0 && dns.length > 0 && !dns.some((x) => Math.abs(x - dn) <= 0.5);
    out.push({
      familyId: f.id,
      nome: f.nome,
      dominio: lDom || dom || 'hidraulico',
      categoria: f.categoria,
      precisaReducao,
      dns,
    });
  }
  out.sort((a, b) => {
    const pA = /registro|valvula/i.test(a.familyId) ? 0 : 1;
    const pB = /registro|valvula/i.test(b.familyId) ? 0 : 1;
    if (pA !== pB) return pA - pB;
    return Number(a.precisaReducao) - Number(b.precisaReducao);
  });
  return out;
}

/** Localiza tubo/eletroduto real sob `at` (exclui aparelhos de 2 portas). */
export function alvoDeTuboEm(p: Project, levelId: Id, at: Vec2, tol: number): TrechoAlvo | null {
  const T = trechoEm(p, levelId, at, tol);
  if (!T) return null;
  const f = p.componentFamilies?.[T.tubo.c.familyId];
  return f && ehTuboRealFam(f) ? T : null;
}

/** Localiza `TrechoAlvo` em `(t, z)` para `PecaLinhaTool` (inclui prumadas verticais e tubos de qualquer nível na vista). */
export function alvoDeTuboNaVista(
  p: Project,
  q: QuadroVista,
  tz: Vec2,
  tol: number,
  hidden?: ReadonlySet<Id>,
): { alvo: TrechoAlvo; xyz: [number, number, number] } | null {
  let melhor: { alvo: TrechoAlvo; xyz: [number, number, number]; d: number; prof: number } | null = null;
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || hidden?.has(e.id)) continue;
    const fam = p.componentFamilies?.[e.familyId];
    if (!fam || !ehTuboRealFam(fam)) continue;
    const T = trechoDoProjeto(p, e.id);
    if (!T) continue;
    const a = mundoParaVista(q, T.a);
    const b = mundoParaVista(q, T.b);
    if (Math.max(a.prof, b.prof) < -0.08 || Math.min(a.prof, b.prof) > q.depth + 0.08) continue;
    const dt = b.t - a.t;
    const dz = b.z - a.z;
    const len2 = dt * dt + dz * dz;
    const u = len2 > 1e-9 ? Math.max(0, Math.min(1, ((tz.x - a.t) * dt + (tz.y - a.z) * dz) / len2)) : 0.5;
    const d = Math.hypot(tz.x - (a.t + u * dt), tz.y - (a.z + u * dz));
    const prof = a.prof + u * (b.prof - a.prof);
    if (d <= tol && (!melhor || d < melhor.d - 1e-6 || (Math.abs(d - melhor.d) <= 1e-6 && prof < melhor.prof))) {
      melhor = {
        alvo: T,
        xyz: [T.a[0] + u * (T.b[0] - T.a[0]), T.a[1] + u * (T.b[1] - T.a[1]), T.a[2] + u * (T.b[2] - T.a[2])],
        d,
        prof,
      };
    }
  }
  return melhor ? { alvo: melhor.alvo, xyz: melhor.xyz } : null;
}

/** Localiza `TrechoAlvo` em 3D usando `hit3d` ou raio do mouse (M22). */
export function alvoDeTubo3d(
  env: ToolEnv,
  raw: Vec2,
  tol: number,
  opts: { hit3d?: Id | null; hitZ?: number; ray3d?: Raio3D; superficies3d?: ReadonlyArray<{ elementId: Id; ponto: readonly [number, number, number]; distancia: number }> } = {},
): { alvo: TrechoAlvo; xyz: V3 } | null {
  const p = env.project();
  const res = opts.ray3d ? pontoDoTresD(env, opts.ray3d, { toleranciaSnapM: tol, candidatosSuperficie: opts.superficies3d }) : null;
  const id = res?.origem === 'tubo' ? res.elementId : (opts.hit3d ?? res?.elementId ?? null);
  const T = id ? trechoDoProjeto(p, id) : null;
  if (!T || !ehTuboRealFam(p.componentFamilies?.[T.tubo.c.familyId] as Familia)) return null;
  // `res.ponto` / `hitZ` são z ABSOLUTO; `T` está no quadro do nível do tubo (z relativo): converte aqui (ver `quadroZ.ts`).
  const nivelT = T.tubo.c.levelId;
  const pt = res?.ponto
    ? paraRelativo(p, nivelT, res.ponto)
    : ([raw.x, raw.y, opts.hitZ !== undefined ? zRelativo(p, nivelT, opts.hitZ) : (T.a[2] + T.b[2]) / 2] as const);
  const d = sub(T.b, T.a);
  const l2 = dot(d, d);
  const u = l2 > 1e-9 ? Math.max(0, Math.min(1, dot(sub(pt, T.a), d) / l2)) : 0.5;
  return { alvo: T, xyz: [T.a[0] + d[0] * u, T.a[1] + d[1] * u, T.a[2] + d[2] * u] };
}

/** Pontos notáveis no eixo do trecho: meio (1/2) e terços (1/3, 2/3). */
export function snapsDoEixoPecaLinha(T: TrechoAlvo): Array<{ nome: 'meio' | 'terco'; s: number; xyz: V3 }> {
  const d = sub(T.b, T.a);
  const L = norma(d);
  if (L < 1e-4) return [];
  const pt = (f: number): V3 => [T.a[0] + d[0] * f, T.a[1] + d[1] * f, T.a[2] + d[2] * f];
  return [
    { nome: 'meio', s: 0.5 * L, xyz: pt(0.5) },
    { nome: 'terco', s: L / 3, xyz: pt(1 / 3) },
    { nome: 'terco', s: (2 * L) / 3, xyz: pt(2 / 3) },
  ];
}

/** Altura padrão (m) do registro pelas notas de projeto (`altura.registroGaveta` / `altura.registroPressao`). */
export function alturaPadraoPecaLinha(p: Project, T: TrechoAlvo, familyId: Id): number | null {
  const horiz = Math.hypot(T.b[0] - T.a[0], T.b[1] - T.a[1]);
  const dz = Math.abs(T.b[2] - T.a[2]);
  if (horiz > 0.05 || dz < 0.05) return null;
  const reg = REGISTROS_ALTURA_MM[familyId];
  if (!reg) return null;
  const mm = p.notasProjeto?.[reg.chave]?.valor ?? reg.padraoMm;
  return mm / 1000;
}

/** Converte distância digitada (m) a partir de `ref` para coordenada `s` ao longo de `T` (0..L). */
export function resolverDistanciaPecaLinha(p: Project, T: TrechoAlvo, ref: RefPecaLinha, distanciaM: number): number | null {
  const L = norma(sub(T.b, T.a));
  if (!Number.isFinite(distanciaM) || L < 1e-4) return null;
  if (ref === 'pontaA') return distanciaM;
  if (ref === 'pontaB') return L - distanciaM;
  if (ref === 'centro') return L / 2 + distanciaM;
  const vizA = vizinhoDaPonta(p, T.tubo.c, T.tubo.idA);
  const vizB = vizinhoDaPonta(p, T.tubo.c, T.tubo.idB);
  if (!vizA && vizB) return L - distanciaM;
  return distanciaM;
}

function minimoTrecho(T: TrechoAlvo): number {
  const tipoInfo = tipoDaFamiliaDeTubo(T.tubo.c.familyId);
  const mmMin = tipoInfo ? trechoMinimoDe(tipoInfo) : 20;
  return Math.max(MARGEM, mmMin / 1000);
}

function sDoCursor(T: TrechoAlvo, at: Vec2): number {
  const dx = T.b[0] - T.a[0];
  const dy = T.b[1] - T.a[1];
  const L = norma(sub(T.b, T.a));
  const h2 = dx * dx + dy * dy;
  if (h2 < 1e-6) return L / 2;
  const k = Math.min(1, Math.max(0, ((at.x - T.a[0]) * dx + (at.y - T.a[1]) * dy) / h2));
  return k * L;
}

/** Planeja inserir peça em linha no trecho `tuboId` (suporta trecho simples e sequência de barras). */
export function planejarPecaEmLinha(p: Project, tuboId: Id, familyId: Id, opts: OpcPecaLinha = {}): PlanoTrecho {
  const T0 = trechoDoProjeto(p, tuboId);
  if (!T0) return planoVazio();
  const famTubo = p.componentFamilies?.[T0.tubo.c.familyId];
  if (!famTubo || !ehTuboRealFam(famTubo)) return bloqueio('O elemento escolhido não é um tubo ou eletroduto.', null, T0.a, T0.b);
  if (ehCorrugado(T0.tubo) && !ehCaixaPassagem(familyId)) return bloqueio('O eletroduto corrugado não aceita peças em linha.', 'Sugestão: insira uma caixa entre dois trechos.', T0.a, T0.b);

  const fam = familiaPorId(p, familyId);
  if (!fam || !ehPecaEmLinhaFamilia(fam)) return bloqueio('A família escolhida não é uma peça em linha válida.', null, T0.a, T0.b);
  const domPeca = fam.ligacoes?.[0]?.dominio ?? '';
  if (domPeca && domPeca !== T0.tubo.a.dominio) {
    return bloqueio(`Domínio incompatível (${domPeca} vs ${T0.tubo.a.dominio}).`, 'Escolha uma peça da mesma disciplina do tubo.', T0.a, T0.b);
  }

  const seq = sequenciaDe(p, tuboId);
  const col = seq && seq.barras.length >= 2 ? comandosDeColapso(p, seq) : null;
  const pc = col ? projetoCom(p, col) : null;
  if (col && (!pc || pc.p === null)) return bloqueio(pc?.erro ?? 'Não foi possível recolher as barras.', null, T0.a, T0.b);
  const projBase = pc?.p ?? p;
  const repId = col ? seq!.barras[0]!.id : tuboId;
  const T = trechoDoProjeto(projBase, repId);
  if (!T) return planoVazio();

  const dns = dnsSuportados(fam);
  const dnPeca = opts.dnPeca ?? (dns.length === 0 || dns.some((d) => Math.abs(d - T.tubo.dn) <= 0.5) ? T.tubo.dn : dns[0]!);
  const precisaRed = Math.abs(dnPeca - T.tubo.dn) > 0.5;
  const regras = regrasDoTrecho(T.tubo);
  const famRed = precisaRed && regras?.reducao ? familiaPorId(projBase, regras.reducao) : undefined;
  if (precisaRed && (!famRed || !posicionarConexao(famRed, T.a, { tipo: 'reducao', familiaId: famRed.id, direcoes: [[-1, 0, 0], [1, 0, 0]], diametros: [T.tubo.dn, dnPeca] }))) {
    return bloqueio(`DN diferente (peça DN ${dnPeca} mm no tubo DN ${T.tubo.dn} mm).`, 'O tipo não tem redução compatível para essa bitola.', T.a, T.b);
  }

  const d = sub(T.b, T.a);
  const L = norma(d);
  const u = unit(d);
  const ehVertical = Math.hypot(d[0], d[1]) < 0.05 && Math.abs(d[2]) > 0.05;
  let s = opts.s;
  if (s === undefined && opts.distancia !== undefined) {
    const resDist = resolverDistanciaPecaLinha(p, T0, opts.ref ?? 'pontaA', opts.distancia);
    if (resDist === null) return bloqueio('Distância inválida.', null, T.a, T.b);
    s = col ? norma(sub(T0.a, T.a)) + resDist : resDist;
  }
  const zEff = opts.zAlvo ?? (ehVertical ? alturaPadraoPecaLinha(projBase, T, fam.id) ?? undefined : undefined);
  if (s === undefined && zEff !== undefined && Math.abs(u[2]) > 0.5) s = (zEff - T.a[2]) / u[2];
  if (s === undefined && opts.at) {
    s = sDoCursor(T, opts.at);
    for (const sn of snapsDoEixoPecaLinha(T)) {
      if (Math.abs(sn.s - s) <= 0.04) { s = sn.s; break; }
    }
  }
  if (s === undefined) s = L / 2;

  const minSeg = minimoTrecho(T) + (precisaRed ? 0.12 : 0);
  if (s < minSeg || L - s < minSeg) {
    const curto = s < minSeg ? s : L - s;
    const motivo = curto <= 0.01 ? 'A peça não cabe nesta ponta do tubo.' : `O trecho ficaria com ${Math.round(curto * 1000)} mm, menor que o trecho mínimo do tipo.`;
    return bloqueio(motivo, 'Sugestão: afaste o ponto das pontas do tubo.', T.a, T.b);
  }

  const X: V3 = [T.a[0] + u[0] * s, T.a[1] + u[1] * s, T.a[2] + u[2] * s];
  const prova = posicionarPecaEmLinha(fam, X, [-u[0], -u[1], -u[2]], u, dnPeca, Math.round(T.tubo.a.diametro * 1000));
  if (!prova) return bloqueio('A peça não possui duas ligações alinhadas para o tubo.', null, T.a, T.b);
  const [r0, r1] = recuosEfetivosDaPeca(fam, prova);
  if (s - r0 < minimoTrecho(T) || L - s - r1 < minimoTrecho(T)) {
    return bloqueio('Menor que o trecho mínimo do tipo após o recuo das bolsas (não cabe).', 'Sugestão: escolha um ponto mais ao centro.', T.a, T.b);
  }

  const idSegundo = newId('cm');
  const idRedA = precisaRed ? newId('cm') : undefined;
  const idRedB = precisaRed ? newId('cm') : undefined;
  const finais: PassoDoPlano[] = [
    (env, avisos) => renormalizar(env, T.id, undefined, avisos, col !== null),
    (env, avisos) => renormalizar(env, idSegundo, undefined, avisos, col !== null),
  ];
  return planoVazio({
    comandos: col ?? [],
    passos: [passoInserirPecaEmLinha(T, X, fam, dnPeca, opts.giro ?? 0, idSegundo, idRedA, idRedB)],
    fantasmas: [
      { a: T.a, b: X, dn: T.tubo.dn },
      { a: X, b: T.b, dn: T.tubo.dn },
    ],
    finais,
    nota: `Peça em linha inserida (${fam.nome}).`,
  });
}

export { aplicarPlanoPecaEmLinha };

function conectadasDaPeca(p: Project, c: Component) {
  const portas = resolverComponente(p, c).ligacoes ?? [];
  return portas.map((q) => vizinhoDaPonta(p, c, q.id)).filter((v): v is NonNullable<typeof v> => v !== undefined);
}

/** Os dois tubos ligados à peça `compId` (exatamente duas pontas ligadas) ou `null`. */
function tubosDaPecaEmLinha(p: Project, compId: Id): [TrechoAlvo, TrechoAlvo] | null {
  const c = p.elements[compId];
  if (!isComponent(c)) return null;
  const fam = familiaPorId(p, c.familyId);
  if (!fam || ehTuboRealFam(fam)) return null;
  const ligs = conectadasDaPeca(p, c);
  if (ligs.length !== 2) return null;
  const t0 = trechoDoProjeto(p, ligs[0]!.comp.id);
  const t1 = trechoDoProjeto(p, ligs[1]!.comp.id);
  return t0 && t1 ? [t0, t1] : null;
}

/** A peça em linha une dois tubos no MESMO eixo (registro, válvula, luva ou caixa de passagem de 2 portas). */
function pecaEntreTubosAlinhados(p: Project, compId: Id): [TrechoAlvo, TrechoAlvo] | null {
  const par = tubosDaPecaEmLinha(p, compId);
  return par && Math.abs(dot(unit(sub(par[0].b, par[0].a)), unit(sub(par[1].b, par[1].a)))) > 0.99 ? par : null;
}

/** Verifica se o componente `compId` é uma peça em linha (ou caixa de passagem com 2 pontas ligadas) entre dois tubos colineares. */
export function podeRemoverPecaEmLinha(p: Project, compId: Id): boolean {
  const par = pecaEntreTubosAlinhados(p, compId);
  return par !== null && par[0].tubo.c.familyId === par[1].tubo.c.familyId && par[0].tubo.dn === par[1].tubo.dn;
}

/** Plano de remover peça em linha e fundir os dois tubos adjacentes num trecho contínuo. */
export function planejarRemoverPecaEmLinha(p: Project, compId: Id): PlanoTrecho {
  if (!podeRemoverPecaEmLinha(p, compId)) return planoVazio();
  const c = p.elements[compId] as Component;
  const [v0, v1] = conectadasDaPeca(p, c) as [NonNullable<ReturnType<typeof vizinhoDaPonta>>, NonNullable<ReturnType<typeof vizinhoDaPonta>>];
  const s0 = sequenciaDe(p, v0.comp.id);
  const s1 = sequenciaDe(p, v1.comp.id);
  const col0 = s0 && s0.barras.length >= 2 ? comandosDeColapso(p, s0) : null;
  const col1 = s1 && s1.barras.length >= 2 ? comandosDeColapso(p, s1) : null;
  const cmds = [...(col0 ?? []), ...(col1 ?? [])];
  const pc = cmds.length > 0 ? projetoCom(p, cmds) : null;
  const base = pc?.p ?? p;
  const id0 = col0 ? s0!.barras[0]!.id : v0.comp.id;
  const id1 = col1 ? s1!.barras[0]!.id : v1.comp.id;
  const t0 = trechoDoProjeto(base, id0);
  const t1 = trechoDoProjeto(base, id1);
  if (!t0 || !t1) return planoVazio();
  const p0 = v0.ligacaoId === t0.tubo.idA ? t0.a : t0.b;
  const p1 = v1.ligacaoId === t1.tubo.idA ? t1.a : t1.b;
  const uniao = planejarUniao(base, { id: t0.id, at: { x: p0[0], y: p0[1] } }, { id: t1.id, at: { x: p1[0], y: p1[1] } });
  if (cmds.length === 0 || uniao.bloqueado !== undefined) return uniao;
  return {
    ...uniao,
    comandos: [...cmds, ...uniao.comandos],
    finais: [(env, avisos) => renormalizar(env, t0.id, undefined, avisos, true)],
  };
}

/** Aplica a remoção da peça em linha no projeto (1 passo de desfazer). */
export function aplicarRemoverPecaEmLinha(env: ToolEnv, compId?: Id): { ok: boolean; motivo?: string } {
  if (!compId) return { ok: false, motivo: 'Nenhuma peça selecionada.' };
  const pl = planejarRemoverPecaEmLinha(env.project(), compId);
  return aplicarRemoverPlanoPeca(env, pl);
}

/** Loja mínima da exclusão (o `ProjectStore` a cumpre). */
export interface LojaDeExclusao {
  readonly project: Project;
  exec(c: Command): void;
  transaction(label: string, fn: () => void): void;
}

export interface ResultadoExclusaoEmLinha {
  /** Ids que existiam e receberam o delete (a peça em linha inclusa). */
  removidos: Id[];
  /** Peças removidas com os dois tubos fundidos num trecho só. */
  emendados: Id[];
  /** Peças alinhadas entre tubos de família/DN diferentes: saíram sem emenda e os tubos ficaram separados. */
  separadas: Id[];
}

/**
 * Caminho geral de exclusão (Delete e comando Excluir): apaga `ids` e, para cada peça em linha que une dois tubos no
 * mesmo eixo com a mesma família e DN, reaproveita a remoção da Peça em linha (M15) para fundir os tubos num trecho só.
 * Tudo na mesma transação (um passo de desfazer). Peça desalinhada (joelho, tê) ou com tubos de bitola diferente sai
 * pelo delete comum, sem mexer nos tubos; o segundo caso volta em `separadas` para a interface avisar.
 */
export function excluirElementosComEmenda(loja: LojaDeExclusao, ids: readonly Id[], rotulo = 'Excluir'): ResultadoExclusaoEmLinha {
  const remover = [...new Set(ids)].filter((id) => loja.project.elements[id] !== undefined);
  if (remover.length === 0) return { removidos: [], emendados: [], separadas: [] };
  const selecionados = new Set(remover);
  const emendar: Id[] = [];
  const separadas: Id[] = [];
  for (const id of remover) {
    if (podeRemoverPecaEmLinha(loja.project, id)) {
      const par = pecaEntreTubosAlinhados(loja.project, id);
      // Apagar a peça e um dos tubos juntos não emenda: não haveria trecho sobrevivente para fundir.
      if (par && !selecionados.has(par[0].id) && !selecionados.has(par[1].id)) emendar.push(id);
    } else if (pecaEntreTubosAlinhados(loja.project, id)) {
      separadas.push(id);
    }
  }
  const emendados: Id[] = [];
  const env = ambienteCompleto(
    { project: () => loja.project, exec: (c) => loja.exec(c), transaction: (l, fn) => loja.transaction(l, fn) },
    loja.project.levels[0]?.id ?? '',
  );
  loja.transaction(rotulo, () => {
    for (const id of emendar) {
      if (!loja.project.elements[id]) continue;
      const pl = planejarRemoverPecaEmLinha(loja.project, id);
      if (pl.bloqueado !== undefined) continue;
      if (pl.comandos.length === 0 && (pl.passos?.length ?? 0) === 0 && pl.rotas.length === 0) continue;
      if (aplicarRemoverPlanoPeca(env, pl).ok) emendados.push(id);
    }
    loja.exec({ type: 'deleteElements', ids: remover });
  });
  return { removidos: remover, emendados, separadas };
}
