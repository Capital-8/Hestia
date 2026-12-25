import { levelElevation, type Component, type Familia, type Project } from '@hestia/model';
import { caixaDoComponente, resolverComponente } from '@hestia/engine';
import { IDENTITY, applyMat, add3, composeMat, mul3, pt3, type IfcFile, type Mat, type Pt3 } from './ifc.ts';
import { refId, type StepEntity, type StepValue } from './step.ts';
import type { Limites3D } from './reconhecerEletricaGeometriaMalha.ts';

const PLACEMENTS = new WeakMap<IfcFile, Map<number, Mat>>();
const AXIS_PLACEMENTS = new WeakMap<IfcFile, Map<number, Mat>>();
const DIRECTIONS = new WeakMap<IfcFile, Map<number, Pt3>>();

/** `IfcLocalPlacement` do produto, guardado por entidade (a importação pergunta a mesma posição várias vezes). */
export function placementDoProduto(f: IfcFile, e: StepEntity): Mat {
  let porEntidade = PLACEMENTS.get(f);
  if (!porEntidade) { porEntidade = new Map(); PLACEMENTS.set(f, porEntidade); }
  let m = porEntidade.get(e.id);
  if (!m) { m = f.productPlacement(e); porEntidade.set(e.id, m); }
  return m;
}

export function axisPlacementMemo(f: IfcFile, v: StepValue | undefined): Mat {
  const id = refId(v);
  if (id == null) return IDENTITY;
  let porEntidade = AXIS_PLACEMENTS.get(f);
  if (!porEntidade) { porEntidade = new Map(); AXIS_PLACEMENTS.set(f, porEntidade); }
  let m = porEntidade.get(id);
  if (!m) {
    m = f.axisPlacement(v);
    if (m.o.x === 0 && m.o.y === 0 && m.o.z === 0 && m.x.x === 1 && m.y.y === 1 && m.z.z === 1 && m.x.y === 0 && m.x.z === 0 && m.y.x === 0 && m.y.z === 0 && m.z.x === 0 && m.z.y === 0) m = IDENTITY;
    porEntidade.set(id, m);
  }
  return m;
}

export function directionMemo(f: IfcFile, v: StepValue | undefined, fallback: Pt3): Pt3 {
  const id = refId(v);
  if (id == null) return fallback;
  let porEntidade = DIRECTIONS.get(f);
  if (!porEntidade) { porEntidade = new Map(); DIRECTIONS.set(f, porEntidade); }
  let d = porEntidade.get(id);
  if (!d) { d = f.direction(v, fallback); porEntidade.set(id, d); }
  return d;
}

