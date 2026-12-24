import { avaliarEncontro, deslocamentoDoEncaixeNaPorta, posicionarConexao, resolverFamilia, type RegrasConexao, type TrechoEncontro } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Familia, type Project } from '@hestia/model';
import { extremosDoTubo, tuboSob, type ExtremosTubo, type PontoTubo } from './tuboGeometria.ts';

/*
 * Redução EXCÊNTRICA no traçado (ficha B6b). O eixo do trecho MENOR de uma redução excêntrica fica deslocado em relação ao do maior
 * (Dx = (De - Db) / 2 lido do catálogo, lado escolhido por `alinhamentoExcentrica` do tipo; convenção em `alinhamentoExcentrica.ts` do motor).
 * O usuário clica ao longo do eixo do PROJETO; o programa desloca cada trecho para o eixo real e a conexão fica no eixo do maior:
 *  - cada trecho tem UM deslocamento (vetor, m) somado aos seus dois pontos; nos nós com redução o deslocamento do trecho seguinte
 *    acumula a diferença dos deslocamentos de eixo da redução (`deslocamentoDoNo`);
 *  - ponta ligada a tubo existente (`alvo`) parte do eixo REAL dele (a ponta do tubo, já deslocada se for continuação) mais o deslocamento do nó; ponta na
 *    derivação ou em porta de dispositivo é âncora fixa (deslocamento 0); ponta livre acompanha a outra;
 *  - duas âncoras que exigem deslocamentos diferentes inclinam o último trecho (a viabilidade confere a declividade e bloqueia com motivo).
 * Funções puras, em metros.
 */

type V3 = [number, number, number];

/** Trecho da cadeia com os dois pontos já no eixo real. */
export interface TrechoDeslocado {
  de: PontoTubo;
  para: PontoTubo;
}

const ZERO: V3 = [0, 0, 0];
const mais = (u: readonly number[], v: readonly number[]): V3 => [(u[0] ?? 0) + (v[0] ?? 0), (u[1] ?? 0) + (v[1] ?? 0), (u[2] ?? 0) + (v[2] ?? 0)];
const menos = (u: readonly number[], v: readonly number[]): V3 => [(u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0)];
const nulo = (v: readonly number[]): boolean => Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0) < 1e-9;
const mesmoDn = (x: number, y: number): boolean => Math.abs(x - y) <= 0.5;

/** Família da conexão: a do projeto ou, se ainda não está lá, a da biblioteca (que a gravação instala). */
function familiaDe(p: Project, id: string): Familia | undefined {
  return p.componentFamilies?.[id] ?? familiaDaBiblioteca(id) ?? undefined;
}

/**
 * Deslocamento do eixo do trecho B em relação ao do trecho A no nó (m, mundo): `desl[B] - desl[A]` da redução excêntrica que o encontro pede.
 * Zero se o encontro não é redução (mesmo DN, curva, tê) ou se a redução é concêntrica (luva soldável).
 */
export function deslocamentoDoNo(p: Project, regras: RegrasConexao, fams: Record<string, Familia>, a: TrechoEncontro, pontaA: 'a' | 'b', b: TrechoEncontro, pontaB: 'a' | 'b'): V3 {
  if (regras.reducao === '' || mesmoDn(a.dn, b.dn)) return [...ZERO];
  const r = avaliarEncontro(a, pontaA, b, pontaB, regras, fams);
  if (!r.conexao || r.conexao.tipo !== 'reducao') return [...ZERO];
  const fam = familiaDe(p, r.conexao.familiaId);
  const pos = fam ? posicionarConexao(fam, [0, 0, 0], r.conexao) : null;
  const d = pos?.deslocamentos;
  return d ? menos(d[1] ?? ZERO, d[0] ?? ZERO) : [...ZERO];
}

/** O deslocamento pedido para a derivacao cai sobre o mesmo tubo (ao longo dele, dentro do vao)? */
function derivacaoPodeDeslizar(p: Project, familiaId: string, pt: PontoTubo, deslocamento: readonly number[]): boolean {
  if (nulo(deslocamento)) return true;
  const sob = tuboSob(p, familiaId, pt.xyz, 1e-4, 1e-4);
  if (!sob) return false;
  const { a, b } = sob.ext;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const L2 = dx * dx + dy * dy + dz * dz;
  if (L2 < 1e-12) return false;
  const q = mais(pt.xyz, deslocamento);
  const t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy + (q[2] - a[2]) * dz) / L2;
  if (t < 0 || t > 1) return false;
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  const pz = a[2] + t * dz;
  return Math.hypot(q[0] - px, q[1] - py, q[2] - pz) <= 1e-4;
}

