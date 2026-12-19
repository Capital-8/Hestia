import { pointInPolygon, type Vec2 } from '@hestia/geom';
import {
  ambientePlaca,
  ceilingPolygon,
  ceilingsOnLevel,
  ceilingTypeThickness,
  isComponent,
  levelElevation,
  notaDe,
  peDireitoDoNivel,
  wallBaseElevation,
  wallMaxHeight,
  type Component,
  type ConteudoPlaca,
  type Familia,
  type HospedeiroDePeca,
  type Id,
  type MontagemPlaca,
  type Project,
  type Wall,
} from '@hestia/model';
import { levelFrames } from '../resolve.ts';
import { portaNoPonto, portasDoNivel, type PortaDoNivel } from '../preventivo/portas.ts';
import { resolverComponente } from './instancia.ts';

/*
 * POSICIONAMENTO DAS PLACAS DE SINALIZAÇÃO (ficha placas posição).
 * A placa gruda na FACE da parede mais próxima (nunca dentro dela), virada para o lado do cursor, na altura da nota editável
 * incendio.placa.altura (1,80 m padrão para orientação e equipamentos). A montagem escolhe a regra:
 * - parede/bandeira: face mais próxima; bandeira fica perpendicular à parede;
 * - sobre_porta: centralizada no vão, base até 100 mm acima da verga; sem espaço sob o teto, vai para a folha (1,60–2,00 m);
 * - suspensa: no teto/forro, com aviso não bloqueante de que há quem não permita.
 * A placa de extintor ou hidrante colocada sobre o equipamento recebe o vínculo ao componente. Puro: não grava no projeto.
 */

export const FOLGA_SOBRE_PORTA_MM = 100;
export const FAIXA_FOLHA_MIN_MM = 1600;
export const FAIXA_FOLHA_MAX_MM = 2000;
export const ALTURA_PADRAO_PLACA_MM = 1800;
/** Distância (m) em planta para prender a placa de extintor/hidrante ao equipamento mais próximo. */
const ALCANCE_EQUIPAMENTO_M = 0.75;

export type CodigoAvisoPlacaPos = 'sobre_porta_na_folha' | 'placa_suspensa' | 'sem_parede';

export interface PlacaPosicionada {
  x: number;
  y: number;
  z: number;
  rotation: number;
  hInstMm: number;
  montagem: MontagemPlaca;
  L: number;
  A: number;
  /** Espessura efetiva da face (3 mm fotoluminescente, 60 mm iluminada). */
  E: number;
  conteudo: ConteudoPlaca;
  paredeId?: Id;
  lado?: 'esquerda' | 'direita';
  aoLongo?: number;
  portaId?: Id;
  naFolha?: boolean;
  hospedeiro?: HospedeiroDePeca;
  avisos: CodigoAvisoPlacaPos[];
}

/** Família de placa de sinalização paramétrica (mesmo reconhecimento do resolvedor de corpos). */
export function ehFamiliaPlaca(familia: Familia | undefined): boolean {
  return !!familia && familia.id.startsWith('fam_inc_placa_') && familia.parametros.some((p) => p.id === 'conteudo');
}

export function ehComponentePlaca(p: Pick<Project, 'componentFamilies'>, c: Component): boolean {
  return ehFamiliaPlaca(p.componentFamilies?.[c.familyId]);
}

/** Altura padrão da base (mm) editável nas notas do preventivo. */
export function alturaBasePlacaMm(p: Pick<Project, 'notasProjeto'>): number {
  const v = notaDe(p, 'incendio.placa.altura');
  return Number.isFinite(v) && v >= 0 ? v : ALTURA_PADRAO_PLACA_MM;
}

/** Altura mínima da base (mm) editável nas notas do preventivo (aviso de base baixa). */
export function alturaMinimaBasePlacaMm(p: Pick<Project, 'notasProjeto'>): number {
  const v = notaDe(p, 'incendio.placa.baseMinima');
  return Number.isFinite(v) && v >= 0 ? v : 150;
}

