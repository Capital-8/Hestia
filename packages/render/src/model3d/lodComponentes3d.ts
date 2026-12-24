import {
  dimmerDaLuzDaInstancia,
  luzDaInstancia,
  luzDaInstanciaAcesa,
  type Component,
  type Familia,
} from '@hestia/model';

/*
 * LOD das famílias elétricas, de preventivo e de quadro (perf 3D): cada família com mais de ~400 triângulos por instância
 * ganha uma versão simples (caixa/cilindro com a mesma caixa envolvente e a cor principal), usada quando há mais de N
 * instâncias iguais visíveis ou quando a peça ocupa poucos pixels. No zoom (peça grande na tela), na seleção e no render a
 * malha detalhada continua valendo; a regra é pura e testável, quem aplica é `componentSolids.ts`/ModelScene.
 */

/** Acima deste número de triângulos por instância a família participa do LOD simples. */
export const TRIANGULOS_MINIMOS_LOD = 400;
/** Acima deste número de instâncias iguais visíveis a versão simples substitui a detalhada. */
export const INSTANCIAS_LIMITE_LOD = 16;
/** Até esta projeção (maior lado da caixa em px) a peça é pequena demais para o detalhe aparecer. */
export const PIXELS_PEQUENOS_LOD = 24;
/** A partir desta projeção (px) a peça está em zoom: volta sempre a malha detalhada. */
export const PIXELS_DETALHE_LOD = 96;

const CATEGORIAS_ELETRICAS = new Set(['dispositivo_eletrico', 'luminaria', 'eletroduto']);

/**
 * Família elétrica, de preventivo de incêndio ou de quadro (a lista de ids `fam_inc_`/`fam_quadro` cobre as antigas).
 * Qualquer família com fonte de luz (`familia.luz`) também é elegível: a versão simples dela preserva o difusor
 * emissivo num grupo próprio, sem lista de ids de família.
 */
export function familiaElegivelLod(familia: Pick<Familia, 'categoria' | 'disciplina' | 'luz'> | undefined, familyId: string): boolean {
  if (familyId.startsWith('fam_inc_') || familyId.startsWith('fam_quadro')) return true;
  if (!familia) return false;
  if (familia.luz !== undefined) return true;
  return familia.disciplina === 'eletrico' || CATEGORIAS_ELETRICAS.has(familia.categoria);
}

/** Maior lado da caixa (m) projetado em pixels na tela, pela distância à câmera e pelo campo de visão vertical. */
export function pixelsDoTamanho(tamanhoM: number, distanciaM: number, fovGraus: number, alturaTelaPx: number): number {
  if (!(tamanhoM > 0) || !(distanciaM > 0) || !(alturaTelaPx > 0)) return 0;
  const meioFov = (Math.max(1, Math.min(179, fovGraus)) * Math.PI) / 360;
  return (tamanhoM / (2 * distanciaM * Math.tan(meioFov))) * alturaTelaPx;
}

export interface DecisaoLod {
  /** Triângulos da malha detalhada por instância. */
  triangulos: number;
  /** Instâncias iguais visíveis no nível. */
  instanciasVisiveis: number;
  /** Projeção do maior lado da caixa, em pixels. */
  pixels: number;
  /** A instância está selecionada (ou destacada): detalhe sempre. */
  selecionada?: boolean;
  /** Detalhe forçado pela cena (render final, exportação de prancha, zoom). */
  forcarDetalhe?: boolean;
  elegivel?: boolean;
}

/** Decide se a instância sai na versão simples. Zoom (>= 96 px) e seleção pedem sempre a detalhada. */
export function usarLodSimples(d: DecisaoLod): boolean {
  if (d.forcarDetalhe || d.selecionada) return false;
  if (d.elegivel === false) return false;
  if (!(d.triangulos > TRIANGULOS_MINIMOS_LOD)) return false;
  if (d.pixels >= PIXELS_DETALHE_LOD) return false;
  return d.pixels <= PIXELS_PEQUENOS_LOD || d.instanciasVisiveis > INSTANCIAS_LIMITE_LOD;
}

/** Assinatura curta e determinística de um conjunto de ids simples (para a chave do cache de malhas do nível). */
export function assinaturaLod(simples: ReadonlySet<string>): string {
  if (simples.size === 0) return '0';
  const ids = [...simples].sort();
  let h = 0x811c9dc5;
  for (const id of ids) {
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${ids.length}:${h.toString(36)}`;
}

const MATERIAL_EMISSIVO_LUM = /^(.*)~lum_([0-9a-fA-F]{6})_([0-9]+(?:\.[0-9]+)?)$/;

/** Id canônico do material emissivo do difusor no LOD simples (mesma convenção da exportação de cena). */
export function idMaterialEmissivoLuminaria(materialBase: string, cor: string, intensidade: number): string {
  const hex = /^#[0-9a-fA-F]{6}$/.test(cor) ? cor.slice(1).toLowerCase() : 'ffffff';
  return `${materialBase}~lum_${hex}_${intensidade.toFixed(2)}`;
}

/** Decodifica o id `...~lum_<cor>_<intensidade>` do difusor emissivo simples. */
export function lerMaterialEmissivoLuminaria(id: string): { materialBase: string; cor: string; intensidade: number } | null {
  const m = MATERIAL_EMISSIVO_LUM.exec(id);
  if (!m) return null;
  const intensidade = Number(m[3]);
  if (!Number.isFinite(intensidade)) return null;
  return { materialBase: m[1]!, cor: `#${m[2]!.toLowerCase()}`, intensidade };
}

/**
 * Material do difusor da luminária no LOD simples: variante emissiva da família (cor do difusor e intensidade do brilho
 * visível) quando a instância está acesa; senão o material base do difusor. Vale para qualquer família com `luz`.
 */
export function materialDoDifusorLod(
  familia: Pick<Familia, 'luz'> | undefined,
  componente: Component,
  materialBase: string,
): string {
  if (!familia?.luz || !luzDaInstanciaAcesa(componente)) return materialBase;
  const luz = luzDaInstancia(componente, familia);
  if (!luz) return materialBase;
  const dimmer = dimmerDaLuzDaInstancia(componente);
  if (!(dimmer > 0)) return materialBase;
  const cor = luz.diffuserColor ?? luz.color ?? '#ffffff';
  const intensidade = Math.round(18 * dimmer * 100) / 100;
  return idMaterialEmissivoLuminaria(materialBase, cor, intensidade);
}
