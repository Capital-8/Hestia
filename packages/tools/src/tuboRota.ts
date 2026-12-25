import { avaliarDerivacao, avaliarEncontro, curvasVerticaisDe, rolagensDeSecao, dominioDaFamiliaDeTubo, familiasAlternativasDaSerie, familiasDeReducaoEspeciais, planejarCaminhoEmbutido, posicionarConexao, tipoDaFamiliaDeTubo, trechoDeTubo, trechoMinimoDe, type PontoSegmento, type RegrasConexao } from '@hestia/engine';
import { familiaDaBiblioteca, newId, type Component, type Familia, type Project } from '@hestia/model';
import type { ContextoTraco } from './tuboApoio.ts';
import { extremosDoTubo, tuboSob, type PontoTubo } from './tuboGeometria.ts';
import { eixoDaDirecao, eixoOposto, EIXOS, listarCaminhosOrtogonais, planejarCaminhoNaBase, type CaminhoOrtogonal, type Eixo } from './tuboCaminho.ts';
import { semDerivacao, type MeioDeTubo } from './tuboMeio.ts';
import { planejarPrumada, recuosDoJoelho, type ModoCota, type PlanoPrumada } from './tuboPrumada.ts';
import { sugestaoDeBloqueio } from './tuboBloqueio.ts';
import { diametroExterno, viabilidadeDoTrecho } from './tuboViabilidade.ts';
import { desvioEntrePontas } from './tuboDesvio.ts';
import { caminhoDePortaHorizontal, caminhoDePortaVertical } from './tuboPortaVertical.ts';
import { virarForaDaSubida } from './tuboViradaDeSecao.ts';
import { emendarCadeia, recuosDaEmenda } from './tuboBarras.ts';
import { dxMaximoDaReducao, trechosComExcentrica, type TrechoDeslocado } from './tuboExcentrica.ts';
import type { Lang } from './i18n.ts';

/*
 * Rota até o alvo e conferência da cadeia (fase 4, ficha F5; a parte de `planejar` e `verificar` que morava no `tuboTool.ts`).
 * Com um ponto do MEIO de um tubo na origem ou no alvo (derivação: tê ou junção 45° do tipo) o programa calcula a rota candidata:
 * o trecho reto se ele já fecha, senão sequências de trechos nos eixos (mesma busca de `tuboCaminho.ts`) com joelhos de 90° do tipo,
 * saindo do tê perpendicular à corrida (horizontal ao lado ou vertical, subir ou descer) e chegando ao alvo no sentido da porta.
 * Vale a MENOR rota VIÁVEL: menos trechos, depois menor comprimento; viável = as peças do tipo existem em cada nó e `viabilidadeDoTrecho`
 * (trecho mínimo, tubo curto F1, cota da prumada, comprimento máximo) aprova cada trecho com os recuos reais. Declividade diferente de 0
 * mantém o tubo reto inclinado (sem rota). DN do ramal diferente do da corrida: tubo curto de DN da corrida e redução depois do tê.
 */

/** Margem (m) somada ao dobro do recuo da curva para o menor trecho entre dois joelhos, e desvio (m) de U/Z sem curva no catálogo. PROVISÓRIOS, não vêm de catálogo nem de norma: CONFERIR. */
const MARGEM_ENTRE_JOELHOS = 0.02;
const DESVIO_SEM_CURVA = 0.1;
/** Folga (m) somada ao tubo curto do tê até a redução, para a conta não cair no limite exato do mínimo. */
const FOLGA_DO_PE = 0.0005;
/** Seno de 2,5° (tolerância angular das regras): direção perpendicular à corrida. */
const SENO_TOLERANCIA = 0.0436;

/** Ajustes e contexto que a conferência precisa (montados pela ferramenta a cada chamada). */
export interface EntradaRota {
  projeto: Project;
  ctx: ContextoTraco;
  regras: RegrasConexao | null;
  levelId: string;
  dn: number;
  modo: ModoCota;
  declividade: number;
  luvaEmLinha: boolean;
  /** Ficha C8a: o trecho sai e chega de frente para a direção das entradas de caixa e dispositivo (Eletroduto). */
  respeitaEntradas: boolean;
  /** Ficha fix-embutido: entre pontos da mesma parede, correr embutido dentro da espessura (padrão do Eletroduto). */
  embutido?: boolean;
  /** Idioma dos avisos da conferência (padrão pt). */
  lang?: Lang;
}

/** Cadeia de pontos e o DN de cada trecho (`dns.length === pts.length - 1`). */
export interface PlanoCadeia {
  pts: PontoTubo[];
  dns: number[];
}

/** Bloqueio com motivo, sugestão e se a sugestão entra na fala do clique. */
export interface BloqueioRota {
  motivo: string;
  sugestao: string | null;
  naFala: boolean;
}

