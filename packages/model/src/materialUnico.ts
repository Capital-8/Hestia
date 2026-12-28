import type { SceneMaterial, SceneOptics } from '@hestia/plugin-api';
import { blake3OfText } from './blake3.ts';
import { categoriaDeMaterial, ehMaterialMetal, ehMetalEscovado, type FonteCategoria } from './categoriaMaterial.ts';
import type { FurnitureAsset, FurnitureMaterial } from './furniture/types.ts';
import type { MaterialAparencia } from './materialBlocks.ts';
import type { Material } from './types.ts';

/**
 * Modelo ÚNICO de material do render (`docs/render/MATERIAL-UNICO.md §1`): tipo derivado em tempo de execução, nunca
 * persistido. Os três formatos salvos (`Material`, `FurnitureMaterial` + `FurnitureTexture`, `MATERIAIS_DE_COMPONENTE`)
 * entram pelos adaptadores puros abaixo; a chave de conteúdo (`chaveDeConteudo`) é a identidade só da deduplicação e
 * dos ids de sobreposição (`~<hash12>`), nunca renomeia ids existentes.
 */

export type SlotTextura = 'cor' | 'normal' | 'rugosidade' | 'metal' | 'ao' | 'emissivo' | 'alfa';

/** De onde vêm os bytes de uma textura. O espaço de cor vem do slot: cor = srgb, o resto = linear. */
export type FonteTextura =
  | { tipo: 'catalogo'; imagemId: string }
  | { tipo: 'embutida'; sha256: string }
  | { tipo: 'procedural'; receita: string }
  | { tipo: 'usuario'; sha256: string };

export interface TexturaRef {
  fonte: FonteTextura;
}

export interface Mapeamento {
  /** `uv-da-malha` usa os UVs da geometria (textura embutida); `planar-mundo` projeta em metros. */
  modo: 'uv-da-malha' | 'planar-mundo';
  /** Metros por repetição (planar) ou informativo (uv-da-malha). */
  sizeM: number;
  rotacaoGraus: number;
  deslocamentoM: [number, number];
  repetir: boolean;
  /** Anti-repetição estocástica por bloco/célula no render; ausente/false = tiling regular. */
  variacao?: boolean;
}

/** Óptica de meio translúcido no vocabulário do modelo único (vira `SceneMaterial.optics`). */
export interface OpticaUnica {
  /** 0..1; 0/ausente = sem transmissão difusa. */
  transmissao?: number;
  absorcao?: { cor: string; distanciaM: number };
  ondas?: { amplitudeM: number; comprimentoM: number; fase: number };
}

export type Proveniencia = 'catalogo' | 'embutida' | 'procedural' | 'usuario' | 'cor-simples';

export interface MaterialUnico {
  nome: string;
  /** `#rrggbb`, multiplica a textura de cor (`CONTRATO-CENA §3.4`). */
  cor: string;
  /** 0..1; vira `gloss` do contrato. */
  gloss: number;
  /** Explicita (`aparencia.rugosidade`); se existe, o `gloss` do contrato é `1 - rugosidade`. */
  rugosidade?: number;
  /** 0..1. */
  metal: number;
  /** 0..1. */
  opacidade: number;
  /** Índice de refração (vidro padrão = 1,5); omitido quando padrão. */
  ior?: number;
  /** Só dado; nada o consome (v2). */
  emissivo?: { cor: string; forca: number };
  duplaFace: boolean;
  /** 1 = padrão. */
  normalEscala: number;
  /** W55: sheen de tecido (cor sRGB, rugosidade e peso); ausente = sem sheen. */
  sheen?: { cor: string; rugosidade: number; intensidade: number };
  /** W55: anisotropia de metal escovado; ausente = GGX isotrópico. */
  anisotropia?: { forca: number; rotacaoGraus: number };
  /** 0.2.9: óptica de meio translúcido (voil, água); ausente = vidro/película de antes. */
  optica?: OpticaUnica;
  /** W55: altura do POM em metros; ausente = sem POM (o slot de textura de altura ainda não existe no app). */
  alturaEscala?: number;
  texturas: Partial<Record<SlotTextura, TexturaRef>>;
  /** Só vale com textura. */
  mapeamento: Mapeamento;
  proveniencia: Proveniencia;
}