interface MedidasPlaca {
  L: number;
  A: number;
  E: number;
  montagem: MontagemPlaca;
  conteudo: ConteudoPlaca;
}

function numeroEnv(env: Record<string, unknown>, id: string, padrao: number): number {
  const v = env[id];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : padrao;
}

function textoEnv(env: Record<string, unknown>, id: string, padrao: string): string {
  const v = env[id];
  return typeof v === 'string' && v !== '' ? v : padrao;
}

function medidasDaPlaca(_p: Project, familia: Familia, c: Component): MedidasPlaca {
  const env = ambientePlaca(familia, c.typeId, c.values) as Record<string, unknown>;
  const tecnologia = textoEnv(env, 'tecnologia', 'fotoluminescente');
  const mb = textoEnv(env, 'montagem', 'parede');
  const montagem: MontagemPlaca = mb === 'sobre_porta' || mb === 'bandeira' || mb === 'suspensa' ? mb : 'parede';
  return { L: numeroEnv(env, 'L', 300), A: numeroEnv(env, 'A', 150), E: tecnologia === 'iluminada' ? 60 : 3, montagem, conteudo: textoEnv(env, 'conteudo', 'saida_direita') as ConteudoPlaca };
}

/** Face mais próxima do ponto: parede reta do nível, lado do cursor (ou da câmera quando o cursor está sobre o eixo). */
interface FaceEscolhida {
  parede: Wall;
  lado: 'esquerda' | 'direita';
  d: Vec2;
  df: Vec2;
  nf: Vec2;
  comprimento: number;
  aoLongo: number;
  centroFace: Vec2;
  distancia: number;
}

function normalizarAngulo(a: number): number {
  let r = a % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  else if (r <= -Math.PI) r += 2 * Math.PI;
  return r;
}

function faceMaisProxima(p: Project, levelId: Id, ponto: Vec2, cameraPos?: Vec2): FaceEscolhida | null {
  let melhor: { face: FaceEscolhida; dist: number } | null = null;
  for (const f of levelFrames(p, levelId)) {
    // Parede curva, inclinada (tilt) ou degenerada não tem face de parede reta vertical onde a placa possa encostar.
    if (f.arc || (f.wall.tilt !== undefined && f.wall.tilt !== 0) || f.length < 1e-9) continue;
    const rx = ponto.x - f.a.x;
    const ry = ponto.y - f.a.y;
    const tBruto = rx * f.u.x + ry * f.u.y;
    const t = Math.min(f.length, Math.max(0, tBruto));
    const ax = f.a.x + f.u.x * t;
    const ay = f.a.y + f.u.y * t;
    const qn = (ponto.x - ax) * f.n.x + (ponto.y - ay) * f.n.y;
    let esquerda = qn >= 0;
    if (Math.abs(qn) <= 1e-9 && cameraPos && !(cameraPos.x === ponto.x && cameraPos.y === ponto.y)) {
      esquerda = (cameraPos.x - ax) * f.n.x + (cameraPos.y - ay) * f.n.y >= 0;
    }
    const lado = esquerda ? 'esquerda' : 'direita';
    const sFace = esquerda ? f.sHi : f.sLo;
    const cx = f.a.x + f.u.x * t + f.n.x * sFace;
    const cy = f.a.y + f.u.y * t + f.n.y * sFace;
    const dist = Math.hypot(ponto.x - cx, ponto.y - cy);
    if (melhor && dist >= melhor.dist) continue;
    const d = { x: f.u.x, y: f.u.y };
    const n = { x: f.n.x, y: f.n.y };
    melhor = { dist, face: { parede: f.wall, lado, d, df: esquerda ? d : { x: -d.x, y: -d.y }, nf: esquerda ? n : { x: -n.x, y: -n.y }, comprimento: f.length, aoLongo: t, centroFace: { x: cx, y: cy }, distancia: dist } };
  }
  return melhor?.face ?? null;
}