/** Resultado de `TuboTool.verificar`: o bloqueio ou a cadeia de pontos, as instâncias e o DN de cada trecho. */
export interface Verificacao {
  bloqueio: BloqueioRota | null;
  pts: PontoTubo[];
  cadeia: Array<Component | null>;
  dns?: number[];
  /**
   * Pontos REAIS de cada trecho (ficha B6b): `pts` são os pontos clicados (o eixo do projeto) e aqui entram os deslocamentos de eixo das reduções
   * excêntricas. Sem excêntrica são os mesmos pontos de `pts`. Ausente quando a verificação bloqueou antes de montar a cadeia.
   */
  trechos?: TrechoDeslocado[];
}

const iguais = (x: number, y: number): boolean => Math.abs(x - y) <= 0.5;
const dist = (u: readonly number[], v: readonly number[]): number => Math.hypot((u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0), (u[2] ?? 0) - (v[2] ?? 0));

function unitario(u: readonly number[], v: readonly number[]): [number, number, number] {
  const n = dist(u, v) || 1;
  return [((v[0] ?? 0) - (u[0] ?? 0)) / n, ((v[1] ?? 0) - (u[1] ?? 0)) / n, ((v[2] ?? 0) - (u[2] ?? 0)) / n];
}

/**
 * Caminhos ortogonais candidatos para o traçado que sai e chega DE FRENTE às portas (ficha C8a/F5). Devolve os pontos
 * intermediários de cada alternativa, na ordem de preferência (menos trechos, menor comprimento, `modo`); vazio quando as pontas
 * não têm direção (o plano de sempre resolve) ou quando nenhum caminho existe. A ferramenta testa cada alternativa com as peças e
 * os recuos reais: o primeiro caminho "mais curto" pode não caber nas curvas, e o próximo (ex.: sair pela lateral e contornar a
 * caixa) é que é viável.
 */
function caminhosComEntradas(e: EntradaRota, a: PontoTubo, b: PontoTubo): Array<{ modo: ModoCota; intermediarios: PontoSegmento[] }> {
  const saida = a.direcao ? eixoDaDirecao(a.direcao) : null;
  const dirB = b.direcao ? eixoDaDirecao(b.direcao) : null;
  const obliquo = Boolean((a.direcao && !saida) || (b.direcao && !dirB));
  if (!(saida || dirB || obliquo) || (!(e.respeitaEntradas || obliquo)) || e.declividade !== 0 || e.modo === 'diagonal') return [];
  const [r0, r1] = recuosDoJoelho(e.projeto, e.regras, e.dn, [0, 0, 0], [1, 0, 0], [1, 1, 0]);
  const recuo = Math.max(r0, r1);
  const minimo = recuo > 0 ? 2 * recuo + MARGEM_ENTRE_JOELHOS : 0.05;
  const desvio = recuo > 0 ? Math.max(3 * recuo, minimo) : DESVIO_SEM_CURVA;
  if (obliquo) {
    const caminho = planejarCaminhoNaBase(a.xyz, b.xyz, a.direcao ?? null, b.direcao ?? null, e.modo, minimo, desvio);
    return caminho ? [{ modo: e.modo, intermediarios: caminho.intermediarios }] : [];
  }
  const out: Array<{ modo: ModoCota; intermediarios: PontoSegmento[] }> = [];
  const vistos = new Set<string>();
  for (const modo of ['subir_primeiro', 'andar_primeiro'] as const) {
    for (const c of listarCaminhosOrtogonais(a.xyz, b.xyz, saida ? [saida] : null, dirB ? [eixoOposto(dirB)] : null, modo, minimo, desvio, 12)) {
      const chave = c.intermediarios.map((q) => q.map((v) => Math.round(v * 1000)).join(',')).join('|');
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      out.push({ modo, intermediarios: c.intermediarios });
    }
  }
  return out;
}

/** Plano do trecho sem derivação. Com entrada de caixa ou dispositivo numa ponta (ficha C8a) o caminho é calculado em 90° respeitando a direção dela; sem caminho cai no plano de sempre, com aviso. */
export function planoSemDerivacao(e: EntradaRota, a: PontoTubo, b: PontoTubo, avisos: string[]): PlanoPrumada {
  const candidatos = caminhosComEntradas(e, a, b);
  if (candidatos.length > 0) return { bloqueio: null, intermediarios: candidatos[0]!.intermediarios };
  const saida = a.direcao ? eixoDaDirecao(a.direcao) : null;
  const dirB = b.direcao ? eixoDaDirecao(b.direcao) : null;
  const obliquo = Boolean((a.direcao && !saida) || (b.direcao && !dirB));
  if ((saida || dirB || obliquo) && (e.respeitaEntradas || obliquo) && e.declividade === 0 && e.modo !== 'diagonal') {
    avisos.push('Sem caminho em 90° que respeite a direção das entradas: o trecho foi ligado direto e a rede pode acusar ligação incompatível.');
  }
  return planejarPrumada(a.xyz, b.xyz, e.modo, e.declividade, e.ctx.familia.id, e.regras, b.patamar);
}