/** Nó da ponta de uma cadeia: o deslocamento exigido (relativo ao ponto clicado), ou `null` se a ponta é livre. */
function ancora(p: Project, regras: RegrasConexao, fams: Record<string, Familia>, familiaId: string, pt: PontoTubo, trecho: TrechoEncontro, ponta: 'a' | 'b'): V3 | null {
  if (pt.derivacao) return [...ZERO];
  if (!pt.alvo) return null;
  const outro = p.elements[pt.alvo.componentId];
  const ext: ExtremosTubo | null = isComponent(outro) && outro.familyId === familiaId ? extremosDoTubo(p, outro) : null;
  if (!ext) {
    if (!isComponent(outro)) return [...ZERO];
    const famOutro = p.componentFamilies?.[outro.familyId];
    if (famOutro && (famOutro.categoria === 'tubulacao' || famOutro.categoria === 'eletroduto')) return [...ZERO];
    // Porta de aparelho/caixa com DN diferente: a redução/ampliação na porta desloca o eixo do tubo (inclusive a excentricidade).
    return deslocamentoDoEncaixeNaPorta(p, { componenteId: pt.alvo.componentId, ligacaoId: pt.alvo.ligacaoId }, familiaId, trecho.dominio ?? '', trecho.dn) ?? [...ZERO];
  }
  const lado = pt.alvo.ligacaoId === ext.idA ? 'a' : 'b';
  const portaReal = lado === 'a' ? ext.a : ext.b;
  // Eixo real do tubo existente (continuação de um trecho já deslocado) mais o deslocamento do nó.
  return mais(menos(portaReal, pt.xyz), deslocamentoDoNo(p, regras, fams, { a: ext.a, b: ext.b, dn: ext.dn }, lado, trecho, ponta));
}

/** Resultado: os trechos com os pontos reais, ou o bloqueio (motivo e sugestão) quando os dois pontos fixos não deixam a redução fechar. */
export interface ChainExcentrica {
  trechos: TrechoDeslocado[];
  bloqueio?: { motivo: string; sugestao: string };
}

const escala = (u: readonly number[], k: number): V3 => [(u[0] ?? 0) * k, (u[1] ?? 0) * k, (u[2] ?? 0) * k];
const ponto = (u: readonly number[], v: readonly number[]): number => (u[0] ?? 0) * (v[0] ?? 0) + (u[1] ?? 0) * (v[1] ?? 0) + (u[2] ?? 0) * (v[2] ?? 0);
const unitarioDe = (de: readonly number[], para: readonly number[]): V3 => {
  const v = menos(para, de);
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return escala(v, 1 / n);
};
// units-ok: mensagem em mm por contrato do motor (a ferramenta calcula em metros)
const mmTexto = (m: number): string => String(Math.round(m * 10000) / 10).replace('.', ',');

/**
 * Nó (joelho, tê aberto etc.) que absorve a diferença `m` entre os deslocamentos dos dois trechos: o ponto onde as duas retas deslocadas se
 * cruzam, desde que `m` esteja no plano dos dois trechos (joelho entre o horizontal e a prumada: o desnível vira comprimento da prumada).
 * `null` se `m` está fora do plano ou se os trechos são paralelos.
 */
function noQueAbsorve(base: readonly number[], u: V3, w: V3, m: V3): V3 | null {
  const uw = ponto(u, w);
  const det = 1 - uw * uw;
  if (det < 1e-6) return null;
  // t u - t' w = m (mínimos quadrados no plano de u e w)
  const b1 = ponto(u, m);
  const b2 = -ponto(w, m);
  const t = (b1 + uw * b2) / det;
  const tl = (uw * b1 + b2) / det;
  const resto = menos(m, menos(escala(u, t), escala(w, tl)));
  return Math.hypot(resto[0], resto[1], resto[2]) < 1e-6 ? mais(base, escala(u, t)) : null;
}

/**
 * Pontos reais de cada trecho da cadeia `pts` (DN em `dns`), com os deslocamentos de eixo das reduções excêntricas. Sem redução excêntrica o
 * resultado é a própria cadeia (mesmos pontos). `fams` = famílias do projeto mais as da biblioteca que as regras citam.
 * Duas pontas fixas que exigem deslocamentos diferentes: o primeiro nó que não é redução e cujo plano contém a diferença a absorve (o joelho
 * sobe ou desce ao longo da prumada); sem nó assim, um trecho único só se inclina até 1° e o resto BLOQUEIA com motivo e sugestão.
 */