/** Teto/forro relativo ao piso do nível (mm) no ponto; sem forro que cubra, o pé-direito do nível. */
function tetoRelativoMm(p: Project, levelId: Id, ponto: Vec2): number {
  let menor = Infinity;
  for (const c of ceilingsOnLevel(p, levelId)) {
    if (!pointInPolygon(ponto, ceilingPolygon(c))) continue;
    const tipo = p.ceilingTypes[c.typeId];
    const rel = c.heightOffset - (tipo ? ceilingTypeThickness(tipo) : 0);
    if (rel < menor) menor = rel;
  }
  return Number.isFinite(menor) ? menor * 1000 : peDireitoDoNivel(p, levelId) * 1000;
}

function limiteDaParedeMm(p: Project, parede: Wall, ponto: Vec2): number {
  const topoParede = (wallBaseElevation(p, parede) - levelElevation(p, parede.levelId) + wallMaxHeight(p, parede)) * 1000;
  return Math.min(topoParede, tetoRelativoMm(p, parede.levelId, ponto));
}

function caixaPlanaDoComponente(p: Project, c: Component): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const { pecas } = resolverComponente(p, c);
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  let tem = false;
  for (const peca of pecas) {
    if (peca.vazio) continue;
    tem = true;
    const x0 = peca.origem[0]!; const y0 = peca.origem[1]!;
    const x1 = x0 + peca.extensao[0]!; const y1 = y0 + peca.extensao[1]!;
    const cos = Math.cos(c.rotation); const sin = Math.sin(c.rotation);
    for (const [lx, ly] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const) {
      const ex = c.mirrored ? -lx : lx;
      const wx = c.x + ex * cos - ly * sin;
      const wy = c.y + ex * sin + ly * cos;
      minX = Math.min(minX, wx); maxX = Math.max(maxX, wx);
      minY = Math.min(minY, wy); maxY = Math.max(maxY, wy);
    }
  }
  return tem ? { minX, minY, maxX, maxY } : null;
}

function distanciaAoRetangulo(q: Vec2, r: { minX: number; minY: number; maxX: number; maxY: number }): number {
  const dx = Math.max(r.minX - q.x, 0, q.x - r.maxX);
  const dy = Math.max(r.minY - q.y, 0, q.y - r.maxY);
  return Math.hypot(dx, dy);
}

/** Equipamento de extintor/hidrante sob o ponto (para a placa acompanhar o equipamento). */
export function equipamentoParaPlaca(
  p: Project,
  levelId: Id,
  familia: Familia,
  conteudo: ConteudoPlaca,
  ponto: Vec2,
): Component | null {
  const prefixos: string[] = [];
  if (familia.id === 'fam_inc_placa_extintor' || conteudo === 'extintor') prefixos.push('fam_inc_extintor_');
  if (familia.id === 'fam_inc_placa_hidrante' || conteudo === 'abrigo_hidrante' || conteudo === 'hidrante' || conteudo === 'mangotinho') prefixos.push('fam_inc_hidrante_');
  if (prefixos.length === 0) return null;
  let melhor: { c: Component; dist: number } | null = null;
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.levelId !== levelId) continue;
    if (!prefixos.some((pre) => e.familyId.startsWith(pre))) continue;
    const caixa = caixaPlanaDoComponente(p, e);
    if (!caixa) continue;
    const dist = distanciaAoRetangulo(ponto, caixa);
    if (dist > ALCANCE_EQUIPAMENTO_M) continue;
    if (melhor && (dist > melhor.dist || (dist === melhor.dist && e.order > melhor.c.order))) continue;
    melhor = { c: e, dist };
  }
  return melhor?.c ?? null;
}