/** Famílias do projeto mais as da biblioteca que as regras citam (a conta de recuo vale antes de a conexão estar gravada). */
export function familiasDasRegras(p: Project, regras: RegrasConexao): Record<string, Familia> {
  const fams: Record<string, Familia> = {};
  for (const id of [...Object.values(regras), ...curvasVerticaisDe([regras.curva90, regras.curva45]), ...familiasDeReducaoEspeciais(regras.tubo), ...familiasAlternativasDaSerie(regras.tubo)]) {
    const f = id !== '' ? (p.componentFamilies?.[id] ?? familiaDaBiblioteca(id)) : undefined;
    if (f) fams[id] = f;
  }
  return { ...fams, ...(p.componentFamilies ?? {}) };
}

/** Recuo (m) do ramal no tê ou na junção de `sob` em `xyz` para o ramal na direção `dir` e bitola `dnRamal`; null se não há peça para o ângulo. */
function recuoDaDerivacao(p: Project, regras: RegrasConexao, sob: MeioDeTubo, xyz: readonly number[], dir: readonly number[], dnRamal: number): number | null {
  const fim: PontoSegmento = [(xyz[0] ?? 0) + (dir[0] ?? 0), (xyz[1] ?? 0) + (dir[1] ?? 0), (xyz[2] ?? 0) + (dir[2] ?? 0)];
  const dominio = dominioDaFamiliaDeTubo(sob.c.familyId, p) ?? undefined;
  const r = avaliarDerivacao({ a: sob.ext.a, b: sob.ext.b, dn: sob.ext.dn, ...(dominio ? { dominio } : {}) }, [xyz[0] ?? 0, xyz[1] ?? 0, xyz[2] ?? 0], { a: [xyz[0] ?? 0, xyz[1] ?? 0, xyz[2] ?? 0], b: fim, dn: dnRamal, ...(dominio ? { dominio } : {}) }, 'a', regras);
  const fam = r.conexao ? (p.componentFamilies?.[r.conexao.familiaId] ?? familiaDaBiblioteca(r.conexao.familiaId)) : undefined;
  const pos = r.conexao && fam ? posicionarConexao(fam, [xyz[0] ?? 0, xyz[1] ?? 0, xyz[2] ?? 0], r.conexao) : null;
  return pos ? (pos.recuos[2] ?? 0) : null;
}

/** Bloqueio de derivação em tipo que não deriva (corrugado; rígido sem tê); null se pode ou se nenhum ponto é derivação. */
export function bloqueioDeDerivacao(ctx: ContextoTraco, regras: RegrasConexao | null, a: PontoTubo, b: PontoTubo): Verificacao | null {
  if (!a.derivacao && !b.derivacao) return null;
  const sem = semDerivacao(ctx.familia.id, regras, ctx.pontas.inicio.dominio);
  return sem ? { bloqueio: { motivo: sem.motivo, sugestao: sem.sugestao, naFala: true }, pts: [a, b], cadeia: [] } : null;
}

/** Peça que falta num nó da cadeia (derivação sem peça para o ângulo, joelho ou redução que o tipo não tem); `null` se todos os nós têm peça. */
function pecaFaltando(e: EntradaRota, plano: PlanoCadeia, fams: Record<string, Familia>): BloqueioRota | null {
  const regras = e.regras;
  if (!regras) return null;
  const { pts, dns } = plano;
  const n = pts.length;
  const dominio = e.ctx.pontas.inicio.dominio;
  const falta = (motivo: string | null, sugestao: string | null = null): BloqueioRota => ({ motivo: motivo ?? 'Sem conexão para este encontro.', sugestao, naFala: true });
  for (const [ponta, pt] of [['a', pts[0]], ['b', pts[n - 1]]] as const) {
    if (!pt?.derivacao) continue;
    const sob = tuboSob(e.projeto, e.ctx.familia.id, pt.xyz, 1e-6, 1e-6);
    if (!sob) continue;
    const k = ponta === 'a' ? 0 : n - 2;
    const secao = e.ctx.secaoDuto ? { secao: e.ctx.secaoDuto } : {};
    const r = avaliarDerivacao({ a: sob.ext.a, b: sob.ext.b, dn: sob.ext.dn, dominio, ...(sob.ext.secao ? { secao: sob.ext.secao } : {}) }, pt.xyz, { a: (pts[k] as PontoTubo).xyz, b: (pts[k + 1] as PontoTubo).xyz, dn: dns[k] as number, dominio, ...secao }, ponta, regras);
    if (!r.conexao) return falta(r.aviso);
  }
  for (let k = 1; k < n - 1; k++) {
    const p0 = (pts[k - 1] as PontoTubo).xyz;
    const p1 = (pts[k] as PontoTubo).xyz;
    const p2 = (pts[k + 1] as PontoTubo).xyz;
    const secao = e.ctx.secaoDuto ? { secao: e.ctx.secaoDuto } : {};
    const r = avaliarEncontro({ a: p0, b: p1, dn: dns[k - 1] as number, dominio, ...secao }, 'b', { a: p1, b: p2, dn: dns[k] as number, dominio, ...secao }, 'a', regras, fams);
    if (!r.conexao) return falta(r.aviso, iguais(dns[k - 1] as number, dns[k] as number) ? null : `Sugestão: mudar o DN do trecho para o da corrida (DN ${dns[k - 1]}).`);
  }
  return null;
}

