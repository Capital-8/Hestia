import type { FacePeca, MapeamentoTexturaPeca } from './familia/tipos.ts';
import type { MaterialTextura } from './materialBlocks.ts';
import type { Material } from './types.ts';

/*
 * Escala e rotação da textura por PEÇA (0.2.9). A peça guarda `mapeamento` em metros reais (lado do ladrilho) e graus;
 * sem ele vale a escala/rotação do material. O editor, a vista 3D do projeto e o render recebem a mesma variante de
 * material (`<id>~map...`), que compartilha o bitmap do material base: nenhuma textura é duplicada por peça.
 */

export const SEPARADOR_MAPEAMENTO = '~map';

/** Normaliza um mapeamento vindo de arquivo/interface: só números finitos, escala positiva. */
export function normalizarMapeamentoPeca(m: MapeamentoTexturaPeca | null | undefined): MapeamentoTexturaPeca | undefined {
  if (!m || typeof m !== 'object') return undefined;
  const out: MapeamentoTexturaPeca = {};
  if (typeof m.escalaMetros === 'number' && Number.isFinite(m.escalaMetros) && m.escalaMetros > 0) {
    out.escalaMetros = Math.min(1000, Math.max(0.001, m.escalaMetros));
  }
  if (typeof m.rotacaoGraus === 'number' && Number.isFinite(m.rotacaoGraus)) {
    out.rotacaoGraus = Math.round(m.rotacaoGraus * 100) / 100;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

type PecaComMapeamento = {
  veio?: 'a' | 'b' | 'livre' | null;
  mapeamento?: MapeamentoTexturaPeca;
  faces?: Partial<Record<FacePeca, { giro?: 0 | 90 | 180 | 270 } | undefined>>;
};

/**
 * Mapeamento EFETIVO da peça (ou da face): escala da peça e rotação = giro da face + rotação da peça. Ausente quando
 * não muda nada face ao padrão do material.
 */
export function mapeamentoDaPeca(peca: PecaComMapeamento, face?: FacePeca): MapeamentoTexturaPeca | undefined {
  const prop = normalizarMapeamentoPeca(peca.mapeamento);
  const giro = face === undefined ? 0 : (peca.faces?.[face]?.giro ?? 0);
  const rot = giro + (prop?.rotacaoGraus ?? 0);
  const out: MapeamentoTexturaPeca = {};
  if (prop?.escalaMetros !== undefined) out.escalaMetros = prop.escalaMetros;
  if (rot !== 0) out.rotacaoGraus = rot;
  return Object.keys(out).length > 0 ? out : undefined;
}

const num = (n: number): string => {
  const r = Math.round(n * 1e4) / 1e4;
  return String(r === 0 ? 0 : r);
};

/** Id da variante de mapeamento da peça (`<id>~maps<escala>r<rotação>`); sem mudança devolve o próprio id. */
export function idComMapeamento(materialId: string, m: MapeamentoTexturaPeca | undefined): string {
  const n = normalizarMapeamentoPeca(m);
  if (n === undefined) return materialId;
  const escala = n.escalaMetros !== undefined ? `s${num(n.escalaMetros)}` : '';
  const rot = n.rotacaoGraus !== undefined && n.rotacaoGraus !== 0 ? `r${num(n.rotacaoGraus)}` : '';
  if (escala === '' && rot === '') return materialId;
  return `${materialId}${SEPARADOR_MAPEAMENTO}${escala}${rot}`;
}

export interface MapeamentoLido {
  base: string;
  mapeamento: MapeamentoTexturaPeca;
}

/** Inverso de `idComMapeamento`; `null` quando o id não é uma variante de mapeamento. */
export function lerMapeamento(id: string): MapeamentoLido | null {
  const m = /^(.*)~map(?:s([0-9]+(?:\.[0-9]+)?))?(?:r(-?[0-9]+(?:\.[0-9]+)?))?$/.exec(id);
  if (!m || (m[2] === undefined && m[3] === undefined)) return null;
  const mapeamento: MapeamentoTexturaPeca = {};
  if (m[2] !== undefined) mapeamento.escalaMetros = Number(m[2]);
  if (m[3] !== undefined) mapeamento.rotacaoGraus = Number(m[3]);
  return { base: m[1]!, mapeamento };
}

/** Textura do material com a escala/rotação da peça aplicada (escala absoluta em metros; rotação soma à do material). */
export function texturaComMapeamento(t: MaterialTextura, m: MapeamentoTexturaPeca): MaterialTextura {
  const n = normalizarMapeamentoPeca(m);
  if (n === undefined) return t;
  return {
    ...t,
    ...(n.escalaMetros !== undefined ? { escalaMetros: n.escalaMetros } : {}),
    rotacao: t.rotacao + (n.rotacaoGraus ?? 0),
  };
}

const cache = new WeakMap<Material, Map<string, Material>>();

/** Cópia do material com a escala/rotação da peça; compartilha o mesmo bitmap (só a matriz muda). Nunca muta a entrada. */
export function materialComMapeamento(m: Material, mapa: MapeamentoTexturaPeca | undefined, id?: string): Material {
  const n = normalizarMapeamentoPeca(mapa);
  if (n === undefined) return id === undefined || id === m.id ? m : { ...m, id };
  const chave = `${JSON.stringify(n)}|${id ?? ''}`;
  let porChave = cache.get(m);
  if (!porChave) cache.set(m, (porChave = new Map()));
  const feito = porChave.get(chave);
  if (feito) return feito;
  const t = m.aparencia?.textura;
  const novo: Material = {
    ...m,
    ...(id !== undefined ? { id } : {}),
    ...(t !== undefined && m.aparencia !== undefined ? { aparencia: { ...m.aparencia, textura: texturaComMapeamento(t, n) } } : {}),
  };
  porChave.set(chave, novo);
  return novo;
}