function hospedeiroComponentePara(equip: Component, x: number, y: number, rotation: number): HospedeiroDePeca {
  const cos = Math.cos(equip.rotation);
  const sin = Math.sin(equip.rotation);
  const ox = x - equip.x;
  const oy = y - equip.y;
  let dx = ox * cos + oy * sin;
  const dy = -ox * sin + oy * cos;
  if (equip.mirrored) dx = -dx;
  return { tipo: 'componente', id: equip.id, dx, dy, dRotacao: normalizarAngulo(rotation - equip.rotation), dz: -equip.z };
}

export interface OpcoesPlacaParede {
  montagem?: MontagemPlaca;
  cameraPos?: Vec2;
  hInstMm?: number;
  /** Equipamento escolhido para o vínculo (ausente = procura sozinho pela família/conteúdo). */
  equipamentoId?: Id | null;
  /** Alcance máximo (m) do ponto à face (sugestão de setas). Ausente = sem limite. */
  alcanceM?: number;
}

/** Planeja a placa na face da parede mais próxima (parede ou bandeira). */
export function planejarPlacaNaParede(
  p: Project,
  levelId: Id,
  familia: Familia,
  rascunho: Component,
  ponto: Vec2,
  opcoes: OpcoesPlacaParede = {},
): PlacaPosicionada | null {
  const face = faceMaisProxima(p, levelId, ponto, opcoes.cameraPos);
  if (!face) return null;
  if (opcoes.alcanceM !== undefined && face.distancia > opcoes.alcanceM) return null;
  const m = medidasDaPlaca(p, familia, rascunho);
  const montagem = opcoes.montagem ?? m.montagem;
  const hInstMm = opcoes.hInstMm ?? alturaBasePlacaMm(p);
  const meia = (montagem === 'bandeira' ? m.E : m.L) / 2000;
  const aoLongo = face.comprimento >= meia * 2 ? Math.min(face.comprimento - meia, Math.max(meia, face.aoLongo)) : face.comprimento / 2;
  const centro: Vec2 = { x: 0, y: 0 };
  // Centro da face no ponto ao longo (recalcula com o clamp para a placa não sair da parede).
  const frame = levelFrames(p, levelId).find((f) => f.wall.id === face.parede.id);
  if (frame) {
    const sFace = face.lado === 'esquerda' ? frame.sHi : frame.sLo;
    centro.x = frame.a.x + frame.u.x * aoLongo + frame.n.x * sFace;
    centro.y = frame.a.y + frame.u.y * aoLongo + frame.n.y * sFace;
  } else {
    centro.x = face.centroFace.x + face.d.x * (aoLongo - face.aoLongo);
    centro.y = face.centroFace.y + face.d.y * (aoLongo - face.aoLongo);
  }
  const rotation = normalizarAngulo(Math.atan2(-face.df.y, -face.df.x));
  const Lm = m.L / 2000;
  const Em = m.E / 1000;
  const x = montagem === 'bandeira' ? centro.x : centro.x + face.df.x * Lm + face.nf.x * Em;
  const y = montagem === 'bandeira' ? centro.y : centro.y + face.df.y * Lm + face.nf.y * Em;
  const equip = opcoes.equipamentoId === null
    ? null
    : opcoes.equipamentoId !== undefined
      ? (p.elements[opcoes.equipamentoId] as Component | undefined)
      : equipamentoParaPlaca(p, levelId, familia, m.conteudo, ponto);
  const hospedeiro: HospedeiroDePeca = equip && isComponent(equip)
    ? hospedeiroComponentePara(equip, x, y, rotation)
    : { tipo: 'parede', id: face.parede.id, lado: face.lado, aoLongo, profundidadeMm: montagem === 'bandeira' ? 0 : -m.E };
  return { x, y, z: 0, rotation, hInstMm, montagem, L: m.L, A: m.A, E: m.E, conteudo: m.conteudo, paredeId: face.parede.id, lado: face.lado, aoLongo, hospedeiro, avisos: [] };
}

export interface OpcoesPlacaSobrePorta {
  cameraPos?: Vec2;
  montagem?: MontagemPlaca;
  equipamentoId?: Id | null;
}