export function trechosComExcentrica(p: Project, regras: RegrasConexao | null, fams: Record<string, Familia>, familiaId: string, pts: readonly PontoTubo[], dns: readonly number[]): ChainExcentrica {
  const n = pts.length - 1;
  const crus = (): ChainExcentrica => ({ trechos: pts.slice(0, n).map((q, k) => ({ de: q, para: pts[k + 1] as PontoTubo })) });
  if (!regras || regras.reducao === '' || n < 1) return crus();
  const trecho = (k: number): TrechoEncontro => ({ a: (pts[k] as PontoTubo).xyz, b: (pts[k + 1] as PontoTubo).xyz, dn: dns[k] as number });
  // Deslocamento relativo de cada trecho (o primeiro é 0): cada nó de redução acumula a diferença de eixos da peça.
  const delta: V3[] = [[...ZERO]];
  const rel: V3[] = [[...ZERO]];
  for (let k = 1; k < n; k++) {
    delta.push(deslocamentoDoNo(p, regras, fams, trecho(k - 1), 'b', trecho(k), 'a'));
    rel.push(mais(rel[k - 1] as V3, delta[k] as V3));
  }
  const sa = ancora(p, regras, fams, familiaId, pts[0] as PontoTubo, trecho(0), 'a');
  const sb = ancora(p, regras, fams, familiaId, pts[n] as PontoTubo, trecho(n - 1), 'b');
  const base: V3 = sa ?? (sb ? menos(sb, rel[n - 1] as V3) : [...ZERO]);
  const sh = rel.map((r) => mais(base, r));
  if (sh.every(nulo) && (sb === null || nulo(sb))) return crus();
  // Diferença que as duas pontas fixas não fecham.
  const m: V3 = sa !== null && sb !== null ? menos(sb, sh[n - 1] as V3) : [...ZERO];
  // Ponta que é derivação no meio de um tubo existente pode deslizar ao longo dele, se o deslocamento couber no vão.
  if (!nulo(m)) {
    if (pts[n]?.derivacao && derivacaoPodeDeslizar(p, familiaId, pts[n] as PontoTubo, sh[n - 1] as V3)) {
      m.fill(0);
    } else if (pts[0]?.derivacao && derivacaoPodeDeslizar(p, familiaId, pts[0] as PontoTubo, mais(sh[0] as V3, m))) {
      for (let k = 0; k < n; k++) sh[k] = mais(sh[k] as V3, m);
      m.fill(0);
    }
  }
  const fixo = new Map<number, V3>();
  let inclina = false;
  if (!nulo(m)) {
    let achou = false;
    for (let k = 1; k < n && !achou; k++) {
      if (!nulo(delta[k] as V3)) continue;
      const u = unitarioDe((pts[k - 1] as PontoTubo).xyz, (pts[k] as PontoTubo).xyz);
      const w = unitarioDe((pts[k] as PontoTubo).xyz, (pts[k + 1] as PontoTubo).xyz);
      const no = noQueAbsorve(mais((pts[k] as PontoTubo).xyz, sh[k - 1] as V3), u, w, m);
      if (!no) continue;
      fixo.set(k, no);
      for (let j = k; j < n; j++) sh[j] = mais(sh[j] as V3, m);
      achou = true;
    }
    if (!achou) {
      const L = Math.hypot(...menos((pts[n] as PontoTubo).xyz, (pts[0] as PontoTubo).xyz) as [number, number, number]) || 1;
      if (n > 1 || Math.hypot(m[0], m[1], m[2]) / L > Math.tan((1 * Math.PI) / 180)) {
        const dx = Math.hypot(m[0], m[1], m[2]);
        return { trechos: crus().trechos, bloqueio: { motivo: `A redução excêntrica desloca o eixo do trecho menor ${mmTexto(dx)} mm e os dois pontos já fixam a altura do tubo: o trecho não fecha sem ficar afastado ou torto.`, sugestao: 'Sugestão: acrescente um ponto intermediário (joelho ou prumada) para absorver o desnível, use o DN do outro trecho ou troque o alinhamento da excêntrica (fundo ou topo) no painel do tubo.' } };
      }
      inclina = true;
    }
  }
  const move = (q: PontoTubo, d: V3): PontoTubo => ({ ...q, xyz: mais(q.xyz, d) });
  const em = (q: PontoTubo, xyz: V3): PontoTubo => ({ ...q, xyz });
  const trechos = sh.map((d, k): TrechoDeslocado => {
    const noIni = fixo.get(k);
    const noFim = fixo.get(k + 1);
    return {
      de: noIni ? em(pts[k] as PontoTubo, noIni) : move(pts[k] as PontoTubo, d),
      para: noFim ? em(pts[k + 1] as PontoTubo, noFim) : move(pts[k + 1] as PontoTubo, inclina && k === n - 1 && sb ? sb : d),
    };
  });
  return { trechos };
}

const cacheDx = new Map<string, number>();

/**
 * Maior Dx = (De - Db) / 2 (m) entre os tipos da redução do catálogo do tipo de tubulação (0 se a redução é concêntrica ou não existe). É a
 * folga com que um ponto de partida num tubo já deslocado conta como "a mesma cota" do ponto clicado: o programa mesmo deslocou o eixo.
 */
export function dxMaximoDaReducao(p: Project, regras: RegrasConexao | null): number {
  if (!regras || regras.reducao === '') return 0;
  const guardado = cacheDx.get(regras.reducao);
  if (guardado !== undefined) return guardado;
  const fam = familiaDe(p, regras.reducao);
  let maior = 0;
  for (const t of fam?.tipos ?? []) {
    const r = fam ? resolverFamilia(fam, { tipoId: t.id }) : null;
    const de = r?.env.De;
    const db = r?.env.Db;
    if (typeof de === 'number' && typeof db === 'number') maior = Math.max(maior, (de - db) / 2000);
  }
  if (fam) cacheDx.set(regras.reducao, maior);
  return maior;
}