/**
 * Confere a cadeia SEM gravar (o clique e a prévia usam a mesma conta): cria as instâncias, confere as peças dos nós (`exigirPecas`) e a
 * viabilidade de cada trecho com os recuos reais dos joelhos, do tê e da redução. Devolve o bloqueio com motivo e sugestão, ou a cadeia.
 */
export function conferirCadeia(e: EntradaRota, plano0: PlanoCadeia, avisos: string[], exigirPecas: boolean): Verificacao {
  // Ficha F6b: o trecho maior que a barra do tipo ganha os pontos de emenda; sem emenda possível, bloqueia com motivo e sugestão.
  const emendado = emendarCadeia(e, virarForaDaSubida(e, plano0, avisos));
  if ('motivo' in emendado) return { bloqueio: emendado, pts: plano0.pts, cadeia: [], dns: plano0.dns };
  const plano = emendado.plano;
  avisos.push(...emendado.avisos);
  const { pts, dns } = plano;
  const a = pts[0] as PontoTubo;
  const b = pts[pts.length - 1] as PontoTubo;
  // Redução excêntrica (B6b): só calcula se há nó com bitola diferente ou ponta ligada a tubo existente.
  const talvezExcentrica = e.regras !== null && e.regras.reducao !== '' && (dns.some((d) => !iguais(d, dns[0] as number)) || a.alvo !== null || b.alvo !== null);
  const excentrica = trechosComExcentrica(e.projeto, talvezExcentrica ? e.regras : null, talvezExcentrica && e.regras ? familiasDasRegras(e.projeto, e.regras) : {}, e.ctx.familia.id, pts, dns);
  const trechos = excentrica.trechos;
  if (excentrica.bloqueio) return { bloqueio: { ...excentrica.bloqueio, naFala: true }, pts, cadeia: [], dns };
  const valoresDuto = e.ctx.secaoDuto ? { valores: { L: e.ctx.secaoDuto.L, A: e.ctx.secaoDuto.A } } : {};
  const cadeia = trechos.map((t, k) => trechoDeTubo(t.de.xyz, t.para.xyz, e.ctx.familia, dns[k] as number, { id: newId('cm'), levelId: e.levelId, ...valoresDuto }));
  if (cadeia.some((c) => !c)) return { bloqueio: null, pts, cadeia, dns, trechos };
  // Calha, leito e duto retangular: os trechos em pé acompanham o lado de cima dos de planta; se dois vizinhos pedem lados
  // diferentes (virar para o lado no topo ou no pé de uma subida), não existe peça.
  const novos = cadeia as Component[];
  const rolagem = rolagensDeSecao([...Object.values(e.projeto.elements), ...novos]);
  if (novos.some((c) => rolagem.torcidos.has(c.id))) return { bloqueio: { motivo: 'A seção teria de torcer: calha, leito e duto retangular não viram para o lado numa subida ou descida.', sugestao: 'Sugestão: faça a curva em planta antes de subir ou descer (ou siga na mesma direção).', naFala: true }, pts, cadeia, dns, trechos };
  for (const c of novos) {
    const giro = rolagem.giros.get(c.id);
    if (giro !== undefined) c.inclinacao = [c.inclinacao?.[0] ?? 0, giro];
  }
  if (exigirPecas && e.regras) {
    const falta = pecaFaltando(e, plano, familiasDasRegras(e.projeto, e.regras));
    if (falta) return { bloqueio: falta, pts, cadeia, dns, trechos };
  }
  const regras = e.regras;
  const derivando = a.derivacao === true || b.derivacao === true;
  const joelhos = pts.map((q, k) => (k > 0 && k < pts.length - 1 ? (q.emenda === 'luva' ? (recuosDaEmenda(e.projeto, regras, dns[k - 1] as number) ?? ([0, 0] as [number, number])) : q.emenda === 'bolsa_direta' || q.emenda === 'sem_peca' ? ([0, 0] as [number, number]) : recuosDoJoelho(e.projeto, regras, dns[k - 1] as number, (pts[k - 1] as PontoTubo).xyz, q.xyz, (pts[k + 1] as PontoTubo).xyz, dns[k])) : ([0, 0] as [number, number])));
  const viabilidade = (de: PontoTubo, para: PontoTubo, dn: number, recuos?: { a: number; b: number }) => viabilidadeDoTrecho(e.projeto, e.ctx.familia, e.ctx.pontas.inicio.dominio, regras, dn, de, para, recuos, e.luvaEmLinha, e.ctx.secaoDuto);
  for (let k = 0; k < cadeia.length; k++) {
    const viab = viabilidade((trechos[k] as TrechoDeslocado).de, (trechos[k] as TrechoDeslocado).para, dns[k] as number, { a: (joelhos[k] as [number, number])[1], b: (joelhos[k + 1] as [number, number])[0] });
    if (viab.bloqueio) {
      let sugestao = sugestaoDeBloqueio(regras, viab.codigo, a, b, viab.faltam, (c) => viabilidade(a, c, dns[0] as number).bloqueio === null);
      if (!sugestao && derivando && (viab.codigo === 'trecho_curto' || viab.codigo === 'conexoes_se_tocam')) sugestao = 'Sugestão: derive mais longe das conexões vizinhas ou alongue o trecho.';
      return { bloqueio: { motivo: viab.bloqueio, sugestao, naFala: true }, pts, cadeia, dns, trechos };
    }
    avisos.push(...viab.avisos);
  }
  return { bloqueio: null, pts, cadeia, dns, trechos };
}

