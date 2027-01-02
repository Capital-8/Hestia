import { Vector3, type Camera, type Object3D, type OrthographicCamera, type PerspectiveCamera } from 'three';
import { idDoProjetoDoPick, lerIdEsquadriaCortina } from '@hestia/engine';
import { levelElevation, type Id, type Project } from '@hestia/model';
import { coletarSuperficies3d, PreviaTresD, PreviaVegetacao3d, raioDaCamera3d } from '@hestia/render';
import { t, type Lang } from './i18n.ts';
import { texturas3d } from './texturas3d.ts';
import { registrarCursorNoPlano3d, useCapturaPlano3d } from './plano3dCursor.ts';
import { calcularPonto3d, cotasDoPlano, encaixarNaGradeDoPlano, pontoNoPlanoSemSalto, segmentosDoPlanoLivre, paredeSobPonteiro3d, pontoNoPlanoDeTrabalho, resolverPlanoTrabalho, temFantasma3d, rotuloDoPlano, segmentosDaGrade, type ConfigPlano3D, type CotaTemp3D, type PlanoTrabalho3D, type PointerInfo, type SegmentoPrevia3D, type Tela3DInfo, type Tool, type ToolEnv } from '@hestia/tools';

/*
 * Ponte entre a vista 3D e as ferramentas com plano de trabalho sob o cursor (M22):
 * monta o raio 3D e as superfícies visíveis não bloqueadas no `PointerInfo` e sincroniza os segmentos de prévia.
 */

const POR_CENA = new WeakMap<Object3D, PreviaTresD>();

/** Remove a camada de prévia 3D da cena, descarta geometrias/materiais e limpa o WeakMap. */
export function limparPrevia3dDaCena(cena: Object3D): void {
  FANTASMA_POR_CENA.get(cena)?.destruir();
  FANTASMA_POR_CENA.delete(cena);
  const previa = POR_CENA.get(cena);
  if (!previa) return;
  previa.destruir();
  POR_CENA.delete(cena);
}

const FANTASMA_POR_CENA = new WeakMap<Object3D, PreviaVegetacao3d>();

/** Malha translúcida da ferramenta de vegetação ativa (planta ou faixa da trepadeira): só move a matriz a cada quadro. */
function sincronizarFantasma(cena: Object3D, tool: Tool, ativo: boolean): void {
  const dados = ativo && temFantasma3d(tool) ? tool.fantasma3d() : null;
  let previa = FANTASMA_POR_CENA.get(cena);
  if (!previa) {
    if (!dados) return;
    previa = new PreviaVegetacao3d();
    previa.texturas = texturas3d;
    FANTASMA_POR_CENA.set(cena, previa);
  }
  if (previa.grupo.parent !== cena) cena.add(previa.grupo);
  previa.atualizar(dados);
}

