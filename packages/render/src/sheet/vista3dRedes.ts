import * as THREE from 'three';
import { disciplineOfElement, isComponent, levelElevation, planOf, projectSheets, type GraphicsCategory, type Id, type Project, type SheetViewport } from '@hestia/model';
import { dominioDaFamiliaDeTubo, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { estiloDoSistema } from '../plan/planEstiloSistema.ts';
import type { EixoDeRede } from '../model3d/scene3d.ts';
import type { ViewportParts } from './types.ts';
import { cameraDoQuadro, paraPapel, recortaSegmento } from './vista3dCamera.ts';
import type { CenaVetorial } from './vista3d.ts';

/* Isométrico das instalações: quando vale, o eixo de cada rede e o traço colorido com o diâmetro no papel. */

/** Tinta do desenho impresso, o mesmo tom da planta em papel. */
export const TINTA = '#16181c';

/** Categorias que ficam fora do isométrico de instalações (o edifício como contexto não esconde os tubos). */
export const CATEGORIAS_DO_EDIFICIO: readonly GraphicsCategory[] = [
  'wall', 'door', 'window', 'floor', 'slab', 'roof', 'stair', 'railing', 'brise', 'vegetacao', 'mass', 'site', 'lot',
  'room', 'annotation', 'generic', 'column', 'beam', 'footing', 'ceiling', 'ramp', 'pool', 'component',
];
/** O projeto tem alguma instalação (tubulação, aparelho, dispositivo ou equipamento MEP)? */
export function temInstalacoes(p: Project): boolean {
  return Object.values(p.elements).some((e) => {
    if (!isComponent(e)) return false;
    const d = disciplineOfElement(e, p);
    return d !== 'arquitetura' && d !== 'estrutura';
  });
}

/** Vistas de papel/diagrama que identificam uma prancha de instalações mesmo sem disciplina gravada. */
function vistaDeInstalacoes(view: { kind: string }): boolean {
  return view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable'
    || view.kind === 'tabelaDimensionamentoHidraulico' || view.kind === 'unifilar' || view.kind === 'esquemaQuadro'
    || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes';
}

/** A vista 3D está numa prancha de instalações (pela disciplina, por planta MEP ou por legenda/tabela/diagrama nela)? */
export function emPranchaDeInstalacoes(p: Project, viewportId: Id): boolean {
  const s = projectSheets(p).find((x) => x.viewports.some((v) => v.id === viewportId));
  if (!s) return false;
  if (/hidr|sanit|plumb|fontan|eletr|electr|prevent|inc[êe]nd|fire|mep|instal|hvac|clima|g[áa]s/i.test(s.discipline ?? '')) return true;
  return s.viewports.some((v) => {
    if (vistaDeInstalacoes(v.view)) return true;
    if (v.view.kind !== 'plan') return false;
    const d = planOf(p, v.view.levelId, v.view.planId).discipline;
    return d !== 'arquitetura' && d !== 'estrutura';
  });
}

const CATEGORIAS_DE_REDE = new Set(['tubulacao', 'eletroduto', 'conexao_tubo']);
export const ehDeRede = (p: Project, e: Project['elements'][string]): boolean =>
  isComponent(e) && CATEGORIAS_DE_REDE.has(p.componentFamilies?.[e.familyId]?.categoria ?? '');

/**
 * Eixos dos tubos, eletrodutos e conexões em coordenadas da cena. O isométrico de instalações é unifilar: um cilindro liso não
 * tem arestas ao longo do comprimento, então sem o eixo o tubo não apareceria no papel.
 */
export function eixosDasRedes(p: Project): EixoDeRede[] {
  const out: EixoDeRede[] = [];
  // A cena usa as coordenadas do modelo (Z para cima).
  const ponto = (q: readonly number[]): [number, number, number] => [q[0] ?? 0, q[1] ?? 0, q[2] ?? 0];
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || !ehDeRede(p, e)) continue;
    const ligacoes = ligacoesDoComponenteNoMundo(resolverComponente(p, e), e);
    const base = levelElevation(p, e.levelId);
    if (ligacoes.length < 2) continue;
    const cor = estiloDoSistema(dominioDaFamiliaDeTubo(e.familyId, p) ?? ligacoes[0]!.dominio).color ?? TINTA;
    const tubo = p.componentFamilies?.[e.familyId]?.categoria !== 'conexao_tubo';
    const portas = ligacoes.map((l) => ponto([l.posicaoMundo[0], l.posicaoMundo[1], base + l.posicaoMundo[2]]));
    if (tubo && portas.length === 2) {
      const dn = typeof e.values?.DN === 'number' ? e.values.DN : null;
      out.push({ elementId: e.id, cor, dn, a: portas[0]!, b: portas[1]! });
      continue;
    }
    // Conexão: de cada boca até a origem da peça (o vértice da curva ou do tê).
    const centro = ponto([e.x, e.y, base + (e.z ?? 0)]);
    for (const porta of portas) out.push({ elementId: e.id, cor, dn: null, a: porta, b: centro });
  }
  return out;
}