/** Sobreposição de instância do tipo `ajuste` (§4); `ref` é resolvida pelo `resolverMaterial`, não aqui. */
export interface SobreposicaoAjuste {
  tipo: 'ajuste';
  cor?: string;
  gloss?: number;
  metal?: number;
  opacidade?: number;
  mapeamento?: Partial<Mapeamento>;
  /** `null` remove o slot. */
  texturas?: Partial<Record<'cor' | 'normal' | 'rugosidade', FonteTextura | null>>;
}

/** Mapeamento neutro: planar em metros, uma repetição por metro. Não entra na forma canônica sem textura. */
export const MAPEAMENTO_PADRAO: Mapeamento = { modo: 'planar-mundo', sizeM: 1, rotacaoGraus: 0, deslocamentoM: [0, 0], repetir: true };

const HEX = /^#[0-9a-fA-F]{6}$/;
const SHA = /^[0-9a-f]{32,64}$/i;
const SLOTS: readonly SlotTextura[] = ['cor', 'normal', 'rugosidade', 'metal', 'ao', 'emissivo', 'alfa'];

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const arredondar4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * Regra canônica única do `gloss` no contrato (`render-scene/1.3`):
 * - se `rugosidade` explícita for finita: `clamp01(1 - rugosidade)`;
 * - caso contrário: `round4(clamp01(brilho * 0.75))` (igualando a rugosidade do 3D e do motor).
 */
export function glossDoContratoCanonico(brilho: number, rugosidade?: number): number {
  if (finito(rugosidade)) return clamp01(1 - rugosidade);
  const b = finito(brilho) ? brilho : 0;
  return arredondar4(clamp01(b * 0.75));
}

/** Rugosidade efetiva canônica correspondente a `glossDoContratoCanonico` (`1 - gloss`). */
export function rugosidadeDoContratoCanonica(brilho: number, rugosidade?: number): number {
  if (finito(rugosidade)) return clamp01(rugosidade);
  return clamp01(1 - glossDoContratoCanonico(brilho));
}

/** Emissivo canônico (força limitada em `[0, 1000]`). */
export function emissivoCanonico(
  emissivo?: { cor: string; forca: number },
): { cor: string; forca: number } | undefined {
  if (!emissivo || !HEX.test(emissivo.cor) || !finito(emissivo.forca) || emissivo.forca < 0) return undefined;
  return { cor: emissivo.cor, forca: Math.min(1000, emissivo.forca) };
}