/** Caixa envolvente rápida de uma representação formada só por extrusões simples (retângulo/círculo). */
export function limitesDaRepresentacao(f: IfcFile, e: StepEntity): Limites3D | null {
  const shape = f.ent(e, 6);
  if (!shape) return null;
  const mat = placementDoProduto(f, e);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let achou = false;
  for (const rep of f.list(shape, 2)) {
    if (f.text(rep, 1).toUpperCase() !== 'BODY') continue;
    for (const item of f.list(rep, 3)) {
      if (item.type !== 'IFCEXTRUDEDAREASOLID') return null;
      const profile = f.ent(item, 0);
      if (!profile) return null;
      const L = f.units.length;
      let halfX: number;
      let halfY: number;
      let round = false;
      if (profile.type === 'IFCCIRCLEPROFILEDEF') {
        const r = (f.num(profile, 3) ?? 0) * L;
        if (!(r > 0)) return null;
        halfX = r;
        halfY = r;
        round = true;
      } else if (profile.type === 'IFCRECTANGLEPROFILEDEF') {
        const x = (f.num(profile, 3) ?? 0) * L;
        const y = (f.num(profile, 4) ?? 0) * L;
        if (!(x > 0 && y > 0)) return null;
        halfX = x / 2;
        halfY = y / 2;
      } else return null;
      const p2 = f.ent(profile, 2);
      const offset = p2 ? (f.point(p2.args[0]) ?? pt3(0, 0, 0)) : pt3(0, 0, 0);
      const axis = axisPlacementMemo(f, item.args[1]);
      const local = axis === IDENTITY ? mat : composeMat(mat, axis);
      const dirLocal = directionMemo(f, item.args[2], pt3(0, 0, 1));
      const depth = (f.num(item, 3) ?? 0) * L;
      if (!(depth > 0)) return null;
      const linear: Mat = { o: pt3(0, 0, 0), x: local.x, y: local.y, z: local.z };
      const lift = applyMat(linear, mul3(dirLocal, depth));
      const perfil: Pt3[] = [];
      if (round) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          perfil.push(pt3(offset.x + Math.cos(a) * halfX, offset.y + Math.sin(a) * halfY, 0));
        }
      } else {
        perfil.push(
          pt3(offset.x - halfX, offset.y - halfY, 0),
          pt3(offset.x + halfX, offset.y - halfY, 0),
          pt3(offset.x + halfX, offset.y + halfY, 0),
          pt3(offset.x - halfX, offset.y + halfY, 0),
        );
      }
      for (const p of perfil) {
        const a = applyMat(local, p);
        const b = add3(a, lift);
        for (const q of [a, b]) {
          if (q.x < minX) minX = q.x;
          if (q.y < minY) minY = q.y;
          if (q.z < minZ) minZ = q.z;
          if (q.x > maxX) maxX = q.x;
          if (q.y > maxY) maxY = q.y;
          if (q.z > maxZ) maxZ = q.z;
        }
      }
      achou = true;
    }
  }
  if (!achou || minX === Infinity) return null;
  return {
    min: pt3(minX, minY, minZ),
    max: pt3(maxX, maxY, maxZ),
    centro: pt3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2),
  };
}

// ───────────────────────── limites locais das famílias ─────────────────────────

const CACHE_LIMITES = new WeakMap<Familia, Map<string, Limites3D>>();

const MINUS_Y = new Set([
  'fam_caixa_passagem',
  'fam_caixa_medicao',
  'fam_cigarra',
  'fam_botao_campainha_parede',
  'fam_campainha',
  'fam_medidor',
  'fam_caixa_telefone',
  'fam_quadro_geral',
  'fam_luz_arandela',
  'fam_minuteria',
  'fam_saida_som_parede',
  'fam_relogio_parede',
]);

function usaFormula(familia: Familia): boolean {
  return /^(fam_luz_|fam_luminaria_|fam_tomada|fam_interruptor|fam_ponto_|fam_sensor|fam_caixa_|fam_quadro_|fam_medidor|fam_haste_|fam_disjuntor_|fam_cigarra|fam_campainha|fam_botao_campainha|fam_minuteria|fam_eletro|fam_leito)/.test(familia.id);
}

function limitesPorFormula(familia: Familia, typeId: string | null, valores?: Record<string, unknown>): Limites3D {
  const tipo = familia.tipos.find((t) => t.id === (typeId ?? familia.tipoPadrao));
  const valor = (id: string, padrao: number): number => {
    const v = valores?.[id] ?? tipo?.valores[id] ?? familia.parametros.find((p) => p.id === id)?.padrao;
    return typeof v === 'number' && Number.isFinite(v) ? v : padrao;
  };
  const L = valor('L', 76) / 1000;
  const A = valor('A', 114) / 1000;
  const P = valor('P', 50) / 1000;
  const temHInst = familia.parametros.some((p) => p.id === 'hInst');
  const hInst = temHInst ? valor('hInst', 0) / 1000 : 0;
  if (/^fam_(eletroduto|eletrocalha|leito)/.test(familia.id)) {
    const min = pt3(-A / 2, -P / 2, 0);
    const max = pt3(A / 2, P / 2, L);
    return { min, max, centro: pt3(0, 0, L / 2) };
  }
  const x0 = 0, x1 = L;
  let y0 = 0, y1 = P;
  if (MINUS_Y.has(familia.id)) { y0 = -P; y1 = 0; }
  let z0 = temHInst ? hInst : 0;
  let z1 = z0 + A;
  if (familia.id === 'fam_caixa_passagem_piso') { z1 = temHInst ? hInst : 0; z0 = z1 - A; }
  if (familia.id === 'fam_quadro_distribuicao_eletrico') { const c = temHInst ? hInst : 0; z0 = c - A / 2; z1 = c + A / 2; }
  const min = pt3(x0, y0, z0);
  const max = pt3(x1, y1, z1);
  return { min, max, centro: pt3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) };
}