/** Quadro da rota: gira o mundo em torno de `o` para o eixo X ficar ao longo da corrida (os joelhos de 90° valem em qualquer ângulo de tubo). */
interface Quadro {
  cs: number;
  sn: number;
  o: readonly number[];
}

const paraQuadro = (q: Quadro, p: readonly number[]): PontoSegmento => [q.cs * ((p[0] ?? 0) - (q.o[0] ?? 0)) + q.sn * ((p[1] ?? 0) - (q.o[1] ?? 0)), -q.sn * ((p[0] ?? 0) - (q.o[0] ?? 0)) + q.cs * ((p[1] ?? 0) - (q.o[1] ?? 0)), p[2] ?? 0];
const doQuadro = (q: Quadro, p: readonly number[]): [number, number, number] => [(q.o[0] ?? 0) + q.cs * (p[0] ?? 0) - q.sn * (p[1] ?? 0), (q.o[1] ?? 0) + q.sn * (p[0] ?? 0) + q.cs * (p[1] ?? 0), p[2] ?? 0];
const eixoMundo = (q: Quadro, e: Eixo): [number, number, number] => [q.cs * e[0] - q.sn * e[1], q.sn * e[0] + q.cs * e[1], e[2]];

/** Sentidos do quadro perpendiculares à corrida (o ramal de um tê); a bitola e o lado do ramal decidem o resto. */
function perpendiculares(q: Quadro, sob: MeioDeTubo): Eixo[] {
  const c = unitario(sob.ext.a, sob.ext.b);
  return EIXOS.filter((e) => Math.abs(eixoMundo(q, e).reduce((s, v, i) => s + v * (c[i] as number), 0)) <= SENO_TOLERANCIA);
}

/** Sentido de uma direção do mundo no quadro, ou null se não é um eixo dele. */
function eixoNoQuadro(q: Quadro, d: readonly number[]): Eixo | null {
  return eixoDaDirecao([q.cs * (d[0] ?? 0) + q.sn * (d[1] ?? 0), -q.sn * (d[0] ?? 0) + q.cs * (d[1] ?? 0), d[2] ?? 0]);
}

/** Caminhos em eixos de `a` a `b` com as saídas e chegadas permitidas pelo tê (corrida perpendicular) e pelas portas com direção. */
export function rotasEmEixos(e: EntradaRota, a: PontoTubo, b: PontoTubo, sobA: MeioDeTubo | null, sobB: MeioDeTubo | null): PlanoCadeia[] {
  const regras = e.regras;
  const corrida = sobA ?? sobB;
  if (!regras || !corrida) return [];
  const th = Math.atan2(corrida.ext.b[1] - corrida.ext.a[1], corrida.ext.b[0] - corrida.ext.a[0]);
  const q: Quadro = { cs: Math.cos(th), sn: Math.sin(th), o: a.xyz };
  let saidas: readonly Eixo[] | null = null;
  let chegadas: readonly Eixo[] | null = null;
  if (a.derivacao && sobA) saidas = perpendiculares(q, sobA);
  else if (a.direcao) saidas = [eixoNoQuadro(q, a.direcao)].filter((x): x is Eixo => x !== null);
  if (b.derivacao && sobB) chegadas = perpendiculares(q, sobB);
  else if (b.direcao) chegadas = [eixoNoQuadro(q, b.direcao)].filter((x): x is Eixo => x !== null).map(eixoOposto);
  if ((saidas && saidas.length === 0) || (chegadas && chegadas.length === 0)) return [];
  const lateral: [number, number, number] = [-q.sn, q.cs, 0];
  const rTe = Math.max(sobA ? (recuoDaDerivacao(e.projeto, regras, sobA, a.xyz, lateral, e.dn) ?? 0) : 0, sobB ? (recuoDaDerivacao(e.projeto, regras, sobB, b.xyz, lateral, e.dn) ?? 0) : 0);
  const [r0, r1] = recuosDoJoelho(e.projeto, regras, e.dn, [0, 0, 0], [1, 0, 0], [1, 1, 0]);
  const recuo = Math.max(r0, r1, rTe);
  const minimo = recuo > 0 ? 2 * recuo + MARGEM_ENTRE_JOELHOS : 0.05;
  // O desvio em U/Z é um trecho entre dois joelhos: nunca menor que o mínimo (bitola pequena: 3×recuo fica abaixo).
  const desvio = recuo > 0 ? Math.max(3 * recuo, minimo) : DESVIO_SEM_CURVA;
  const lista = (piso: number): CaminhoOrtogonal[] => listarCaminhosOrtogonais(paraQuadro(q, a.xyz), paraQuadro(q, b.xyz), saidas, chegadas, e.modo, piso, desvio);
  let caminhos = lista(minimo);
  // Desvio em U ou Z só quando as direções das portas o exigem: senão o trecho curto ou longo demais pediria ajuste do ponto, não um zigue-zague.
  // Caminho reto que só falha no trecho mínimo fica na lista (a conferência explica); o desvio entra quando nenhum caminho reto existe.
  let retos = caminhos.filter((c) => !c.desvio);
  if (retos.length === 0) retos = lista(0.001).filter((c) => !c.desvio);
  if (retos.length > 0) caminhos = retos;
  return (retos.length > 0 ? retos : caminhos).map((c) => {
    const pts: PontoTubo[] = [a, ...c.intermediarios.map((p): PontoTubo => ({ xyz: doQuadro(q, p), alvo: null })), b];
    return { pts, dns: pts.slice(1).map(() => e.dn) };
  });
}