/** JSON canônico de um valor: chaves em ordem alfabética em todos os níveis e números com 4 casas. */
function jsonCanonico(v: unknown): string {
  if (typeof v === 'number') return JSON.stringify(arredondar4(v));
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${jsonCanonico(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/**
 * Forma canônica (§1): sem `nome` nem `proveniencia`, valores padrão omitidos (`duplaFace:false`, `normalEscala:1`,
 * `emissivo`/`rugosidade` ausentes, `texturas` vazio e — então — também `mapeamento`). `cor`/`gloss`/`metal`/`opacidade`
 * são sempre emitidos.
 */
export function canonico(m: MaterialUnico): string {
  const o: Record<string, unknown> = { cor: m.cor, gloss: m.gloss, metal: m.metal, opacidade: m.opacidade };
  if (m.duplaFace) o.duplaFace = true;
  if (m.normalEscala !== 1) o.normalEscala = m.normalEscala;
  if (m.sheen) o.sheen = { ...m.sheen };
  if (m.anisotropia) o.anisotropia = { ...m.anisotropia };
  if (m.alturaEscala !== undefined) o.alturaEscala = m.alturaEscala;
  if (m.optica) o.optica = { ...m.optica };
  if (m.ior !== undefined && Math.abs(m.ior - 1.5) > 1e-4) o.ior = m.ior;
  if (m.emissivo) o.emissivo = { cor: m.emissivo.cor, forca: m.emissivo.forca };
  if (m.rugosidade !== undefined) o.rugosidade = m.rugosidade;
  const slots = SLOTS.filter((s) => m.texturas[s] !== undefined);
  if (slots.length > 0) {
    o.texturas = Object.fromEntries(slots.map((s) => [s, { fonte: { ...m.texturas[s]!.fonte } }]));
    o.mapeamento = { ...m.mapeamento, deslocamentoM: [...m.mapeamento.deslocamentoM] };
  }
  return jsonCanonico(o);
}

/** Identidade de deduplicação: 12 hex de BLAKE3 da forma canônica. */
export function chaveDeConteudo(m: MaterialUnico): string {
  return blake3OfText(canonico(m)).slice(0, 12);
}

/**
 * `SceneMaterial` do contrato a partir do modelo único: `cor→color`, `metal→metalness` (omitido quando 0, como antes),
 * `opacidade→opacity`, `duplaFace→doubleSided`, `normalEscala→normalScale` e `mapeamento.modo→uvSource`
 * (`uv-da-malha` = `'mesh'`; planar é omitido). Os slots `metal|ao|emissivo|alfa` ficam no `MaterialUnico` (§5.2).
 * Textura embutida leva a cor do fator para branco (os bytes já trazem a cor), como `sceneBlocos.ts` fazia.
 */
export function paraSceneMaterial(id: string, m: MaterialUnico): SceneMaterial {
  const temTexturas = SLOTS.some((s) => m.texturas[s] !== undefined);
  const embutida = m.texturas.cor?.fonte.tipo === 'embutida';
  const s: SceneMaterial = {
    id,
    name: m.nome,
    color: embutida ? '#ffffff' : m.cor,
    gloss: m.rugosidade !== undefined ? clamp01(1 - m.rugosidade) : m.gloss,
    opacity: m.opacidade,
  };
  // W48: opacidade < 1 é transparência no glTF; sem `blend` o padrão do contrato (`opaque`) desenha o vidro opaco.
  if (m.opacidade < 1) s.alphaMode = 'blend';
  if (m.ior !== undefined && finito(m.ior) && Math.abs(m.ior - 1.5) > 1e-4) {
    s.ior = Math.min(3, Math.max(1, m.ior));
  }
  if (m.metal !== 0) s.metalness = clamp01(m.metal);
  if (m.duplaFace) s.doubleSided = true;
  if (m.normalEscala !== 1) s.normalScale = m.normalEscala;
  // W55: campos aditivos; ausentes não entram no fio (imagem e hash de antes).
  if (m.sheen) s.sheen = { color: m.sheen.cor, roughness: clamp01(m.sheen.rugosidade), intensity: clamp01(m.sheen.intensidade) };
  if (m.anisotropia) s.anisotropy = { strength: clamp01(m.anisotropia.forca), rotationDeg: m.anisotropia.rotacaoGraus };
  if (m.alturaEscala !== undefined) s.heightScale = Math.min(0.2, m.alturaEscala);
  if (m.optica) {
    const optics = opticaParaContrato(m.optica);
    if (optics) s.optics = optics;
  }
  if (m.emissivo && HEX.test(m.emissivo.cor) && finito(m.emissivo.forca) && m.emissivo.forca >= 0) {
    s.emissive = { color: m.emissivo.cor, intensity: Math.min(1000, m.emissivo.forca) };
  }
  if (temTexturas && m.mapeamento.modo === 'uv-da-malha') s.uvSource = 'mesh';
  return s;
}

/** `FonteTextura` de uma textura de material do projeto (`aparencia.textura.imagemId`). */
function fonteDaImagem(imagemId: string): FonteTextura {
  // 0.2.9: `comp_*` é a receita do gerador procedural do 3D (`texturasMobiliario.ts`), a mesma que o render
  // materializa em PNG. Antes só `proc:`/`basica:` eram tratados como procedurais.
  return imagemId.startsWith('proc:') || imagemId.startsWith('basica:') || imagemId.startsWith('comp_')
    ? { tipo: 'procedural', receita: imagemId }
    : { tipo: 'catalogo', imagemId };
}

/**
 * Metal do contrato: `aparencia.metal` explícito manda (mesmo 0); sem ele, material da categoria metal chega ao 3D
 * como metal e no contrato recebe `metalness` 1 (W50: aço, alumínio, perfil, telha metálica e acabamentos de metal).
 */
export function metalDoMaterial(m: Material): number {
  if (finito(m.aparencia?.metal)) return clamp01(m.aparencia!.metal!);
  return ehMaterialMetal(m) ? 1 : 0;
}

/** `SceneOptics` do contrato a partir da óptica do modelo (faixas do contrato; sem nada útil, `undefined`). */
export function opticaParaContrato(o: OpticaUnica): SceneOptics | undefined {
  const out: SceneOptics = {};
  if (o.transmissao !== undefined && finito(o.transmissao) && o.transmissao > 0) out.diffuseTransmission = clamp01(o.transmissao);
  if (o.absorcao && HEX.test(o.absorcao.cor) && finito(o.absorcao.distanciaM) && o.absorcao.distanciaM > 0) {
    out.absorption = { color: o.absorcao.cor, distance: Math.min(100, o.absorcao.distanciaM) };
  }
  if (o.ondas && finito(o.ondas.amplitudeM)) {
    out.ripple = {
      amplitude: Math.min(0.05, Math.max(0, o.ondas.amplitudeM)),
      wavelength: Math.min(5, Math.max(0.05, finito(o.ondas.comprimentoM) ? o.ondas.comprimentoM : 0.35)),
      phase: finito(o.ondas.fase) ? o.ondas.fase : 0,
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Óptica da aparência (`transmissao`/`absorcao`/`ondas`), com os padrões do contrato; `undefined` quando não há. */
export function opticaDaAparencia(aparencia?: MaterialAparencia): OpticaUnica | undefined {
  if (!aparencia) return undefined;
  const out: OpticaUnica = {};
  if (finito(aparencia.transmissao) && aparencia.transmissao > 0) out.transmissao = clamp01(aparencia.transmissao);
  if (aparencia.absorcao && HEX.test(aparencia.absorcao.cor) && finito(aparencia.absorcao.distanciaM) && aparencia.absorcao.distanciaM > 0) {
    out.absorcao = { cor: aparencia.absorcao.cor, distanciaM: Math.min(100, aparencia.absorcao.distanciaM) };
  }
  if (aparencia.ondas && finito(aparencia.ondas.amplitudeM)) {
    out.ondas = {
      amplitudeM: Math.min(0.05, Math.max(0, aparencia.ondas.amplitudeM)),
      comprimentoM: Math.min(5, Math.max(0.05, finito(aparencia.ondas.comprimentoM) ? aparencia.ondas.comprimentoM : 0.35)),
      fase: finito(aparencia.ondas.fase) ? aparencia.ondas.fase : 0,
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * W55: campos do PBR estendido a partir da categoria (`id`/`name`/`category`: projeto, componente e bloco)
 * e da aparência. Dado explícito vence; tecido/veludo ganha sheen e metal escovado ganha anisotropia;
 * pedra só ganha relevo quando o material traz `aparencia.altura.escalaMetros` (a biblioteca ainda não
 * tem mapa de altura).
 */
function pbrEstendido(fonte: FonteCategoria, cor: string, aparencia?: MaterialAparencia): Pick<MaterialUnico, 'sheen' | 'anisotropia' | 'alturaEscala'> {
  const out: Pick<MaterialUnico, 'sheen' | 'anisotropia' | 'alturaEscala'> = {};
  const sheen = aparencia?.semSheen === true ? undefined : aparencia?.sheen;
  if (sheen) {
    out.sheen = {
      cor: sheen.cor !== undefined && HEX.test(sheen.cor) ? sheen.cor : cor,
      rugosidade: clamp01(finito(sheen.rugosidade) ? sheen.rugosidade : 0.5),
      intensidade: clamp01(finito(sheen.intensidade) ? sheen.intensidade : 1),
    };
  } else if (aparencia?.semSheen !== true && categoriaDeMaterial(fonte) === 'tecido') {
    out.sheen = { cor, rugosidade: 0.5, intensidade: 0.7 };
  }
  const anisotropia = aparencia?.anisotropia;
  if (anisotropia) {
    out.anisotropia = {
      forca: clamp01(finito(anisotropia.forca) ? anisotropia.forca : 0.7),
      rotacaoGraus: finito(anisotropia.rotacaoGraus) ? anisotropia.rotacaoGraus : 0,
    };
  } else if (ehMetalEscovado(fonte)) {
    out.anisotropia = { forca: 0.7, rotacaoGraus: 0 };
  }
  const altura = aparencia?.altura?.escalaMetros;
  if (finito(altura) && altura > 0) out.alturaEscala = Math.min(0.2, altura);
  return out;
}

/**
 * Os mesmos campos no vocabulário do contrato (`SceneMaterial`), para os caminhos do app que montam o
 * material sem passar por `MaterialUnico` (ex.: `sceneExport.materialDaCena`). Fonte única: `pbrEstendido`.
 */
export function pbrEstendidoDoContrato(m: Material): Pick<SceneMaterial, 'sheen' | 'anisotropy' | 'heightScale' | 'optics' | 'ior' | 'doubleSided'> {
  const p = pbrEstendido(m, m.color, m.aparencia);
  const out: Pick<SceneMaterial, 'sheen' | 'anisotropy' | 'heightScale' | 'optics' | 'ior' | 'doubleSided'> = {};
  // 0.2.9: o caminho legado leva o IOR declarado e a óptica de meio (mesma fonte do `deMaterialDoProjeto`).
  const ior = m.aparencia?.ior;
  if (finito(ior) && Math.abs(ior - 1.5) > 1e-4) out.ior = Math.min(3, Math.max(1, ior));
  const optica = opticaDaAparencia(m.aparencia);
  const optics = optica ? opticaParaContrato(optica) : undefined;
  if (optics) out.optics = optics;
  if (m.aparencia?.duplaFace === true) out.doubleSided = true;
  if (p.sheen) out.sheen = { color: p.sheen.cor, roughness: clamp01(p.sheen.rugosidade), intensity: clamp01(p.sheen.intensidade) };
  if (p.anisotropia) out.anisotropy = { strength: clamp01(p.anisotropia.forca), rotationDeg: p.anisotropia.rotacaoGraus };
  if (p.alturaEscala !== undefined) out.heightScale = Math.min(0.2, p.alturaEscala);
  return out;
}

/** Texturas e mapeamento de um `Material` do modelo (catálogo/procedural), se ele pede textura. */
function texturaDoMaterial(m: Material): Pick<MaterialUnico, 'texturas' | 'mapeamento' | 'proveniencia'> {
  const t = m.aparencia?.textura;
  if (!t) return { texturas: {}, mapeamento: { ...MAPEAMENTO_PADRAO }, proveniencia: 'cor-simples' };
  const fonte = fonteDaImagem(t.imagemId);
  return {
    texturas: { cor: { fonte } },
    mapeamento: {
      modo: 'planar-mundo',
      sizeM: t.escalaMetros,
      rotacaoGraus: t.rotacao,
      deslocamentoM: [t.deslocamento[0], t.deslocamento[1]],
      repetir: t.repetir,
      ...(t.variacao === true ? { variacao: true } : {}),
    },
    proveniencia: fonte.tipo === 'procedural' ? 'procedural' : 'catalogo',
  };
}

/**
 * Adaptador (1): `Material` do projeto. `aparencia.rugosidade` e `aparencia.metal` entram como no 3D/W9j
 * (`roughness` → `rugosidade`; `metalness` → `metal`); sem elas, a categoria metal define `metal` 1 (W50). A cor
 * continua sendo `m.color` (a cor da aparência é outra ficha).
 */
export function deMaterialDoProjeto(m: Material): MaterialUnico {
  const t = texturaDoMaterial(m);
  const ap = m.aparencia;
  const normalEscala = finito(ap?.normalEscala) ? Math.min(4, Math.max(0, ap!.normalEscala!)) : 1;
  const ior = finito(ap?.ior) ? Math.min(3, Math.max(1, ap!.ior!)) : undefined;
  const emissivo =
    ap?.emissivo && HEX.test(ap.emissivo.cor) && finito(ap.emissivo.forca) && ap.emissivo.forca >= 0
      ? { cor: ap.emissivo.cor, forca: Math.min(1000, ap.emissivo.forca) }
      : undefined;
  return {
    nome: m.name,
    cor: m.color,
    gloss: m.gloss,
    ...(finito(ap?.rugosidade) ? { rugosidade: ap!.rugosidade! } : {}),
    metal: metalDoMaterial(m),
    opacidade: m.opacity,
    ...(ior !== undefined ? { ior } : {}),
    duplaFace: ap?.duplaFace === true,
    normalEscala,
    ...(emissivo ? { emissivo } : {}),
    ...pbrEstendido(m, m.color, ap),
    ...(opticaDaAparencia(ap) ? { optica: opticaDaAparencia(ap) } : {}),
    ...t,
  };
}

/** Adaptador (3): material da biblioteca de componentes (`MATERIAIS_DE_COMPONENTE`), mesma leitura de um `Material`. */
export function deMaterialDeComponente(m: Material): MaterialUnico {
  const t = texturaDoMaterial(m);
  const em = m.aparencia?.emissivo;
  const emissivo = em && HEX.test(em.cor) && finito(em.forca) && em.forca >= 0 ? { cor: em.cor, forca: Math.min(1000, em.forca) } : undefined;
  return {
    nome: m.name,
    cor: m.color,
    gloss: m.gloss,
    ...(finito(m.aparencia?.rugosidade) ? { rugosidade: m.aparencia!.rugosidade! } : {}),
    metal: metalDoMaterial(m),
    opacidade: m.opacity,
    ...(emissivo ? { emissivo } : {}),
    duplaFace: m.aparencia?.duplaFace === true,
    normalEscala: 1,
    ...pbrEstendido(m, m.color, m.aparencia),
    ...(opticaDaAparencia(m.aparencia) ? { optica: opticaDaAparencia(m.aparencia) } : {}),
    ...t,
    proveniencia: t.proveniencia === 'cor-simples' ? 'procedural' : t.proveniencia,
  };
}

/**
 * Adaptador (2): material de um bloco (`FurnitureMaterial` + a textura embutida do asset). `roughness` vira
 * `gloss = 1 - roughness` (padrão 0,1 do `materialDoAsset`); `metallic > 0` vira `metal`; a textura embutida é sempre
 * `uv-da-malha` e o segundo valor de `sizeM` já se perde hoje.
 */
export function deMaterialDeBloco(asset: FurnitureAsset, fm: FurnitureMaterial): MaterialUnico {
  const usarMapas = fm.useEmbeddedTexture !== false;
  const embutida = (i: number | undefined): TexturaRef | undefined => {
    const t = usarMapas && i !== undefined ? asset.textures[i] : undefined;
    return t && SHA.test(t.sha256) ? { fonte: { tipo: 'embutida', sha256: t.sha256.toLowerCase() } } : undefined;
  };
  const t = usarMapas && fm.textureIndex !== undefined ? asset.textures[fm.textureIndex] : undefined;
  const texturas: Partial<Record<SlotTextura, TexturaRef>> = t && SHA.test(t.sha256) ? { cor: { fonte: { tipo: 'embutida', sha256: t.sha256.toLowerCase() } } } : {};
  // ORM do glTF: o mesmo arquivo serve rugosidade (G), metal (B) e oclusão (R); a ponte grava uma textura por SHA.
  const rugosidade = embutida(fm.maps?.roughness);
  const metal = embutida(fm.maps?.metal);
  const ao = embutida(fm.maps?.ao);
  if (rugosidade) texturas.rugosidade = rugosidade;
  if (metal) texturas.metal = metal;
  if (ao) texturas.ao = ao;
  return {
    nome: fm.name,
    cor: fm.color,
    gloss: finito(fm.roughness) ? clamp01(1 - fm.roughness!) : 0.1,
    metal: finito(fm.metallic) && fm.metallic! > 0 ? Math.min(1, fm.metallic!) : 0,
    opacidade: fm.opacity,
    ...(fm.emissive ? { emissivo: { cor: fm.emissive.color, forca: fm.emissive.intensity } } : {}),
    duplaFace: false,
    normalEscala: 1,
    ...pbrEstendido({ id: fm.id, name: fm.name, category: fm.category }, fm.color),
    texturas,
    mapeamento: { modo: 'uv-da-malha', sizeM: finito(fm.sizeM?.[0]) && fm.sizeM![0] > 0 ? fm.sizeM![0] : 1, rotacaoGraus: 0, deslocamentoM: [0, 0], repetir: true },
    proveniencia: 'embutida',
  };
}

/** Mescla validada de um mapeamento parcial (§4): só os campos conhecidos e finitos entram. */
function sobreMapeamento(base: Mapeamento, parcial: Partial<Mapeamento>): Mapeamento {
  const out: Mapeamento = { ...base, deslocamentoM: [base.deslocamentoM[0], base.deslocamentoM[1]] };
  if (parcial.modo === 'uv-da-malha' || parcial.modo === 'planar-mundo') out.modo = parcial.modo;
  if (finito(parcial.sizeM) && parcial.sizeM > 0) out.sizeM = parcial.sizeM;
  if (finito(parcial.rotacaoGraus)) out.rotacaoGraus = parcial.rotacaoGraus;
  if (Array.isArray(parcial.deslocamentoM) && parcial.deslocamentoM.length === 2 && parcial.deslocamentoM.every(finito)) out.deslocamentoM = [parcial.deslocamentoM[0]!, parcial.deslocamentoM[1]!];
  if (typeof parcial.repetir === 'boolean') out.repetir = parcial.repetir;
  if (typeof parcial.variacao === 'boolean') {
    if (parcial.variacao) out.variacao = true;
    else delete out.variacao;
  }
  return out;
}

/** `FonteTextura` válida vinda de fora (comando/arquivo); devolve cópia ou `undefined`. */
function fonteValida(f: FonteTextura): FonteTextura | undefined {
  switch (f.tipo) {
    case 'catalogo':
      return typeof f.imagemId === 'string' && f.imagemId.length > 0 ? { tipo: 'catalogo', imagemId: f.imagemId } : undefined;
    case 'embutida':
    case 'usuario':
      return typeof f.sha256 === 'string' && SHA.test(f.sha256) ? { tipo: f.tipo, sha256: f.sha256.toLowerCase() } : undefined;
    case 'procedural':
      return typeof f.receita === 'string' && f.receita.length > 0 ? { tipo: 'procedural', receita: f.receita } : undefined;
  }
  return undefined;
}

/**
 * Sobreposição `ajuste` sobre o modelo único (§4): `cor` só `#rrggbb`; `gloss`/`metal`/`opacidade` grampeados em 0..1;
 * `mapeamento` parcial; `texturas.<slot>` põe e `null` remove (cor, normal e rugosidade). Não muta a entrada. `ref` não é
 * tratada aqui (o resolvedor troca o material inteiro). `proveniencia` vira `usuario` quando entra textura do usuário.
 */
export function aplicarSobreposicao(m: MaterialUnico, o: SobreposicaoAjuste): MaterialUnico {
  if (o.tipo !== 'ajuste') return m;
  const texturas: Partial<Record<SlotTextura, TexturaRef>> = { ...m.texturas };
  if (HEX.test(o.cor ?? '')) m = { ...m, cor: o.cor! };
  if (finito(o.gloss)) m = { ...m, gloss: clamp01(o.gloss) };
  if (finito(o.metal)) m = { ...m, metal: clamp01(o.metal) };
  if (finito(o.opacidade)) m = { ...m, opacidade: clamp01(o.opacidade) };
  if (o.mapeamento) m = { ...m, mapeamento: sobreMapeamento(m.mapeamento, o.mapeamento) };
  for (const slot of ['cor', 'normal', 'rugosidade'] as const) {
    const fonte = o.texturas?.[slot];
    if (fonte === undefined) continue;
    if (fonte === null) delete texturas[slot];
    else {
      const f = fonteValida(fonte);
      if (f) texturas[slot] = { fonte: f };
    }
  }
  const usuario = SLOTS.some((s) => texturas[s]?.fonte.tipo === 'usuario');
  return { ...m, texturas, proveniencia: usuario ? 'usuario' : m.proveniencia };
}