/** Um segmento de rede já em mm de papel. */
export interface RedeNoPapel {
  cor: string;
  dn: number | null;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Projeta os eixos das redes (isométrico) no quadro da vista; vazio nas demais vistas. */
export function redesDaCenaVista3d(cena: CenaVetorial, p: Project, vp: SheetViewport): RedeNoPapel[] {
  const out: RedeNoPapel[] = [];
  if (!cena.eixos || cena.eixos.length === 0) return out;
  const orb = cameraDoQuadro(p, vp, cena);
  const camera = orb.camera;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewProj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const clip4 = new THREE.Vector4();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const pa = { x: 0, y: 0 };
  const pb = { x: 0, y: 0 };
  for (const eixo of cena.eixos) {
    paraPapel(a.fromArray(eixo.a), viewProj, vp, clip4, pa);
    paraPapel(b.fromArray(eixo.b), viewProj, vp, clip4, pb);
    const t = Number.isFinite(pa.x) && Number.isFinite(pb.x) ? recortaSegmento(pa, pb, vp) : null;
    if (t) out.push({ cor: eixo.cor, dn: eixo.dn, x0: t.a.x, y0: t.a.y, x1: t.b.x, y1: t.b.y });
  }
  return out;
}

const TEXTO_DN_MM = 2;

/** Traços coloridos das redes e o diâmetro de cada trecho que tenha espaço, sem textos sobrepostos. */
export function acrescentarRedes(out: ViewportParts, redes: readonly RedeNoPapel[], vp: SheetViewport): ViewportParts {
  for (const r of redes) out.paths.push({ pts: [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y1 }], closed: false, widthMm: 0.5, color: r.cor });
  const ocupadas: [number, number, number, number][] = [];
  const comprimento = (r: RedeNoPapel): number => Math.hypot(r.x1 - r.x0, r.y1 - r.y0);
  for (const r of [...redes].sort((a, b) => comprimento(b) - comprimento(a))) {
    const len = comprimento(r);
    if (r.dn === null || len < 8) continue;
    const text = `DN ${Math.round(r.dn)}`;
    const w = text.length * TEXTO_DN_MM * 0.6;
    const [nx, ny] = [-(r.y1 - r.y0) / len, (r.x1 - r.x0) / len];
    const base = 0.8 + (Math.abs(nx) * w + Math.abs(ny) * TEXTO_DN_MM) / 2;
    const tentativas = [1, 1.6, 2.4].flatMap((m) => [0.5, 0.3, 0.7, 0.15, 0.85].flatMap((t) => [[t, base * m], [t, -base * m]] as const));
    for (const [t, folga] of tentativas) {
      const x = r.x0 + (r.x1 - r.x0) * t + nx * folga;
      const y = r.y0 + (r.y1 - r.y0) * t + ny * folga;
      const caixa: [number, number, number, number] = [x - w / 2 - 0.4, y - TEXTO_DN_MM / 2 - 0.4, x + w / 2 + 0.4, y + TEXTO_DN_MM / 2 + 0.4];
      const fora = caixa[0] < vp.at.x || caixa[2] > vp.at.x + vp.size.w || caixa[1] < vp.at.y || caixa[3] > vp.at.y + vp.size.h;
      const bate = ocupadas.some((o) => caixa[0] < o[2] && caixa[2] > o[0] && caixa[1] < o[3] && caixa[3] > o[1]);
      // O texto também não pode cair sobre linha nenhuma do desenho (tubos e contornos das peças).
      const quadro = { at: { x: caixa[0], y: caixa[1] }, size: { w: caixa[2] - caixa[0], h: caixa[3] - caixa[1] } } as SheetViewport;
      if (fora || bate || out.paths.some((l) => recortaSegmento(l.pts[0]!, l.pts[1]!, quadro) !== null)) continue;
      ocupadas.push(caixa);
      out.texts.push({ at: { x, y: y - TEXTO_DN_MM / 2 }, text, sizeMm: TEXTO_DN_MM, rotation: 0, center: true, color: r.cor });
      break;
    }
  }
  return out;
}