/**
 * Comprimento (m) do tubo curto de DN da corrida entre o tê e a redução do ramal: recuo do tê + recuo da redução (lado grande) + o tubo
 * mínimo do tipo (F1) e, se maior, o diâmetro externo (a prumada pede). Bloqueio se o tipo não tem redução ou não tem o par de bitolas.
 */
function comprimentoDoPe(e: EntradaRota, fams: Record<string, Familia>, sob: MeioDeTubo, xyz: readonly number[], dir: readonly number[]): number | BloqueioRota {
  const regras = e.regras as RegrasConexao;
  const dnC = sob.ext.dn;
  const sugestao = `Sugestão: mudar o DN do trecho para ${dnC} (o da corrida) ou escolher um tipo com redução desse par.`;
  if (regras.reducao === '') return { motivo: `Este tipo de tubulação não tem redução: o ramal (DN ${e.dn}) precisa ter o DN da corrida (DN ${dnC}).`, sugestao, naFala: true };
  const mais = (s: number): PontoSegmento => [(xyz[0] ?? 0) + (dir[0] ?? 0) * s, (xyz[1] ?? 0) + (dir[1] ?? 0) * s, (xyz[2] ?? 0) + (dir[2] ?? 0) * s];
  const dominio = e.ctx.pontas.inicio.dominio;
  const r = avaliarEncontro({ a: mais(-1), b: mais(0), dn: dnC, dominio }, 'b', { a: mais(0), b: mais(1), dn: e.dn, dominio }, 'a', regras, fams);
  if (!r.conexao || r.conexao.tipo !== 'reducao') return { motivo: r.aviso ?? `Não há redução de DN ${dnC} para DN ${e.dn} neste tipo de tubulação.`, sugestao, naFala: true };
  const te = recuoDaDerivacao(e.projeto, regras, sob, xyz, dir, dnC) ?? 0;
  const [grande] = recuosDoJoelho(e.projeto, regras, dnC, mais(-1), mais(0), mais(1), e.dn);
  const minimo = trechoMinimoDe(tipoDaFamiliaDeTubo(e.ctx.familia.id)) / 1000;
  return Math.max(te + grande + minimo + FOLGA_DO_PE, diametroExterno(e.ctx.familia, dnC) / 1000 + FOLGA_DO_PE);
}

/** Planta o tubo curto + redução nas pontas em derivação cujo DN da corrida difere do ramal (a cadeia ganha um trecho de DN da corrida). */
export function comPes(e: EntradaRota, plano: PlanoCadeia, sobA: MeioDeTubo | null, sobB: MeioDeTubo | null, fams: Record<string, Familia>): PlanoCadeia | BloqueioRota {
  let { pts, dns } = plano;
  const curto = (nome: string, ls: number, len: number): BloqueioRota => ({ motivo: `Trecho curto demais: o ${nome} do ramal tem ${Math.round(len * 1000)} mm e o tubo curto mais a redução precisam de ${Math.round(ls * 1000)} mm.`, sugestao: 'Sugestão: afaste o ponto final ou use o DN da corrida.', naFala: true });
  if (sobA && !iguais(sobA.ext.dn, dns[0] as number)) {
    const dir = unitario((pts[0] as PontoTubo).xyz, (pts[1] as PontoTubo).xyz);
    const ls = comprimentoDoPe(e, fams, sobA, (pts[0] as PontoTubo).xyz, dir);
    if (typeof ls !== 'number') return ls;
    const len = dist((pts[0] as PontoTubo).xyz, (pts[1] as PontoTubo).xyz);
    if (ls >= len - 1e-4) return curto('primeiro trecho', ls, len);
    const p = (pts[0] as PontoTubo).xyz;
    pts = [pts[0] as PontoTubo, { xyz: [p[0] + dir[0] * ls, p[1] + dir[1] * ls, p[2] + dir[2] * ls], alvo: null }, ...pts.slice(1)];
    dns = [sobA.ext.dn, ...dns];
  }
  if (sobB && !iguais(sobB.ext.dn, dns[dns.length - 1] as number)) {
    const n = pts.length;
    const p = (pts[n - 1] as PontoTubo).xyz;
    const dir = unitario(p, (pts[n - 2] as PontoTubo).xyz);
    const ls = comprimentoDoPe(e, fams, sobB, p, dir);
    if (typeof ls !== 'number') return ls;
    const len = dist(p, (pts[n - 2] as PontoTubo).xyz);
    if (ls >= len - 1e-4) return curto('último trecho', ls, len);
    pts = [...pts.slice(0, n - 1), { xyz: [p[0] + dir[0] * ls, p[1] + dir[1] * ls, p[2] + dir[2] * ls], alvo: null }, pts[n - 1] as PontoTubo];
    dns = [...dns, sobB.ext.dn];
  }
  return { pts, dns };
}