interface Mods3D {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

const normalizarId = (id: Id): Id => (lerIdEsquadriaCortina(id) ? idDoProjetoDoPick(id) : id);

/** Ponto de interseção do raio com o plano `z = cota` para manter `raw` coerente mesmo sem malha sob o cursor. */
function pontoNoPlanoPadrao(ray: { origem: readonly [number, number, number]; direcao: readonly [number, number, number] }, cota: number): { x: number; y: number } {
  const dz = ray.direcao[2];
  if (Math.abs(dz) > 1e-6) {
    const t = (cota - ray.origem[2]) / dz;
    if (t >= 0) return { x: ray.origem[0] + ray.direcao[0] * t, y: ray.origem[1] + ray.direcao[1] * t };
  }
  return { x: ray.origem[0], y: ray.origem[1] };
}

const tmpProj = new Vector3();

/**
 * A câmera da vista 3D em pixels para as ferramentas (`PointerInfo.tela3d`): metros por pixel na profundidade do ponto (perspectiva
 * cresce com a distância; ortográfica é constante) e projeção mundo -> tela, para a tolerância dos snaps valer em PIXELS.
 */
export function telaDaCamera3d(camera: Camera, rect: { width: number; height: number }, pt: { x: number; y: number }): Tela3DInfo {
  const larg = Math.max(rect.width, 1);
  const alt = Math.max(rect.height, 1);
  return {
    cursorPx: [pt.x, pt.y],
    metrosPorPixel(p) {
      const orto = camera as OrthographicCamera;
      if (orto.isOrthographicCamera) return (orto.top - orto.bottom) / Math.max(orto.zoom, 1e-9) / alt;
      const persp = camera as PerspectiveCamera;
      tmpProj.set(p[0], p[1], p[2]).applyMatrix4(camera.matrixWorldInverse);
      const profundidade = Math.max(-tmpProj.z, 1e-3);
      return (2 * profundidade * Math.tan((persp.fov * Math.PI) / 360)) / alt;
    },
    projetar(p) {
      tmpProj.set(p[0], p[1], p[2]).project(camera);
      if (tmpProj.z < -1 || tmpProj.z > 1) return null;
      return [(tmpProj.x * 0.5 + 0.5) * larg, (-tmpProj.y * 0.5 + 0.5) * alt];
    },
  };
}

/** Constrói o `PointerInfo` 3D com `ray3d`, `superficies3d` não bloqueadas e fallback para ferramentas simples. */
export function montarPointer3d(
  camera: Camera,
  scene: Object3D,
  rect: { width: number; height: number },
  pt: { x: number; y: number },
  mods: Mods3D,
  bloqueado: (id: Id) => boolean,
  cotaFallback: number,
): PointerInfo {
  const ndc = { x: (pt.x / Math.max(rect.width, 1)) * 2 - 1, y: 1 - (pt.y / Math.max(rect.height, 1)) * 2 };
  const ray3d = raioDaCamera3d(camera, ndc);
  const superficies3d = coletarSuperficies3d(scene, camera, ndc, normalizarId, (id) => !bloqueado(id));
  const topo = superficies3d[0];
  const raw = topo ? { x: topo.ponto[0], y: topo.ponto[1] } : pontoNoPlanoPadrao(ray3d, cotaFallback);
  return {
    raw,
    ...mods,
    hit3d: topo?.elementId ?? null,
    hitZ: topo ? topo.ponto[2] : undefined,
    ray3d,
    superficies3d,
    tela3d: telaDaCamera3d(camera, rect, pt),
  };
}

/**
 * Sincroniza os segmentos 3D da prévia da ferramenta ativa sobre a cena (`PreviaTresD`). `extra` entra depois dos da ferramenta
 * (a grade do plano de trabalho); a dica em tela continua preferindo a porta ativa e o rótulo da ferramenta.
 */
export function sincronizarPrevia3d(cena: Object3D, tool: Tool, ativo: boolean, extra: readonly SegmentoPrevia3D[] = []): SegmentoPrevia3D[] {
  sincronizarFantasma(cena, tool, ativo);
  let previa = POR_CENA.get(cena);
  const segsDaFerramenta = ativo && tool.preview3d ? tool.preview3d() : [];
  const segs = [...segsDaFerramenta, ...(ativo ? extra : [])];
  if (segs.length === 0) {
    previa?.atualizar([]);
    return [];
  }
  if (!previa) {
    previa = new PreviaTresD(cena);
    POR_CENA.set(cena, previa);
  } else if (previa.grupo.parent !== cena) {
    cena.add(previa.grupo);
  }
  previa.atualizar(segs);
  return segs;
}

/**
 * Captura do plano por 3 pontos: cada ponto já clicado vira um marcador, ligados entre si e ao cursor por tracejado, com a dica
 * de quantos faltam. Vazio fora da captura.
 */
function segmentosDaCaptura(cursorPt: readonly [number, number, number], lang: Lang): SegmentoPrevia3D[] {
  const pts = useCapturaPlano3d.getState().pontos;
  if (pts === null) return [];
  const out: SegmentoPrevia3D[] = pts.map((p) => ({ a: p, b: p, point: p, portKind: 'livre' as const }));
  for (let i = 1; i < pts.length; i++) out.push({ a: pts[i - 1]!, b: pts[i]!, dashed: true });
  if (pts.length > 0) out.push({ a: pts[pts.length - 1]!, b: cursorPt, dashed: true, fina: true });
  out.push({ a: cursorPt, b: cursorPt, point: cursorPt, label: t(lang, 'eds_plano3d_3p_dica', { n: pts.length + 1 }) });
  return out;
}

/** O que o plano de trabalho mostra junto do cursor: o nome do plano, o ponto sobre o plano e as cotas temporárias. */
export interface PreviaDoPlano3D {
  plano: PlanoTrabalho3D;
  segs: SegmentoPrevia3D[];
  /** Ponto do cursor sobre o plano (absoluto). */
  centro: [number, number, number];
  cotas: CotaTemp3D[];
}

/** Nome do plano de trabalho no ponto e as cotas temporárias do ponto; `null` sem raio. */
export function previaDoPlano3d(projeto: Project, nivelAtivo: Id, ptr: PointerInfo, cfg: ConfigPlano3D, lang: Lang, ignorar?: (id: Id) => boolean): PreviaDoPlano3D | null {
  if (!ptr.ray3d) return null;
  const plano = resolverPlanoTrabalho(projeto, cfg, nivelAtivo, ptr);
  const livre = plano.modo === 'livre';
  // Plano livre: o ponto não salta quando o raio passa de raspão, e encaixa na grade como o clique vai encaixar.
  const c = livre
    ? encaixarNaGradeDoPlano(plano, pontoNoPlanoSemSalto(ptr.ray3d, plano).ponto, plano.gradeM ?? 0)
    : (pontoNoPlanoDeTrabalho(plano, ptr.ray3d) ?? plano.ponto);
  const centro: [number, number, number] = [c[0], c[1], c[2]];
  registrarCursorNoPlano3d(centro, ptr.ray3d.direcao, plano);
  const rotulo = rotuloDoPlano(projeto, plano, lang);
  const segs = livre
    // O plano livre aparece: quadro tracejado de 2 m em volta do cursor e, com grade, as linhas só perto do cursor.
    ? segmentosDoPlanoLivre(plano, centro, { meioLado: 1, passoGrade: plano.gradeM ?? 0, raioGrade: Math.max((plano.gradeM ?? 0) * 5, 0.25), rotulo })
    // Sem as linhas da grade: o quadriculado acompanhando o mouse atrapalhava o desenho. Fica só o nome do plano.
    : segmentosDaGrade(plano, centro, 0.5, 6, rotulo).filter((s) => !s.grade);
  return {
    plano,
    segs: [...segs, ...segmentosDaCaptura(centro, lang)],
    centro,
    cotas: cotasDoPlano(projeto, plano, centro, ignorar ? { ignorar } : {}),
  };
}

const tmpVec3 = new Vector3();

/** Projeta a dica 3D ativa para coordenadas em pixels no viewport: porta ativa com rótulo ou, sem ela, a dica do traçado (eixo/face/comprimento). */
export function dicaSnap3dEmTela(
  camera: Camera,
  rect: { width: number; height: number },
  segs: readonly SegmentoPrevia3D[],
): { x: number; y: number; text: string } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ativa = segs.find((s) => s.portKind === 'ativa' && typeof s.label === 'string' && s.label.length > 0)
    ?? segs.find((s) => typeof s.label === 'string' && s.label.length > 0);
  if (!ativa) return null;
  const pt = ativa.point ?? ativa.a;
  tmpVec3.set(pt[0], pt[1], pt[2]).project(camera);
  if (tmpVec3.z < -1 || tmpVec3.z > 1) return null;
  return {
    x: (tmpVec3.x * 0.5 + 0.5) * rect.width,
    y: (-tmpVec3.y * 0.5 + 0.5) * rect.height,
    text: ativa.label!,
  };
}