/**
 * Limites locais (m) da família/tipo com os valores dados, no sistema local do componente (antes de x/y/z/rotação).
 * Usa a fórmula dos parâmetros para as famílias elétricas (rápido, sem resolver geometria); famílias de fora caem no
 * resolvedor do motor, com cache. O centro da caixa coincide com o centro da malha importada.
 */
export function limitesLocais(
  p: Project,
  familia: Familia,
  typeId: string | null,
  valores?: Record<string, unknown>,
): Limites3D {
  const params = new Map(familia.parametros.map((q) => [q.id, q]));
  const temHInst = params.has('hInst');
  if (usaFormula(familia)) return limitesPorFormula(familia, typeId, valores);
  const hInst = temHInst && typeof valores?.hInst === 'number' && Number.isFinite(valores.hInst) ? valores.hInst : null;
  const relevantes: Record<string, unknown> = {};
  if (valores) {
    for (const k of Object.keys(valores).sort()) {
      if (k === 'hInst') continue;
      relevantes[k] = valores[k];
    }
  }
  const chave = `${typeId ?? ''}|${JSON.stringify(relevantes)}`;
  let porTipo = CACHE_LIMITES.get(familia);
  if (!porTipo) {
    porTipo = new Map();
    CACHE_LIMITES.set(familia, porTipo);
  }
  const valoresResolvedor = familia.parametros.some((q) => q.id === 'hInst') ? { ...relevantes, hInst: 0 } : relevantes;
  let base = porTipo.get(chave);
  if (!base) {
    const projeto: Project = {
      ...p,
      componentFamilies: { ...(p.componentFamilies ?? {}), [familia.id]: familia },
    };
    const nivel = p.levels[0]?.id ?? 'lv_0';
    const dummy: Component = {
      id: '__limites__',
      kind: 'component',
      familyId: familia.id,
      typeId,
      levelId: nivel,
      order: 0,
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: '',
      ...(Object.keys(valoresResolvedor).length > 0 ? { values: valoresResolvedor as Component['values'] } : {}),
    };
    let calculado: Limites3D | null = null;
    try {
      const res = resolverComponente(projeto, dummy);
      const caixa = caixaDoComponente(projeto, dummy, res);
      if (caixa) {
        const elev = p.levels.some((l) => l.id === nivel) ? levelElevation(projeto, nivel) : 0;
        const min = pt3(caixa.min[0], caixa.min[1], caixa.min[2] - elev);
        const max = pt3(caixa.max[0], caixa.max[1], caixa.max[2] - elev);
        calculado = { min, max, centro: pt3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2) };
      }
    } catch {
      calculado = null;
    }
    base = calculado ?? limitesPorFormula(familia, typeId, valoresResolvedor);
    porTipo.set(chave, base);
  }
  if (temHInst && hInst !== null) {
    const dz = hInst / 1000;
    return {
      min: pt3(base.min.x, base.min.y, base.min.z + dz),
      max: pt3(base.max.x, base.max.y, base.max.z + dz),
      centro: pt3(base.centro.x, base.centro.y, base.centro.z + dz),
    };
  }
  return base;
}

/** Valor numérico de um parâmetro da família para o tipo (ou padrão), com reserva. */
export function valorDoParametro(familia: Familia, typeId: string | null, id: string, reserva: number): number {
  const tipo = familia.tipos.find((t) => t.id === (typeId ?? familia.tipoPadrao));
  const v = tipo?.valores[id] ?? familia.parametros.find((p) => p.id === id)?.padrao;
  return typeof v === 'number' && Number.isFinite(v) ? v : reserva;
}