/** Planeja a placa sobre a porta: acima da verga (até 100 mm) ou, se não couber sob o teto, centralizada na folha (1,60–2,00 m). */
export function planejarPlacaSobrePorta(
  p: Project,
  levelId: Id,
  familia: Familia,
  rascunho: Component,
  porta: PortaDoNivel,
  ponto: Vec2,
  opcoes: OpcoesPlacaSobrePorta = {},
): PlacaPosicionada | null {
  const m = medidasDaPlaca(p, familia, rascunho);
  const montagem = opcoes.montagem ?? m.montagem;
  const dx = ponto.x - porta.centro.x;
  const dy = ponto.y - porta.centro.y;
  let qn = dx * porta.n.x + dy * porta.n.y;
  if (Math.abs(qn) <= 1e-9 && opcoes.cameraPos) {
    qn = (opcoes.cameraPos.x - porta.centro.x) * porta.n.x + (opcoes.cameraPos.y - porta.centro.y) * porta.n.y;
  }
  const lado: 'esquerda' | 'direita' = qn >= 0 ? 'esquerda' : 'direita';
  const df = lado === 'esquerda' ? porta.u : { x: -porta.u.x, y: -porta.u.y };
  const nf = lado === 'esquerda' ? porta.n : { x: -porta.n.x, y: -porta.n.y };
  const centroFace: Vec2 = { x: porta.centro.x + nf.x * (porta.espessura / 2), y: porta.centro.y + nf.y * (porta.espessura / 2) };
  const parede = p.elements[porta.hostId];
  const limiteMm = parede && parede.kind === 'wall' ? limiteDaParedeMm(p, parede, centroFace) : tetoRelativoMm(p, levelId, centroFace);
  const baseSobre = porta.peitorilMm + porta.alturaMm + FOLGA_SOBRE_PORTA_MM;
  const cabeSobre = baseSobre + m.A <= limiteMm + 1e-6;
  let hInstMm = baseSobre;
  let naFolha = false;
  if (!cabeSobre) {
    naFolha = true;
    const alvo = alturaBasePlacaMm(p);
    hInstMm = Math.min(FAIXA_FOLHA_MAX_MM, Math.max(FAIXA_FOLHA_MIN_MM, alvo));
    if (hInstMm + m.A > limiteMm + 1e-6) {
      const cabeNaFolha = Math.max(FAIXA_FOLHA_MIN_MM, limiteMm - m.A);
      if (cabeNaFolha <= FAIXA_FOLHA_MAX_MM) hInstMm = cabeNaFolha;
    }
  }
  const rotation = normalizarAngulo(Math.atan2(-df.y, -df.x));
  const Lm = m.L / 2000;
  const Em = m.E / 1000;
  const x = centroFace.x + df.x * Lm + nf.x * Em;
  const y = centroFace.y + df.y * Lm + nf.y * Em;
  const hospedeiro: HospedeiroDePeca = montagem === 'sobre_porta' || montagem === 'parede'
    ? { tipo: 'abertura', id: porta.id, lado, posicao: naFolha ? 'folha' : 'sobre', deslocamentoAoLongo: 0, profundidadeMm: -m.E }
    : { tipo: 'parede', id: porta.hostId, lado, aoLongo: 0, profundidadeMm: -m.E };
  return {
    x, y, z: 0, rotation, hInstMm, montagem: montagem === 'sobre_porta' ? 'sobre_porta' : montagem,
    L: m.L, A: m.A, E: m.E, conteudo: m.conteudo, paredeId: porta.hostId, lado, portaId: porta.id,
    ...(naFolha ? { naFolha: true } : {}), hospedeiro, avisos: naFolha ? ['sobre_porta_na_folha'] : [],
  };
}