/** Resultado do cálculo único para a inserção ao vivo da Biblioteca (peças, pontos elétricos, quadro) no 3D. */
export interface PontoInsercao3D {
  ponto: { x: number; y: number };
  /** Ponto tocado na parede (a hospedagem usa a parede do raio, mesmo quando o raio acerta porta/janela). */
  pontoNaParede?: { x: number; y: number };
  /** Nível em que a peça nasce (regra de nível) e a cota relativa a ele. */
  nivelId: Id;
  zRel: number;
  /** Cota (mm, relativa ao nível) do ponto apontado na parede. */
  alturaCliqueMm?: number;
  plano: PlanoTrabalho3D;
}

/**
 * Cálculo ÚNICO do ponto de inserção no 3D (prévia e clique chamam isto): plano de trabalho -> ponto no plano -> hospedagem em
 * parede. Peça hospedada em parede (ponto elétrico, quadro, arandela) entra na parede do raio mesmo em outro pavimento (a parede
 * define o nível); as demais só usam parede do nível do plano. Puro (sem three), testável.
 */
export function pontoDeInsercao3d(
  projeto: Project,
  nivelAtivo: Id,
  ptr: PointerInfo,
  cfg: ConfigPlano3D,
  hospedadaEmParede: boolean,
): PontoInsercao3D {
  const env = { project: () => projeto, levelId: () => nivelAtivo } as unknown as ToolEnv;
  const calc = calcularPonto3d(env, ptr, { plano: cfg, semSnaps: true });
  const parede = paredeSobPonteiro3d(env, ptr);
  const usaParede = parede !== null && (hospedadaEmParede || calc.plano.modo === 'face' || parede.nivelId === calc.plano.nivelId);
  if (parede && usaParede) {
    const elev = levelElevation(projeto, parede.nivelId);
    return {
      ponto: { x: parede.ponto[0], y: parede.ponto[1] },
      pontoNaParede: { x: parede.ponto[0], y: parede.ponto[1] },
      nivelId: parede.nivelId,
      zRel: 0,
      alturaCliqueMm: Math.round((parede.ponto[2] - elev) * 1000),
      plano: calc.plano,
    };
  }
  // No plano livre (em pé, inclinado) a altura do ponto é a do plano: a peça fica ali, não cai no chão do nível.
  return { ponto: { x: calc.x, y: calc.y }, nivelId: calc.levelId, zRel: calc.origem === 'superficie' || calc.plano.modo === 'livre' ? calc.z : 0, plano: calc.plano };
}