/**
 * Verificação de um trecho com derivação na origem, no alvo ou nos dois: a MENOR rota viável (reta quando ela já fecha, senão em eixos).
 * Mantém o motivo da primeira rota em eixos que falhou (a mais curta) para a prévia vermelha e a fala.
 */
function verificarComDerivacao(e: EntradaRota, a: PontoTubo, b: PontoTubo, avisos: string[]): Verificacao {
  const regras = e.regras as RegrasConexao;
  const fam = e.ctx.familia.id;
  const sobA = a.derivacao ? tuboSob(e.projeto, fam, a.xyz, 1e-6, 1e-6) : null;
  const sobB = b.derivacao ? tuboSob(e.projeto, fam, b.xyz, 1e-6, 1e-6) : null;
  const fams = familiasDasRegras(e.projeto, regras);
  const planos: Array<{ plano: PlanoCadeia; reta: boolean }> = [];
  const reta = planejarPrumada(a.xyz, b.xyz, e.modo, e.declividade, fam, e.regras, b.patamar);
  const pts = [a, ...(reta.intermediarios ?? []).map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })), b];
  if (reta.bloqueio === null && (pts.length === 2 || (e.declividade !== 0 && b.patamar !== undefined))) planos.push({ plano: { pts, dns: pts.slice(1).map(() => e.dn) }, reta: true });
  if (e.declividade === 0) planos.push(...rotasEmEixos(e, a, b, sobA, sobB).map((plano) => ({ plano, reta: false })));
  let erroReta: Verificacao | null = null;
  let erroRota: Verificacao | null = null;
  for (const { plano, reta: ehReta } of planos) {
    const comPe = comPes(e, plano, sobA, sobB, fams);
    const avisosDoPlano: string[] = [];
    const v: Verificacao = 'motivo' in comPe ? { bloqueio: comPe, pts: plano.pts, cadeia: [], dns: plano.dns } : conferirCadeia(e, comPe, avisosDoPlano, true);
    if (!v.bloqueio) {
      avisos.push(...avisosDoPlano);
      return v;
    }
    if (ehReta) erroReta ??= v;
    else erroRota ??= v;
  }
  const semRota: Verificacao = { bloqueio: { motivo: 'Não há rota com os joelhos do tipo entre os dois pontos: o ramal sai do tê perpendicular ao tubo (ao lado, subindo ou descendo) e chega de frente para a porta.', sugestao: 'Sugestão: mude a cota ou clique um ponto intermediário.', naFala: true }, pts: [a, b], cadeia: [] };
  if (!erroRota && !erroReta && reta.bloqueio) return { bloqueio: { motivo: reta.bloqueio, sugestao: null, naFala: false }, pts: [], cadeia: [] };
  return erroRota ?? erroReta ?? semRota;
}

/** DN (mm) do tubo da mesma família a que a ponta `pt` está presa (tubo aberto ou meio de tubo); `null` se não é tubo (dispositivo, caixa) ou a ponta é livre. */
function dnDaPonta(e: EntradaRota, pt: PontoTubo): number | null {
  if (pt.derivacao) return tuboSob(e.projeto, e.ctx.familia.id, pt.xyz, 1e-6, 1e-6)?.ext.dn ?? null;
  const o = pt.alvo ? e.projeto.elements[pt.alvo.componentId] : undefined;
  if (!o || !('familyId' in o) || typeof o.familyId !== 'string') return null;
  const domO = dominioDaFamiliaDeTubo(o.familyId, e.projeto);
  const mesmoSistema = domO === null ? o.familyId === e.ctx.familia.id : domO === e.ctx.pontas.inicio.dominio;
  return mesmoSistema ? (extremosDoTubo(e.projeto, o as Component)?.dn ?? null) : null;
}

/**
 * Redução excêntrica (ficha B6b): as duas pontas presas a tubos, com bitola diferente da do trecho, podem diferir em cota só porque o programa
 * deslocou o eixo de um dos tubos (Dx do catálogo por redução). Esse desnível não é prumada: o planejamento trata as pontas no mesmo nível
 * (a ponta que NÃO é derivação sobe ou desce no plano, só no plano) e `trechosComExcentrica` fecha com o eixo real. Fora disso devolve as pontas como vieram.
 */