/** Planeja a placa suspensa no teto/forro, com o topo na face inferior e o centro no ponto do cursor. */
export function planejarPlacaSuspensa(
  p: Project,
  levelId: Id,
  familia: Familia,
  rascunho: Component,
  ponto: Vec2,
): PlacaPosicionada {
  const m = medidasDaPlaca(p, familia, rascunho);
  const tetoMm = tetoRelativoMm(p, levelId, ponto);
  const hInstMm = Math.max(0, tetoMm - m.A);
  return {
    x: ponto.x - m.L / 2000,
    y: ponto.y - m.E / 2000,
    z: 0,
    rotation: 0,
    hInstMm,
    montagem: 'suspensa',
    L: m.L,
    A: m.A,
    E: m.E,
    conteudo: m.conteudo,
    avisos: ['placa_suspensa'],
  };
}

export interface OpcoesPlacaPonto {
  cameraPos?: Vec2;
  montagem?: MontagemPlaca;
  equipamentoId?: Id | null;
}

/** Ponto de entrada do posicionamento: escolhe a regra pela montagem (parede, sobre_porta, bandeira ou suspensa). */
export function planejarPlacaNoPonto(
  p: Project,
  levelId: Id,
  familia: Familia,
  rascunho: Component,
  ponto: Vec2,
  opcoes: OpcoesPlacaPonto = {},
): PlacaPosicionada | null {
  const m = medidasDaPlaca(p, familia, rascunho);
  const montagem = opcoes.montagem ?? m.montagem;
  if (montagem === 'suspensa') return planejarPlacaSuspensa(p, levelId, familia, rascunho, ponto);
  if (montagem === 'sobre_porta') {
    const porta = portaNoPonto(p, levelId, ponto, 0.5) ?? portaMaisProxima(p, levelId, ponto);
    if (porta) return planejarPlacaSobrePorta(p, levelId, familia, rascunho, porta, ponto, opcoes);
    return null;
  }
  return planejarPlacaNaParede(p, levelId, familia, rascunho, ponto, { ...opcoes, montagem: montagem === 'bandeira' ? 'bandeira' : 'parede' });
}

function portaMaisProxima(p: Project, levelId: Id, ponto: Vec2): PortaDoNivel | null {
  let melhor: { porta: PortaDoNivel; d: number } | null = null;
  for (const porta of portasDoNivel(p, levelId)) {
    const d = Math.hypot(ponto.x - porta.centro.x, ponto.y - porta.centro.y);
    if (!melhor || d < melhor.d) melhor = { porta, d };
  }
  return melhor && melhor.d <= 2.5 ? melhor.porta : null;
}

/** Conteúdo de seta correspondente à direção do trajeto, no quadro da face da placa (0 = direita, 90 = cima...). */
export function conteudoSetaParaDirecao(direcao: Vec2, rotation: number): ConteudoPlaca {
  const comprimento = Math.hypot(direcao.x, direcao.y);
  if (!(comprimento > 1e-9)) return 'saida_direita';
  const ux = direcao.x / comprimento;
  const uy = direcao.y / comprimento;
  // Eixos locais da face no mundo: +X é a direita de quem olha a placa; +Y é o "para cima" do quadro da face.
  const eixoX = { x: Math.cos(rotation), y: Math.sin(rotation) };
  const eixoY = { x: -Math.sin(rotation), y: Math.cos(rotation) };
  const px = ux * eixoX.x + uy * eixoX.y;
  const py = ux * eixoY.x + uy * eixoY.y;
  const graus = (Math.atan2(py, px) * 180) / Math.PI;
  const normal = ((graus % 360) + 360) % 360;
  const indice = Math.round(normal / 45) % 8;
  const mapa: readonly ConteudoPlaca[] = [
    'saida_direita',
    'saida_diag_sup_dir',
    'saida_cima',
    'saida_diag_sup_esq',
    'saida_esquerda',
    'saida_diag_inf_esq',
    'saida_baixo',
    'saida_diag_inf_dir',
  ];
  return mapa[indice]!;
}
