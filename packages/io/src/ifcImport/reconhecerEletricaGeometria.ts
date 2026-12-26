import { familiaDaBiblioteca, isWall, wallThicknessOf, wallType, type Familia, type Id, type Project, type Wall } from '@hestia/model';

export {
  analisarSegmentoRetaDoProduto,
  limitesDoCorpo,
  segmentoRetaDaMalha,
  segmentoRetaDoIfc,
  segmentoRetaDoProduto,
  type Limites3D,
  type SegmentoReta,
} from './reconhecerEletricaGeometriaMalha.ts';
export {
  limitesDaRepresentacao,
  limitesLocais,
  placementDoProduto,
  valorDoParametro,
} from './reconhecerEletricaGeometriaLimites.ts';

// ───────────────────────── parede e pose ─────────────────────────

export interface ParedeLocalizada {
  parede: Wall;
  lado: 'esquerda' | 'direita';
  aoLongo: number;
  comprimento: number;
  d: { x: number; y: number };
  df: { x: number; y: number };
  nf: { x: number; y: number };
  meia: number;
}

/** Parede reta e vertical do nível mais próxima do ponto (mesma regra de captura da inserção normal). */
export function localizarParede(
  p: Project,
  paredes: readonly Wall[],
  levelId: Id,
  ponto: { x: number; y: number },
  tol = 0.4,
): ParedeLocalizada | null {
  let melhor: { parede: Wall; lado: 'esquerda' | 'direita'; aoLongo: number; comprimento: number; d: { x: number; y: number }; custo: number } | null = null;
  for (const w of paredes) {
    if (w.levelId !== levelId || w.sag !== 0 || (w.tilt !== undefined && w.tilt !== 0)) continue;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const comprimento = Math.hypot(dx, dy);
    if (!(comprimento > 1e-6)) continue;
    const d = { x: dx / comprimento, y: dy / comprimento };
    let espessura: number;
    try {
      espessura = wallThicknessOf(wallType(p, w));
    } catch {
      continue;
    }
    const meia = espessura / 2;
    const rx = ponto.x - w.a.x;
    const ry = ponto.y - w.a.y;
    const s = rx * d.x + ry * d.y;
    const q = -rx * d.y + ry * d.x;
    if (s < -tol || s > comprimento + tol) continue;
    const custo = Math.abs(Math.abs(q) - meia);
    if (Math.abs(q) > meia + tol) continue;
    if (melhor && custo >= melhor.custo) continue;
    melhor = { parede: w, lado: q >= 0 ? 'esquerda' : 'direita', aoLongo: Math.max(0, Math.min(comprimento, s)), comprimento, d, custo };
  }
  if (!melhor) return null;
  const { parede, lado, aoLongo, comprimento, d } = melhor;
  const n = { x: -d.y, y: d.x };
  const esquerda = lado === 'esquerda';
  const espessura = wallThicknessOf(wallType(p, parede));
  return {
    parede,
    lado,
    aoLongo,
    comprimento,
    d,
    df: esquerda ? d : { x: -d.x, y: -d.y },
    nf: esquerda ? n : { x: -n.x, y: -n.y },
    meia: espessura / 2,
  };
}

/** Pose (x, y, rotation) de uma peça de `larguraMm` centrada em `aoLongo` na face, com a frente rente à face. */
export function poseNaFace(face: ParedeLocalizada, aoLongo: number, larguraMm: number): { x: number; y: number; rotation: number } {
  const c = {
    x: face.parede.a.x + face.d.x * aoLongo + face.nf.x * face.meia,
    y: face.parede.a.y + face.d.y * aoLongo + face.nf.y * face.meia,
  };
  const meia = larguraMm / 2000;
  const rotB = Math.atan2(-face.df.y, -face.df.x);
  return {
    x: c.x + face.df.x * meia,
    y: c.y + face.df.y * meia,
    rotation: rotB <= -Math.PI ? rotB + 2 * Math.PI : rotB,
  };
}

/** Rotação (rad) que deixa o +Y local entrando na parede e a frente (–Y) virada para o ambiente. */
export function rotacaoParaAmbiente(face: ParedeLocalizada): number {
  const r = Math.atan2(face.nf.x, -face.nf.y);
  return r <= -Math.PI ? r + 2 * Math.PI : r;
}

/** Gira um vetor 2D em torno da origem. */
export function rotacionar2D(p: { x: number; y: number }, angulo: number): { x: number; y: number } {
  const c = Math.cos(angulo), s = Math.sin(angulo);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Paredes retas/verticais do projeto (para localizar hospedeiros sem varrer o projeto por peça). */
export function paredesDoProjeto(p: Project): Wall[] {
  const out: Wall[] = [];
  for (const e of Object.values(p.elements)) if (isWall(e)) out.push(e);
  return out;
}

/** Procura a família no projeto ou na biblioteca (sem alterar o projeto). */
export function familiaPara(project: Project, familyId: string): Familia | undefined {
  return project.componentFamilies?.[familyId] ?? familiaDaBiblioteca(familyId);
}