function nivelarPontas(e: EntradaRota, a: PontoTubo, b: PontoTubo): { a: PontoTubo; b: PontoTubo } {
  const regras = e.regras;
  const dz = b.xyz[2] - a.xyz[2];
  const presa = (q: PontoTubo): boolean => q.derivacao === true || q.alvo !== null;
  if (!regras || regras.reducao === '' || !presa(a) || !presa(b) || Math.abs(dz) < 1e-4 || e.declividade !== 0) return { a, b };
  const dx = dxMaximoDaReducao(e.projeto, regras);
  if (dx <= 0 || Math.abs(dz) > 2 * dx + 1e-4) return { a, b };
  const dns = [dnDaPonta(e, a), dnDaPonta(e, b)];
  if (dns.every((d) => d === null || iguais(d, e.dn))) return { a, b };
  const moveB = !b.derivacao;
  return moveB ? { a, b: { ...b, xyz: [b.xyz[0], b.xyz[1], a.xyz[2]] } } : { a: { ...a, xyz: [a.xyz[0], a.xyz[1], b.xyz[2]] }, b };
}

/**
 * Verificação do trecho `a`→`b` (a conta única do clique e da prévia). Com ponto do meio de tubo: derivação e rota até o alvo; sem ele,
 * o plano de sempre (prumada, entradas de caixa) conferido por `conferirCadeia`.
 */
export function verificarTraco(e: EntradaRota, a0: PontoTubo, b0: PontoTubo, avisos: string[]): Verificacao {
  const { a, b } = nivelarPontas(e, a0, b0);
  const impossivel = bloqueioDeDerivacao(e.ctx, e.regras, a, b);
  if (impossivel) return impossivel;
  const entradaDaBoca = { projeto: e.projeto, familia: e.ctx.familia, regras: e.regras, dn: e.dn, declividade: e.declividade };
  const boca = e.respeitaEntradas ? null : (caminhoDePortaVertical(entradaDaBoca, a, b) ?? caminhoDePortaHorizontal(entradaDaBoca, a, b));
  if (boca) return conferirCadeia(e, { pts: boca, dns: boca.slice(1).map(() => e.dn) }, avisos, true);
  // Ficha F6b: duas pontas de tubo de eixos paralelos e deslocados se ligam por um desvio com duas curvas.
  const desvio = desvioEntrePontas(e, a, b);
  if (desvio && 'motivo' in desvio) return { bloqueio: desvio, pts: [a, b], cadeia: [] };
  if (desvio) {
    const pts: PontoTubo[] = [a, ...desvio.pontos, b];
    avisos.push(`Desvio entre os eixos com ${desvio.modo === 'duas_curvas_45' ? 'duas curvas de 45°' : 'duas curvas de 90°'}.`);
    return conferirCadeia(e, { pts, dns: pts.slice(1).map(() => e.dn) }, avisos, true);
  }
  if ((a.derivacao || b.derivacao) && e.regras) return verificarComDerivacao(e, a, b, avisos);
  // Eletroduto entre dois pontos da MESMA parede: tenta primeiro a rota embutida dentro da espessura, sem arranque fixo para
  // fora da face (ficha fix-embutido). Se ela não couber nas peças do tipo, segue pelo plano de sempre.
  if (e.respeitaEntradas && e.embutido !== false && e.ctx.pontas.inicio.dominio === 'eletroduto' && e.declividade === 0 && e.modo !== 'diagonal') {
    const embutido = planejarCaminhoEmbutido(e.projeto, e.levelId, a, b);
    if (embutido && embutido.pontos.length >= 2) {
      const pts: PontoTubo[] = embutido.pontos.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null }));
      const avisosEmbutido: string[] = [];
      const v = conferirCadeia(e, { pts, dns: pts.slice(1).map(() => e.dn) }, avisosEmbutido, false);
      if (!v.bloqueio) {
        avisos.push(...avisosEmbutido);
        return v;
      }
    }
  }
  // Traçado que sai e chega de frente para as portas: testa as alternativas em 90° com as peças e os recuos reais (a primeira
  // pode não caber e a seguinte, contornando a caixa, caber). Sem nenhuma, cai no plano de sempre com o aviso histórico.
  const candidatosEntradas = caminhosComEntradas(e, a, b);
  if (candidatosEntradas.length > 0) {
    let primeiro: Verificacao | null = null;
    for (const c of candidatosEntradas) {
      const pts: PontoTubo[] = [a, ...c.intermediarios.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })), b];
      const avisosCaminho: string[] = [];
      const v = conferirCadeia(e, { pts, dns: pts.slice(1).map(() => e.dn) }, avisosCaminho, false);
      if (!v.bloqueio) {
        avisos.push(...avisosCaminho);
        return v;
      }
      primeiro ??= v;
    }
    if (primeiro) return primeiro;
  }
  const plano = planoSemDerivacao(e, a, b, avisos);
  if (plano.bloqueio !== null) return { bloqueio: { motivo: plano.bloqueio, sugestao: sugestaoDeBloqueio(e.regras, 'angulo', a, b, undefined, () => true), naFala: false }, pts: [], cadeia: [] };
  const pts: PontoTubo[] = [a, ...plano.intermediarios.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })), b];
  return conferirCadeia(e, { pts, dns: pts.slice(1).map(() => e.dn) }, avisos, false);
}
