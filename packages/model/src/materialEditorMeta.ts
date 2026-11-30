import type { MaterialAjusteCor, MaterialTextura, MaterialTipoRender } from './materialBlocks.ts';
import { normalizarMaterial } from './materialBlocks.ts';
import type { Material } from './types.ts';

export const MATERIAL_TIPOS_RENDER: readonly MaterialTipoRender[] = [
  'generico',
  'vidro',
  'agua',
  'tecido',
  'vegetacao',
  'emissivo',
  'metal',
];

export interface CanaisVisiveisMaterial {
  albedo: boolean;
  rugosidade: boolean;
  relevo: boolean;
  metal: boolean;
  anisotropia: boolean;
  sheen: boolean;
  transparencia: boolean;
  espessura: boolean;
  emissao: boolean;
  folhagem: boolean;
}

export interface TransformacaoMapaMm {
  escalaXMm: number;
  escalaYMm: number;
  travarEscala: boolean;
  deslocXMm: number;
  deslocYMm: number;
  rotacaoGraus: number;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Canais visíveis no Editor de Materiais conforme o tipo selecionado e o modo Avançado. */
export function canaisVisiveisParaTipo(tipo: MaterialTipoRender, advanced = false): CanaisVisiveisMaterial {
  switch (tipo) {
    case 'vidro':
    case 'agua':
      return {
        albedo: true,
        rugosidade: true,
        relevo: true,
        metal: advanced,
        anisotropia: false,
        sheen: false,
        transparencia: true,
        espessura: true,
        emissao: advanced,
        folhagem: false,
      };
    case 'tecido':
      return {
        albedo: true,
        rugosidade: true,
        relevo: true,
        metal: false,
        anisotropia: false,
        sheen: true,
        transparencia: advanced,
        espessura: false,
        emissao: advanced,
        folhagem: false,
      };
    case 'vegetacao':
      return {
        albedo: true,
        rugosidade: true,
        relevo: true,
        metal: false,
        anisotropia: false,
        sheen: false,
        transparencia: true,
        espessura: false,
        emissao: advanced,
        folhagem: true,
      };
    case 'emissivo':
      return {
        albedo: true,
        rugosidade: true,
        relevo: advanced,
        metal: advanced,
        anisotropia: false,
        sheen: false,
        transparencia: advanced,
        espessura: false,
        emissao: true,
        folhagem: false,
      };
    case 'metal':
      return {
        albedo: true,
        rugosidade: true,
        relevo: true,
        metal: true,
        anisotropia: true,
        sheen: false,
        transparencia: advanced,
        espessura: false,
        emissao: advanced,
        folhagem: false,
      };
    case 'generico':
    default:
      return {
        albedo: true,
        rugosidade: true,
        relevo: true,
        metal: true,
        anisotropia: advanced,
        sheen: advanced,
        transparencia: true,
        espessura: advanced,
        emissao: true,
        folhagem: false,
      };
  }
}

/** Infere o tipo semântico inicial quando o material ainda não declarou `aparencia.tipo`. */
export function inferirTipoMaterial(m: Material): MaterialTipoRender {
  const explicit = m.aparencia?.tipo;
  if (explicit) return explicit;
  if ((m.aparencia?.emissivo?.forca ?? 0) > 0.1) return 'emissivo';
  const op = m.aparencia?.opacidade ?? m.opacity;
  if (op < 0.92) {
    return (m.aparencia?.ior ?? 1.5) <= 1.38 ? 'agua' : 'vidro';
  }
  if ((m.aparencia?.metal ?? 0) >= 0.65 || m.category === 'metal') return 'metal';
  if ((m.aparencia?.sheen?.intensidade ?? 0) >= 0.2 || m.category === 'fabric') return 'tecido';
  const idName = `${m.id} ${m.name}`.toLowerCase();
  if (idName.includes('folha') || idName.includes('vegeta') || idName.includes('grama') || idName.includes('leaf')) {
    return 'vegetacao';
  }
  return 'generico';
}

/** Aplica predefinições não destrutivas ao trocar o tipo do material no editor. */
export function aplicarTipoMaterial(m: Material, tipo: MaterialTipoRender): Material {
  const base = structuredClone(m);
  const ap = { ...(base.aparencia ?? {}), tipo };
  const roughCur = clamp(ap.rugosidade ?? 1 - base.gloss * 0.75, 0.02, 1);

  if (tipo === 'vidro') {
    const op = base.opacity > 0.85 ? 0.22 : base.opacity;
    base.opacity = op;
    ap.opacidade = op;
    ap.ior = ap.ior ?? 1.52;
    ap.rugosidade = Math.min(roughCur, 0.08);
    ap.metal = 0;
    ap.espessuraMm = ap.espessuraMm ?? 8;
    // units-ok: arredondamento interno de gloss adimensional 0..1
    base.gloss = Number((1 - ap.rugosidade).toFixed(4));
  } else if (tipo === 'agua') {
    const op = base.opacity > 0.85 ? 0.35 : base.opacity;
    base.opacity = op;
    ap.opacidade = op;
    ap.ior = 1.333;
    ap.rugosidade = Math.min(roughCur, 0.05);
    ap.metal = 0;
    ap.espessuraMm = ap.espessuraMm ?? 50;
    // units-ok: arredondamento interno de gloss adimensional 0..1
    base.gloss = Number((1 - ap.rugosidade).toFixed(4));
  } else if (tipo === 'metal') {
    ap.metal = Math.max(0.85, ap.metal ?? 0.92);
    ap.rugosidade = Math.min(0.45, roughCur);
    base.opacity = 1;
    ap.opacidade = 1;
    // units-ok: arredondamento interno de gloss adimensional 0..1
    base.gloss = Number((1 - ap.rugosidade).toFixed(4));
  } else if (tipo === 'emissivo') {
    ap.emissivo = {
      cor: ap.emissivo?.cor ?? base.color,
      forca: Math.max(6, ap.emissivo?.forca ?? 12),
    };
  } else if (tipo === 'tecido') {
    ap.metal = 0;
    ap.rugosidade = Math.max(0.7, roughCur);
    ap.sheen = {
      cor: ap.sheen?.cor ?? base.color,
      rugosidade: ap.sheen?.rugosidade ?? 0.65,
      intensidade: ap.sheen?.intensidade ?? 0.6,
    };
    // units-ok: arredondamento interno de gloss adimensional 0..1
    base.gloss = Number((1 - ap.rugosidade).toFixed(4));
  } else if (tipo === 'vegetacao') {
    ap.metal = 0;
    ap.rugosidade = clamp(roughCur, 0.55, 0.8);
    // units-ok: arredondamento interno de gloss adimensional 0..1
    base.gloss = Number((1 - ap.rugosidade).toFixed(4));
  }

  base.aparencia = ap;
  return normalizarMaterial(base);
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = HEX_RE.test(hex) ? hex : '#cccccc';
  return [
    parseInt(clean.slice(1, 3), 16) / 255,
    parseInt(clean.slice(3, 5), 16) / 255,
    parseInt(clean.slice(5, 7), 16) / 255,
  ];
}

function toHexRgb(r: number, g: number, b: number): string {
  const ch = (v: number): string => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

/** Aplica tonalidade (tint), brilho e contraste a uma cor sRGB `#rrggbb`. */
export function aplicarAjusteCorHex(hex: string, ajuste?: MaterialAjusteCor): string {
  const baseRgb = parseHexRgb(hex);
  if (!ajuste) return toHexRgb(baseRgb[0], baseRgb[1], baseRgb[2]);

  const tintRgb = ajuste.tonalidade && HEX_RE.test(ajuste.tonalidade) ? parseHexRgb(ajuste.tonalidade) : [1, 1, 1];
  const brightness = clamp(ajuste.brilho ?? 0, -1, 1) * 0.5;
  const contrastFactor = 1 + clamp(ajuste.contraste ?? 0, -1, 1);

  const transform = (c: number, t: number): number => {
    const tinted = c * t;
    const contrasted = (tinted - 0.5) * contrastFactor + 0.5;
    return clamp(contrasted + brightness, 0, 1);
  };
  return toHexRgb(
    transform(baseRgb[0], tintRgb[0]!),
    transform(baseRgb[1], tintRgb[1]!),
    transform(baseRgb[2], tintRgb[2]!),
  );
}

/** Calcula a rugosidade efetiva respeitando o checkbox de inversão (gloss <-> roughness). */
export function rugosidadeEfetiva(m: Material): number {
  const raw = clamp(m.aparencia?.rugosidade ?? 1 - m.gloss * 0.75, 0.02, 1);
  if (m.aparencia?.rugosidadeInverter === true) return clamp(1 - raw, 0.02, 1);
  return raw;
}

/** Converte mapeamento do modelo (metros/graus) para controles do editor (mm/graus). */
export function transformacaoMapaEmMm(tex?: MaterialTextura): TransformacaoMapaMm {
  const escalaXMm = Math.round((tex?.escalaMetros ?? 1) * 1000);
  const escalaYMm = Math.round((tex?.escalaMetrosY ?? tex?.escalaMetros ?? 1) * 1000);
  const travarEscala = tex?.travarEscala !== false;
  const deslocXMm = Math.round((tex?.deslocamento?.[0] ?? 0) * 1000);
  const deslocYMm = Math.round((tex?.deslocamento?.[1] ?? 0) * 1000);
  const rotacaoGraus = tex?.rotacao ?? 0;
  return { escalaXMm, escalaYMm, travarEscala, deslocXMm, deslocYMm, rotacaoGraus };
}

/** Atualiza `MaterialTextura` a partir de alterações em mm/graus preservando trava proporcional quando ligada. */
export function atualizarTransformacaoMapaMm(
  tex: MaterialTextura,
  patch: Partial<TransformacaoMapaMm>,
): MaterialTextura {
  const atual = transformacaoMapaEmMm(tex);
  const travar = patch.travarEscala ?? atual.travarEscala;
  let escalaXMm = patch.escalaXMm !== undefined ? clamp(patch.escalaXMm, 10, 50_000) : atual.escalaXMm;
  let escalaYMm = patch.escalaYMm !== undefined ? clamp(patch.escalaYMm, 10, 50_000) : atual.escalaYMm;

  if (travar) {
    if (patch.escalaXMm !== undefined && patch.escalaYMm === undefined) {
      const ratio = atual.escalaXMm > 0 ? atual.escalaYMm / atual.escalaXMm : 1;
      escalaYMm = clamp(Math.round(escalaXMm * ratio), 10, 50_000);
    } else if (patch.escalaYMm !== undefined && patch.escalaXMm === undefined) {
      const ratio = atual.escalaYMm > 0 ? atual.escalaXMm / atual.escalaYMm : 1;
      escalaXMm = clamp(Math.round(escalaYMm * ratio), 10, 50_000);
    } else if (patch.travarEscala === true) {
      escalaYMm = escalaXMm;
    }
  }

  const deslocXMm = patch.deslocXMm !== undefined ? clamp(patch.deslocXMm, -50_000, 50_000) : atual.deslocXMm;
  const deslocYMm = patch.deslocYMm !== undefined ? clamp(patch.deslocYMm, -50_000, 50_000) : atual.deslocYMm;
  const rotacao = patch.rotacaoGraus !== undefined ? clamp(patch.rotacaoGraus, -360, 360) : atual.rotacaoGraus;

  const out: MaterialTextura = {
    ...tex,
    // units-ok: arredondamento interno de escala de textura em metros
    escalaMetros: Number((escalaXMm / 1000).toFixed(4)),
    // units-ok: arredondamento interno de rotacao em graus no modelo
    rotacao: Number(rotacao.toFixed(1)),
    // units-ok: arredondamento interno de deslocamento de textura em metros
    deslocamento: [Number((deslocXMm / 1000).toFixed(4)), Number((deslocYMm / 1000).toFixed(4))],
  };
  if (travar) {
    delete out.travarEscala;
    if (Math.abs(escalaYMm - escalaXMm) < 1) delete out.escalaMetrosY;
    // units-ok: arredondamento interno de escala secundaria em metros
    else out.escalaMetrosY = Number((escalaYMm / 1000).toFixed(4));
  } else {
    out.travarEscala = false;
    // units-ok: arredondamento interno de escala secundaria em metros
    out.escalaMetrosY = Number((escalaYMm / 1000).toFixed(4));
  }
  return out;
}

/** Restaura um material editado para sua referência original (ou padrão limpo) mantendo `id` e `name`. */
export function restaurarMaterialPadrao(atual: Material, referencia?: Material): Material {
  if (referencia) {
    const copia = structuredClone(referencia);
    return normalizarMaterial({
      ...copia,
      id: atual.id,
      name: atual.name,
    });
  }
  return {
    ...atual,
    gloss: 0.3,
    opacity: 1,
    aparencia: undefined,
  };
}
