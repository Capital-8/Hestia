import { boxOf, type Vec2 } from '@hestia/geom';
import type { DirecaoArmaduraLaje, Id, Project, Slab } from './types.ts';
import { isBeam, isSlab } from './types.ts';

/**
 * Direção da armadura principal da laje: as regras "X" correm na direção principal e as "Y" na perpendicular. É só
 * geometria (eixo do desenho); nada aqui dimensiona ou verifica. Ausente = eixos X e Y do projeto, como sempre foi.
 */

export const MODOS_DIRECAO_LAJE = ['automatica', 'borda', 'viga', 'angulo'] as const;

const TOL_GRAUS = 1e-6;

/** Leva um ângulo em graus para [0, 180): a direção de uma barra não tem sentido. */
export function normalizarGrausDirecao(graus: number): number {
  let g = graus % 180;
  if (g < 0) g += 180;
  if (g < TOL_GRAUS || 180 - g < TOL_GRAUS) return 0;
  return Math.abs(g - 90) < TOL_GRAUS ? 90 : g;
}

const grausDoSegmento = (a: Vec2, b: Vec2): number | null =>
  Math.hypot(b.x - a.x, b.y - a.y) < 1e-9 ? null : normalizarGrausDirecao((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);

/** Cosseno e seno da direção, exatos nos múltiplos de 90 graus (a malha alinhada aos eixos não ganha ruído). */
export function cosSenDirecao(graus: number): { cos: number; sen: number } {
  if (graus === 0) return { cos: 1, sen: 0 };
  if (graus === 90) return { cos: 0, sen: 1 };
  if (graus === -90) return { cos: 0, sen: -1 };
  const r = (graus * Math.PI) / 180;
  return { cos: Math.cos(r), sen: Math.sin(r) };
}

const MENOR_VAO = new WeakMap<readonly Vec2[], number>();

/** Direção (graus) do lado menor do menor retângulo que envolve o contorno. Empate (quadrado): a mais próxima do eixo X. */
export function direcaoMenorVao(contorno: readonly Vec2[]): number {
  const salvo = MENOR_VAO.get(contorno);
  if (salvo !== undefined) return salvo;
  let melhor = { area: Infinity, graus: 0 };
  const n = contorno.length;
  for (let i = 0; i < n; i++) {
    const g = grausDoSegmento(contorno[i]!, contorno[(i + 1) % n]!);
    if (g === null) continue;
    const { cos, sen } = cosSenDirecao(g);
    const c = boxOf(contorno.map((q) => ({ x: q.x * cos + q.y * sen, y: -q.x * sen + q.y * cos })));
    const w = c.maxX - c.minX;
    const h = c.maxY - c.minY;
    const area = w * h;
    const quadrado = Math.abs(w - h) <= 1e-6 * Math.max(w, h);
    const a = normalizarGrausDirecao(g);
    const b = normalizarGrausDirecao(g + 90);
    const doEixo = (v: number): number => Math.min(v, 180 - v);
    const graus = quadrado ? (doEixo(a) <= doEixo(b) ? a : b) : w < h ? a : b;
    if (area < melhor.area * (1 - 1e-9)) melhor = { area, graus };
  }
  MENOR_VAO.set(contorno, melhor.graus);
  return melhor.graus;
}

/** Direção resolvida (graus, anti-horário a partir do X do projeto, em [0, 180)). Referência perdida usa o último ângulo. */
export function grausDirecaoLaje(project: Pick<Project, 'elements'>, slab: Pick<Slab, 'boundary' | 'direcaoArmadura'>): number {
  const d = slab.direcaoArmadura;
  if (!d) return 0;
  const reserva = typeof d.graus === 'number' && Number.isFinite(d.graus) ? d.graus : 0;
  let base = reserva;
  if (d.modo === 'automatica') base = direcaoMenorVao(slab.boundary);
  else if (d.modo === 'borda') {
    const a = slab.boundary[d.borda ?? -1];
    const b = slab.boundary[((d.borda ?? -1) + 1) % slab.boundary.length];
    base = (a && b ? grausDoSegmento(a, b) : null) ?? reserva;
  } else if (d.modo === 'viga') {
    const v = d.vigaId ? project.elements[d.vigaId] : undefined;
    base = (isBeam(v) ? grausDoSegmento(v.a, v.b) : null) ?? reserva;
  }
  return normalizarGrausDirecao(base + (d.modo !== 'angulo' && d.perpendicular ? 90 : 0));
}

/** Direção para a borda `borda` da laje (guarda o ângulo atual como reserva). */
export function direcaoPelaBorda(slab: Pick<Slab, 'boundary'>, borda: number): DirecaoArmaduraLaje | null {
  const a = slab.boundary[borda];
  const b = slab.boundary[(borda + 1) % slab.boundary.length];
  const graus = a && b ? grausDoSegmento(a, b) : null;
  return graus === null ? null : { modo: 'borda', borda, graus };
}

/** Direção paralela à viga `vigaId` (viga curva: a corda). */
export function direcaoPelaViga(project: Pick<Project, 'elements'>, vigaId: Id): DirecaoArmaduraLaje | null {
  const v = project.elements[vigaId];
  const graus = isBeam(v) ? grausDoSegmento(v.a, v.b) : null;
  return graus === null ? null : { modo: 'viga', vigaId, graus };
}

/** A mesma direção girada 90 graus, mantendo o vínculo com a borda, a viga ou o menor vão. */
export function direcaoGirada90(d: DirecaoArmaduraLaje | undefined): DirecaoArmaduraLaje {
  if (!d) return { modo: 'angulo', graus: 90 };
  if (d.modo === 'angulo') return { ...d, graus: normalizarGrausDirecao((d.graus ?? 0) + 90) };
  const { perpendicular, ...resto } = d;
  return perpendicular ? resto : { ...resto, perpendicular: true };
}

/** Motivo de direção inválida, ou null. Campo ausente é válido. */
export function issueDirecaoArmadura(v: unknown): string | null {
  if (v === undefined) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'direcaoArmadura deve ser um objeto.';
  const d = v as Record<string, unknown>;
  if (!(MODOS_DIRECAO_LAJE as readonly unknown[]).includes(d.modo)) return 'direcaoArmadura: modo inválido.';
  if (d.graus !== undefined && (typeof d.graus !== 'number' || !Number.isFinite(d.graus))) return 'direcaoArmadura: ângulo inválido.';
  if (d.modo === 'angulo' && d.graus === undefined) return 'direcaoArmadura: falta o ângulo.';
  if (d.modo === 'borda' && (!Number.isInteger(d.borda) || (d.borda as number) < 0)) return 'direcaoArmadura: borda inválida.';
  if (d.modo === 'viga' && (typeof d.vigaId !== 'string' || d.vigaId === '')) return 'direcaoArmadura: viga inválida.';
  if (d.perpendicular !== undefined && typeof d.perpendicular !== 'boolean') return 'direcaoArmadura: perpendicular deve ser booleano.';
  return null;
}

/** Ângulo fixo com a direção que a laje tem agora (perdeu a viga, ou foi copiada sem ela). */
export function direcaoComoAngulo(project: Pick<Project, 'elements'>, slab: Pick<Slab, 'boundary' | 'direcaoArmadura'>): DirecaoArmaduraLaje {
  return { modo: 'angulo', graus: grausDirecaoLaje(project, slab) };
}

/** Atualiza o ângulo de reserva do vínculo com a viga ou a borda (antes de copiar para fora do projeto). */
export function direcaoComReserva(project: Pick<Project, 'elements'>, slab: Pick<Slab, 'boundary' | 'direcaoArmadura'>): DirecaoArmaduraLaje | undefined {
  const d = slab.direcaoArmadura;
  if (!d || (d.modo !== 'viga' && d.modo !== 'borda')) return d;
  const { perpendicular: _p, ...semGiro } = d;
  return { ...d, graus: grausDirecaoLaje(project, { boundary: slab.boundary, direcaoArmadura: semGiro }) };
}

/** Direção depois de transformar a laje. `n` = vértices do contorno (o espelho inverte o anel: a borda k vira n−2−k). */
export function transformarDirecao(d: DirecaoArmaduraLaje, giraGraus: (graus: number) => number, espelho: boolean, n: number): DirecaoArmaduraLaje {
  return {
    ...d,
    ...(d.graus !== undefined ? { graus: normalizarGrausDirecao(giraGraus(d.graus)) } : {}),
    ...(espelho && d.modo === 'borda' && d.borda !== undefined && n > 0 ? { borda: (((n - 2 - d.borda) % n) + n) % n } : {}),
  };
}

const igual = (a: Vec2, b: Vec2): boolean => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
const distSegmento = (q: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.min(1, Math.max(0, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t);
};

/**
 * Borda do contorno novo que corresponde à borda `borda` do antigo: a mesma aresta (em qualquer sentido); com o mesmo
 * número de vértices, a de mesmo índice; senão, a paralela mais próxima do meio da antiga.
 */
export function bordaCorrespondente(antigo: readonly Vec2[], novo: readonly Vec2[], borda: number): number {
  const a = antigo[borda];
  const b = antigo[(borda + 1) % antigo.length];
  if (!a || !b) return borda;
  const n = novo.length;
  const aresta = (i: number): [Vec2, Vec2] => [novo[i]!, novo[(i + 1) % n]!];
  for (let i = 0; i < n; i++) {
    const [p, q] = aresta(i);
    if ((igual(p, a) && igual(q, b)) || (igual(p, b) && igual(q, a))) return i;
  }
  if (n === antigo.length) return borda;
  const g0 = grausDoSegmento(a, b) ?? 0;
  const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let melhor = { i: Math.min(borda, n - 1), custo: Infinity };
  for (let i = 0; i < n; i++) {
    const [p, q] = aresta(i);
    const g = grausDoSegmento(p, q);
    if (g === null) continue;
    const dif = Math.abs(g - g0);
    const desvio = Math.min(dif, 180 - dif);
    const custo = desvio * 1000 + distSegmento(meio, p, q);
    if (custo < melhor.custo) melhor = { i, custo };
  }
  return melhor.i;
}

/** Laje com contorno novo (`next`): a borda de referência continua sendo a mesma aresta. */
export function acompanharBorda(antes: Slab, next: Slab): Slab {
  const d = next.direcaoArmadura;
  if (!d || d.modo !== 'borda' || d.borda === undefined || antes.boundary === next.boundary) return next;
  const borda = bordaCorrespondente(antes.boundary, next.boundary, d.borda);
  return borda === d.borda ? next : { ...next, direcaoArmadura: { ...d, borda } };
}

/** Lajes alinhadas a vigas que vão ser apagadas ficam com o ângulo que tinham (chamar antes de apagar). */
export function soltarLajesDeVigas(p: Project, apagados: ReadonlySet<Id>): void {
  for (const e of Object.values(p.elements)) {
    if (!isSlab(e) || apagados.has(e.id)) continue;
    const d = e.direcaoArmadura;
    if (d?.modo === 'viga' && d.vigaId && apagados.has(d.vigaId)) p.elements[e.id] = { ...e, direcaoArmadura: direcaoComoAngulo(p, e) };
  }
}

/** Cópia da laje: segue a cópia da viga quando ela foi junto; senão guarda o ângulo que a cópia tem. */
export function direcaoNaCopia(d: DirecaoArmaduraLaje, idMap: Readonly<Record<Id, Id>>): DirecaoArmaduraLaje {
  if (d.modo !== 'viga' || !d.vigaId) return d;
  const nova = idMap[d.vigaId];
  if (nova) return { ...d, vigaId: nova };
  return { modo: 'angulo', graus: normalizarGrausDirecao((d.graus ?? 0) + (d.perpendicular ? 90 : 0)) };
}

