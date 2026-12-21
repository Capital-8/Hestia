import type { Vec2 } from '@hestia/geom';
import { comprimentoDoSegmento, encaixarLigacoes, tipoSemConexoes, type LigacaoNoMundo, type LigacaoResolvida } from '@hestia/engine';
import { formatQuantity, isComponent, unitsOf, type Id, type Project } from '@hestia/model';
import { mundoParaVista, pontoDaVista, quadroDaVista, vistaParaMundo, type QuadroVista } from './planoVista.ts';
import { ehFamiliaDeTrechoDeTubo, ehFamiliaDeTubo, ligacoesAbertas, ligacoesAbertasDoDominio, regrasDoDominio, semOrigem, temConexoes, type ContextoTraco, type LigacaoAberta } from './tuboApoio.ts';
import { type BloqueioTubo } from './tuboBloqueio.ts';
import { extremosDoTubo, tubosDoMesmoSistema, type PontoTubo } from './tuboGeometria.ts';
import { type MeioDeTubo } from './tuboMeio.ts';
import { DOMINIOS_DE_TUBO } from './tuboOrigem.ts';
import { type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { type Verificacao } from './tuboRota.ts';
import { dnDaPortaTexto } from './tuboPortas.ts';
import type { PreviewItem, ToolEnv } from './types.ts';

const ALCANCE_PX = 160;
const RAIO_PX = 6;
const RAIO_ATIVO_PX = 10;
const SETA_PX = 26;
const MAXIMO_MARCADAS = 32;
const LADOS = 20;

export function quadroAtivo(env: ToolEnv): QuadroVista | null {
  const sec = env.section?.();
  return sec?.line ? quadroDaVista(sec.line, sec.elevation) : null;
}

function dentro(q: QuadroVista, t: number, prof: number, m = 0.08): boolean {
  return t >= -m && t <= q.length + m && prof >= -m && prof <= q.depth + m;
}

function proj2d(q: QuadroVista, p: readonly [number, number, number]): Vec2 {
  const mv = mundoParaVista(q, p);
  return { x: mv.t, y: mv.z };
}

function anelTz(c: Vec2, r: number, lados = LADOS): Vec2[] {
  return Array.from({ length: lados }, (_, k) => ({
    x: c.x + r * Math.cos((2 * Math.PI * k) / lados),
    y: c.y + r * Math.sin((2 * Math.PI * k) / lados),
  }));
}

export function portaCompativelCom(ponta: LigacaoResolvida, c: LigacaoAberta, bitolaLivre: boolean, p?: Project): boolean {
  if (c.lig.dominio !== ponta.dominio) return false;
  const dono = p?.elements[c.componentId];
  const fam = p !== undefined && isComponent(dono) ? p.componentFamilies?.[dono.familyId] : undefined;
  const livre = bitolaLivre || (fam !== undefined && !ehFamiliaDeTubo(fam));
  const alvo: LigacaoNoMundo = {
    ...ponta,
    ...(livre ? { diametro: c.lig.diametro, dnNominal: c.lig.dnNominal } : {}),
    posicaoMundo: c.lig.posicaoMundo,
    direcaoMundo: [-c.lig.direcaoMundo[0], -c.lig.direcaoMundo[1], -c.lig.direcaoMundo[2]],
  };
  return encaixarLigacoes(alvo, [c.lig], 1e-6) !== null;
}

/** Busca ligação aberta compatível em coordenadas `(t, z)` da vista ativa. */
export function portaNaVistaEm(
  p: Project,
  q: QuadroVista,
  tz: Vec2,
  tol: number,
  ponta: LigacaoResolvida | null,
  bitolaLivre: boolean,
  opts: { excluirOrigem?: readonly number[]; excluirCompId?: Id; hidden?: ReadonlySet<Id>; zRef?: number; dominio?: string } = {},
): LigacaoAberta | null {
  const todas = ponta ? ligacoesAbertasDoDominio(p, ponta.dominio) : ligacoesAbertas(p);
  const base = opts.excluirOrigem ? semOrigem(todas, opts.excluirOrigem) : todas;
  let melhor: LigacaoAberta | null = null;
  let melhorD = Infinity;
  let melhorProf = Infinity;
  let melhorDz = Infinity;
  for (const ab of base) {
    if (opts.hidden?.has(ab.componentId) || (opts.excluirCompId && ab.componentId === opts.excluirCompId)) continue;
    if (!DOMINIOS_DE_TUBO.has(ab.lig.dominio)) continue;
    if (opts.dominio !== undefined && ab.lig.dominio !== opts.dominio) continue;
    if (ponta) {
      if (!portaCompativelCom(ponta, ab, bitolaLivre, p)) continue;
    }
    const mv = mundoParaVista(q, ab.lig.posicaoMundo);
    if (!dentro(q, mv.t, mv.prof)) continue;
    const d = Math.hypot(mv.t - tz.x, mv.z - tz.y);
    if (d > tol) continue;
    const dz = opts.zRef === undefined ? 0 : Math.abs(ab.lig.posicaoMundo[2] - opts.zRef);
    const empate = Math.abs(d - melhorD) <= 1e-6;
    if (d < melhorD - 1e-6 || (empate && (opts.zRef !== undefined ? dz < melhorDz : mv.prof < melhorProf))) {
      melhor = ab;
      melhorD = d;
      melhorProf = mv.prof;
      melhorDz = dz;
    }
  }
  return melhor;
}

/** Halos das portas livres compatíveis na vista `(t, z)`. Quando `ponta` é nula, aceita qualquer domínio de tubulação. */
export function itensPortasNaVista(
  p: Project,
  q: QuadroVista,
  tz: Vec2,
  ponta: LigacaoResolvida | null,
  pega: LigacaoAberta | null,
  mpp: number,
  bitolaLivre: boolean,
  excluirOrigem?: readonly number[],
  hidden?: ReadonlySet<Id>,
  excluirCompId?: Id,
): PreviewItem[] {
  const alcance = ALCANCE_PX * mpp;
  const cand: Array<{ ab: LigacaoAberta; at: Vec2; d: number }> = [];
  const todas = ponta ? ligacoesAbertasDoDominio(p, ponta.dominio) : ligacoesAbertas(p);
  for (const ab of semOrigem(todas, excluirOrigem)) {
    if (hidden?.has(ab.componentId) || (excluirCompId && ab.componentId === excluirCompId)) continue;
    if (!DOMINIOS_DE_TUBO.has(ab.lig.dominio)) continue;
    if (ponta && !portaCompativelCom(ponta, ab, bitolaLivre, p)) continue;
    const mv = mundoParaVista(q, ab.lig.posicaoMundo);
    if (!dentro(q, mv.t, mv.prof)) continue;
    const d = Math.hypot(mv.t - tz.x, mv.z - tz.y);
    if (d <= alcance) cand.push({ ab, at: { x: mv.t, y: mv.z }, d });
  }
  cand.sort((a, b) => a.d - b.d);
  const itens: PreviewItem[] = [];
  for (const c of cand.slice(0, MAXIMO_MARCADAS)) {
    if (c.ab === pega) continue;
    itens.push({ kind: 'polygon', ring: anelTz(c.at, RAIO_PX * mpp) });
  }
  if (pega) {
    const c = proj2d(q, pega.lig.posicaoMundo);
    itens.push({ kind: 'polygon', ring: anelTz(c, RAIO_ATIVO_PX * mpp) }, { kind: 'polygon', ring: anelTz(c, RAIO_ATIVO_PX * 0.5 * mpp) });
    const [dx, dy, dz] = pega.lig.direcaoMundo;
    const dt = (dx ?? 0) * q.d.x + (dy ?? 0) * q.d.y;
    const nd = Math.hypot(dt, dz ?? 0);
    if (nd > 0.25) {
      itens.push({ kind: 'line', a: c, b: { x: c.x + (dt / nd) * SETA_PX * mpp, y: c.y + ((dz ?? 0) / nd) * SETA_PX * mpp }, halo: true });
    }
    itens.push({ kind: 'label', at: c, text: `Porta: ${pega.lig.nome}${dnDaPortaTexto(pega.lig)}` });
  }
  return itens;
}

/** Localiza ponto no eixo de um tubo visível em `(t, z)`. */
export function meioDeTuboNaVista(
  p: Project,
  q: QuadroVista,
  tz: Vec2,
  tol: number,
  opts: { familiaId?: string; excluirCompId?: Id; margem?: number; hidden?: ReadonlySet<Id> } = {},
): MeioDeTubo | null {
  let melhor: MeioDeTubo | null = null;
  let melhorD = Infinity;
  let melhorProf = Infinity;
  const margem = opts.margem ?? tol;
  const candidatos = opts.familiaId
    ? tubosDoMesmoSistema(p, opts.familiaId).map(({ c: e, ext }) => ({ e, ext }))
    : Object.values(p.elements).flatMap((e) => {
        if (!isComponent(e)) return [];
        const cat = p.componentFamilies?.[e.familyId]?.categoria;
        if (cat !== 'tubulacao' && cat !== 'eletroduto') return [];
        const ext = extremosDoTubo(p, e);
        return ext ? [{ e, ext }] : [];
      });
  for (const { e, ext } of candidatos) {
    if (opts.hidden?.has(e.id) || e.id === opts.excluirCompId) continue;
    const a = mundoParaVista(q, ext.a);
    const b = mundoParaVista(q, ext.b);
    if (Math.max(a.prof, b.prof) < -0.08 || Math.min(a.prof, b.prof) > q.depth + 0.08) continue;
    const dt = b.t - a.t;
    const dz = b.z - a.z;
    const len2 = dt * dt + dz * dz;
    if (len2 < 1e-8) continue;
    const u = Math.max(0, Math.min(1, ((tz.x - a.t) * dt + (tz.y - a.z) * dz) / len2));
    const L = Math.hypot(ext.b[0] - ext.a[0], ext.b[1] - ext.a[1], ext.b[2] - ext.a[2]);
    if (u * L < margem || (1 - u) * L < margem) continue;
    const pt = a.t + u * dt;
    const pz = a.z + u * dz;
    const d = Math.hypot(tz.x - pt, tz.y - pz);
    const prof = a.prof + u * (b.prof - a.prof);
    if (d <= tol && (d < melhorD - 1e-6 || (Math.abs(d - melhorD) <= 1e-6 && prof < melhorProf))) {
      melhorD = d;
      melhorProf = prof;
      melhor = {
        c: e,
        ext,
        xyz: [ext.a[0] + u * (ext.b[0] - ext.a[0]), ext.a[1] + u * (ext.b[1] - ext.a[1]), ext.a[2] + u * (ext.b[2] - ext.a[2])],
      };
    }
  }
  return melhor;
}

/** Fantasma de um trecho 3D projetado para `(t, z)`. */
export function fantasmaNaVista(p: Project, q: QuadroVista, dn: number, a: readonly [number, number, number], b: readonly [number, number, number]): PreviewItem[] {
  const A = proj2d(q, a);
  const B = proj2d(q, b);
  const itens: PreviewItem[] = [{ kind: 'line', a: A, b: B, dashed: true }];
  const dt = B.x - A.x;
  const dz = B.y - A.y;
  const h = Math.hypot(dt, dz);
  if (h > 1e-9) {
    const m = dn / 2000;
    const nt = (-dz / h) * m;
    const nz = (dt / h) * m;
    itens.push({
      kind: 'polygon',
      ring: [
        { x: A.x + nt, y: A.y + nz },
        { x: B.x + nt, y: B.y + nz },
        { x: B.x - nt, y: B.y - nz },
        { x: A.x - nt, y: A.y - nz },
      ],
      dashed: true,
    });
  }
  itens.push({
    kind: 'label',
    at: { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 },
    text: formatQuantity(unitsOf(p), 'length', comprimentoDoSegmento([a[0], a[1], a[2]], [b[0], b[1], b[2]])),
  });
  return itens;
}

/** Prévia do `PlanoTrecho` convertida para `(t, z)` da vista ativa. */
export function itensPlanoNaVista(p: Project, q: QuadroVista, plano: PlanoTrecho | null): PreviewItem[] {
  if (!plano) return [];
  if (plano.bloqueado !== undefined) {
    const tb = plano.trechoBloqueado;
    if (!tb) return [];
    const A = proj2d(q, tb.a);
    const B = proj2d(q, tb.b);
    const rotulo = plano.sugestao ? `${plano.bloqueado} ${plano.sugestao}` : plano.bloqueado;
    return [
      { kind: 'line', a: A, b: B, dashed: true, tone: 'invalid' },
      { kind: 'label', at: { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, text: rotulo },
    ];
  }
  return [
    ...plano.esticados.flatMap((e) => fantasmaNaVista(p, q, e.dn, e.a, e.b)),
    ...plano.fantasmas.flatMap((f) => fantasmaNaVista(p, q, f.dn, f.a, f.b)),
  ];
}

/** Resolve o ponto 3D de clique/movimento na vista de corte/elevação para `TuboTool` e `EletrodutoTool`. */
export function resolvePontoTuboNaVista(
  env: ToolEnv,
  q: QuadroVista,
  p: { raw: Vec2; alt: boolean; shift: boolean },
  ctx: ContextoTraco,
  inicio: PontoTubo | null,
  ehFim: boolean,
  snapFn: (p: { raw: Vec2; alt: boolean; shift: boolean }, extra?: { from?: Vec2 }) => Vec2,
  tol: number,
  bitolaLivre: boolean,
  declividade: number,
  meioPermitido: boolean,
): { pt: PontoTubo; porta: LigacaoAberta | null; meio: MeioDeTubo | null } {
  const deTz = inicio ? proj2d(q, inicio.xyz) : undefined;
  const proj = env.project();
  const hidden = env.section?.()?.hidden?.();
  const pontaAt = ehFim ? ctx.pontas.fim : ctx.pontas.inicio;
  const portaDireta = !p.shift
    ? portaNaVistaEm(proj, q, p.raw, tol, pontaAt, bitolaLivre, { excluirOrigem: inicio?.xyz, hidden })
    : null;
  let tz = portaDireta ? proj2d(q, portaDireta.lig.posicaoMundo) : snapFn(p, deTz ? { from: deTz } : {});
  if (!portaDireta && deTz && (p.shift || env.options().orthoLock)) {
    tz = Math.abs(tz.x - deTz.x) >= Math.abs(tz.y - deTz.y) ? { x: tz.x, y: deTz.y } : { x: deTz.x, y: tz.y };
  }
  const porta = portaDireta ?? portaNaVistaEm(proj, q, tz, tol, pontaAt, bitolaLivre, {
    excluirOrigem: inicio?.xyz,
    hidden,
  });
  if (porta) {
    const dono = proj.elements[porta.componentId] as { familyId: string } | undefined;
    const cat = dono ? proj.componentFamilies?.[dono.familyId]?.categoria : undefined;
    const comEntrada = cat !== 'eletroduto' && cat !== 'tubulacao' && cat !== 'conexao_tubo';
    const dir = porta.lig.direcaoMundo;
    const donoFam = dono ? proj.componentFamilies?.[dono.familyId] : undefined;
    const daFamilia = donoFam !== undefined && ehFamiliaDeTrechoDeTubo(donoFam) && extremosDoTubo(proj, proj.elements[porta.componentId] as never) !== null;
    const [wx, wy, wz] = porta.lig.posicaoMundo;
    return {
      porta,
      meio: null,
      pt: {
        xyz: [wx, wy, wz],
        alvo: { componentId: porta.componentId, ligacaoId: porta.lig.id },
        ...(comEntrada ? { direcao: dir } : {}),
        ...(daFamilia ? { saidaDeTubo: [dir[0] ?? 0, dir[1] ?? 0, dir[2] ?? 0] as [number, number, number] } : {}),
      },
    };
  }
  const regras = regrasDoDominio(ctx, proj, ctx.pontas.inicio.dnNominal ?? 0);
  const podeDerivar = meioPermitido && (tipoSemConexoes(ctx.familia.id) !== undefined || Boolean(regras && temConexoes(proj, regras)));
  const meio = !p.alt && podeDerivar
    ? meioDeTuboNaVista(proj, q, tz, tol, { familiaId: ctx.familia.id, excluirCompId: inicio?.alvo?.componentId, hidden })
    : null;
  if (meio) {
    return { porta: null, meio, pt: { xyz: meio.xyz, alvo: null, derivacao: true } };
  }
  const vista = pontoDaVista(env, tz, { ultimoPonto: inicio?.xyz, toleranciaM: tol });
  let wz = vista.z;
  if (ehFim && inicio && declividade !== 0) {
    wz = inicio.xyz[2] + (declividade / 100) * Math.hypot(vista.x - inicio.xyz[0], vista.y - inicio.xyz[1]);
  }
  return { porta: null, meio: null, pt: { xyz: [vista.x, vista.y, wz], alvo: null } };
}

/** Prévia do traçado `Tubo`/`Eletroduto` projetada em `(t, z)` na vista ativa. */
export function previewTuboNaVista(
  p: Project,
  q: QuadroVista,
  ctx: ContextoTraco,
  tz: Vec2,
  inicio: PontoTubo | null,
  pt: PontoTubo,
  porta: LigacaoAberta | null,
  meio: MeioDeTubo | null,
  v: Verificacao | null,
  bloq: BloqueioTubo | null,
  dn: number,
  mpp: number,
  bitolaLivre: boolean,
  hidden?: ReadonlySet<Id>,
): PreviewItem[] {
  const itens: PreviewItem[] = [
    ...itensPortasNaVista(p, q, tz, inicio ? ctx.pontas.fim : ctx.pontas.inicio, porta, mpp, bitolaLivre, inicio?.xyz, hidden),
    { kind: 'point', at: proj2d(q, pt.xyz) },
  ];
  if (meio) {
    const c = proj2d(q, meio.xyz);
    itens.push({ kind: 'polygon', ring: anelTz(c, 9 * mpp, 4) }, { kind: 'label', at: c, text: `Derivar aqui (DN ${meio.ext.dn})` });
  }
  const hover = v?.bloqueio ?? null;
  if (inicio && hover) {
    const rotulo = hover.sugestao ? `${hover.motivo} ${hover.sugestao}` : hover.motivo;
    const A = proj2d(q, inicio.xyz);
    const B = proj2d(q, pt.xyz);
    itens.push({ kind: 'line', a: A, b: B, dashed: true, tone: 'invalid' }, { kind: 'label', at: B, text: rotulo });
  } else if (inicio && v) {
    const rota = v.pts.length > 2 ? v.pts : [inicio, pt];
    rota.slice(1).forEach((s, k) => itens.push(...fantasmaNaVista(p, q, v.dns?.[k] ?? dn, (rota[k] as PontoTubo).xyz, s.xyz)));
  }
  if (bloq && !hover) {
    itens.push({ kind: 'label', at: proj2d(q, pt.xyz), text: bloq.motivo });
  }
  return itens;
}

/** Ponto final 3D quando o usuário digita o comprimento + Enter numa vista de corte/elevação. */
export function pontoDigitadoNaVista(q: QuadroVista, inicio: readonly [number, number, number], refTz: Vec2, distM: number): [number, number, number] {
  const ini = mundoParaVista(q, inicio);
  const dt = refTz.x - ini.t;
  const dz = refTz.y - ini.z;
  const h = Math.hypot(dt, dz);
  const ut = h < 1e-9 ? 1 : dt / h;
  const uz = h < 1e-9 ? 0 : dz / h;
  return vistaParaMundo(q, ini.t + ut * distM, ini.z + uz * distM, ini.prof);
}
