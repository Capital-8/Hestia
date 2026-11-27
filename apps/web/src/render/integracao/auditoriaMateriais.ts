/**
 * W48 — auditoria dos materiais no que chega ao render (`SceneMaterial` do fio, `render-scene/1.3`).
 *
 * A cena do app não carrega a classe do material (`identidade.classe`) nem o papel de componente: o contrato só tem
 * `id`, `name`, `color`, `gloss`, `opacity`, `metalness?`, `alphaMode?`, `textures` e `textureMapping`. A categoria é
 * inferida do id/nome com a mesma lista usada no relatório `docs/render/W48-auditoria-materiais.md`; as regras olham
 * só valores físicos do contrato, então rodam em Node sem GPU e sem o projeto aberto.
 *
 * Convenções do render: `roughness = 1 − gloss` com piso `2e-4` (`render-raster material.rs`), cor `#rrggbb` sRGB
 * decodificada pela EOTF exata, metal é `metalness` glTF e a transparência de um vidro é `opacity < 1` **com**
 * `alphaMode: blend` (sem o modo, o padrão do contrato é `opaque`).
 */
import type { SceneMaterial } from '@hestia/plugin-api';

/** Categoria inferida do material (não é persistida: o fio perde a classe da biblioteca). */
export type CategoriaMaterial =
  | 'vidro'
  | 'metal'
  | 'madeira'
  | 'pedra'
  | 'concreto'
  | 'ceramicaPolida'
  | 'ceramica'
  | 'tinta'
  | 'outro';

/** Código estável de cada regra (ordem fixa na saída e no resumo). */
export type CodigoAchado =
  | 'albedo_acima'
  | 'albedo_abaixo'
  | 'cor_invalida'
  | 'vidro_opaco'
  | 'vidro_sem_blend'
  | 'metal_sem_metalness'
  | 'rugosidade_estrutural'
  | 'ceramica_polida_rugosa'
  | 'textura_sem_mapeamento'
  | 'escala_textura_fora';

export interface AchadoMaterial {
  materialId: string;
  nome: string;
  categoria: CategoriaMaterial;
  codigo: CodigoAchado;
  /** Texto em pt com os valores medidos (sem depender de locale). */
  detalhe: string;
}

export interface ResumoAuditoriaMateriais {
  total: number;
  /** Materiais com pelo menos um achado. */
  comAchado: number;
  porCodigo: Record<CodigoAchado, number>;
}

export interface ResultadoAuditoriaMateriais {
  achados: AchadoMaterial[];
  resumo: ResumoAuditoriaMateriais;
}

/**
 * Limites físicos da auditoria (ficha W48). São valores de referência do relatório, não do contrato: o contrato aceita
 * qualquer `gloss`/`metalness` em 0..1.
 */
export const LIMITES_MATERIAIS = {
  /** Metal de verdade chega com `metalness` próximo de 1 (espelho 0,95 passa). */
  metalnessMetal: 0.9,
  /** Madeira, pedra e concreto ficam na faixa difusa plausível. */
  rugosidadeEstruturalMin: 0.4,
  rugosidadeEstruturalMax: 0.95,
  /** Cerâmica/porcelanato/quartzo polido fica abaixo deste valor (exclusivo). */
  rugosidadeCeramicaPolidaMax: 0.3,
  /** Lado de um ladrilho de textura, em metros: nem centímetros de detalhe nem metros demais. */
  escalaTexturaMinM: 0.05,
  escalaTexturaMaxM: 5,
  /** Albedo (luminância linear Rec.709) de um dielétrico: acima de 0,9 queima, abaixo de 0,02 é preto absoluto. */
  albedoMax: 0.9,
  albedoMin: 0.02,
} as const;

/** Piso de rugosidade do raster (`crates/render/render-raster/src/params.rs`, `ROUGHNESS_FLOOR`). */
const PISO_RUGOSIDADE = 2e-4;

const CODIGOS: readonly CodigoAchado[] = [
  'albedo_acima',
  'albedo_abaixo',
  'cor_invalida',
  'vidro_opaco',
  'vidro_sem_blend',
  'metal_sem_metalness',
  'rugosidade_estrutural',
  'ceramica_polida_rugosa',
  'textura_sem_mapeamento',
  'escala_textura_fora',
];

/** Regras de categoria, na ordem: vidro antes de metal (espelho é metal, não vidro) e polido antes de cerâmica. */
const REGRAS_DE_CATEGORIA: ReadonlyArray<readonly [CategoriaMaterial, RegExp]> = [
  ['vidro', /vidro|\bglass\b/],
  ['metal', /(^|[^a-z])aco([^a-z]|$)|aluminio|metal|inox|espelho|perfil/],
  ['madeira', /madeira|carvalho|freijo|nogueira|cumaru|wood/],
  ['pedra', /marmore|granito|pedra|stone/],
  ['concreto', /concreto|concrete/],
  ['ceramicaPolida', /porcelanato|quartzo|calacatta|polido|polida/],
  ['ceramica', /ceramic|ceramica|tijolo|tijolinho|bloco/],
  ['tinta', /(^|[^a-z])laca([^a-z]|$)|tinta|paint/],
];

/** Minúsculas e sem acento, para casar ids (`mat_aco`) e nomes localizados (`Aço`) com a mesma regra. */
function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Categoria inferida do id + nome do material do fio. */
export function categoriaDeMaterial(m: Pick<SceneMaterial, 'id' | 'name'>): CategoriaMaterial {
  const texto = normalizar(`${m.id} ${m.name}`);
  for (const [categoria, regra] of REGRAS_DE_CATEGORIA) {
    if (regra.test(texto)) return categoria;
  }
  return 'outro';
}

/** `roughness` que o raster usa: `1 − gloss` grampeado, com o piso `2e-4`. */
export function rugosidadeDoContrato(gloss: number): number {
  const g = Number.isFinite(gloss) ? Math.min(1, Math.max(0, gloss)) : 0;
  return Math.max(PISO_RUGOSIDADE, 1 - g);
}

/**
 * Luminância linear Rec.709 de `#rrggbb` (albedo do dielétrico). A decodificação é a EOTF exata do sRGB, nunca
 * `pow(2.2)`; `null` para cor fora do formato do contrato.
 */
export function luminanciaLinear(hex: string): number | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const canal = (i: number): number => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5);
}

const tresCasas = (x: number): string => (Number.isFinite(x) ? x.toFixed(3) : String(x));

/** Ordem determinística: id crescente (o fio já vem ordenado, mas a regra não depende disso). */
function porId(a: SceneMaterial, b: SceneMaterial): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Auditoria completa, determinística: mesma lista de materiais ⇒ mesmos achados, na mesma ordem. */
export function auditarMateriais(materiais: readonly SceneMaterial[]): ResultadoAuditoriaMateriais {
  const achados: AchadoMaterial[] = [];
  const registrar = (m: SceneMaterial, categoria: CategoriaMaterial, codigo: CodigoAchado, detalhe: string): void => {
    achados.push({ materialId: m.id, nome: m.name, categoria, codigo, detalhe });
  };

  for (const m of [...materiais].sort(porId)) {
    const categoria = categoriaDeMaterial(m);
    const opacidade = typeof m.opacity === 'number' && Number.isFinite(m.opacity) ? m.opacity : 1;
    const rugosidade = rugosidadeDoContrato(m.gloss);

    // Albedo só faz sentido em dielétrico: o metal usa `color` como F0 (não é refletância difusa).
    if (categoria !== 'metal') {
      const luminancia = luminanciaLinear(m.color);
      if (luminancia === null) {
        registrar(m, categoria, 'cor_invalida', `cor ${m.color} fora de #rrggbb`);
      } else if (luminancia > LIMITES_MATERIAIS.albedoMax) {
        registrar(m, categoria, 'albedo_acima', `luminância linear ${tresCasas(luminancia)} > ${LIMITES_MATERIAIS.albedoMax}`);
      } else if (luminancia < LIMITES_MATERIAIS.albedoMin) {
        registrar(m, categoria, 'albedo_abaixo', `luminância linear ${tresCasas(luminancia)} < ${LIMITES_MATERIAIS.albedoMin}`);
      }
    }

    if (categoria === 'vidro') {
      // Vidro no fio: o que chega hoje é cor + gloss + opacity, sem alphaMode ⇒ o padrão `opaque` do contrato.
      if (opacidade >= 1) {
        registrar(m, categoria, 'vidro_opaco', `opacidade ${tresCasas(opacidade)}: vidro precisa ser < 1`);
      } else if (m.alphaMode !== 'blend') {
        registrar(m, categoria, 'vidro_sem_blend', `opacidade ${tresCasas(opacidade)} com alphaMode ${m.alphaMode ?? 'ausente'}`);
      }
    }

    if (categoria === 'metal') {
      const metalness = typeof m.metalness === 'number' && Number.isFinite(m.metalness) ? m.metalness : 0;
      if (metalness < LIMITES_MATERIAIS.metalnessMetal) {
        registrar(m, categoria, 'metal_sem_metalness', `metalness ${tresCasas(metalness)} < ${LIMITES_MATERIAIS.metalnessMetal}`);
      }
    }

    if (categoria === 'madeira' || categoria === 'pedra' || categoria === 'concreto') {
      const { rugosidadeEstruturalMin: min, rugosidadeEstruturalMax: max } = LIMITES_MATERIAIS;
      if (rugosidade < min || rugosidade > max) {
        registrar(m, categoria, 'rugosidade_estrutural', `rugosidade ${tresCasas(rugosidade)} fora de ${min}..${max}`);
      }
    }

    if (categoria === 'ceramicaPolida' && rugosidade >= LIMITES_MATERIAIS.rugosidadeCeramicaPolidaMax) {
      registrar(
        m,
        categoria,
        'ceramica_polida_rugosa',
        `rugosidade ${tresCasas(rugosidade)} ≥ ${LIMITES_MATERIAIS.rugosidadeCeramicaPolidaMax}`,
      );
    }

    // Textura: o mapeamento planar em metros só vale com `textureMapping`; a escala é o lado de um ladrilho.
    if ((m.textures?.length ?? 0) > 0) {
      const mapa = m.textureMapping;
      if (!mapa) {
        registrar(m, categoria, 'textura_sem_mapeamento', `${m.textures!.length} textura(s) sem textureMapping`);
      } else if (
        !Number.isFinite(mapa.scaleMeters) ||
        mapa.scaleMeters < LIMITES_MATERIAIS.escalaTexturaMinM ||
        mapa.scaleMeters > LIMITES_MATERIAIS.escalaTexturaMaxM
      ) {
        registrar(
          m,
          categoria,
          'escala_textura_fora',
          `escala ${tresCasas(mapa.scaleMeters)} m fora de ${LIMITES_MATERIAIS.escalaTexturaMinM}..${LIMITES_MATERIAIS.escalaTexturaMaxM} m`,
        );
      }
    }
  }

  const porCodigo = {} as Record<CodigoAchado, number>;
  for (const codigo of CODIGOS) porCodigo[codigo] = 0;
  for (const achado of achados) porCodigo[achado.codigo] = (porCodigo[achado.codigo] ?? 0) + 1;
  return {
    achados,
    resumo: { total: materiais.length, comAchado: new Set(achados.map((a) => a.materialId)).size, porCodigo },
  };
}
