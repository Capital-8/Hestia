/**
 * W48 — auditoria dos materiais no que chega ao render (`SceneMaterial` do fio, `render-scene/1.3`).
 *
 * A cena do app não carrega a classe do material (`identidade.classe`) nem o papel de componente: o contrato só tem
 * `id`, `name`, `color`, `gloss`, `opacity`, `metalness?`, `alphaMode?`, `textures` e `textureMapping`. A categoria é
 * inferida pelo helper único de `@hestia/model` (`categoriaMaterial.ts`: `Material.category` ou id/nome) com a mesma
 * lista usada no relatório `docs/render/W48-auditoria-materiais.md`; as regras olham só valores físicos do contrato,
 * então rodam em Node sem GPU e sem o projeto aberto.
 *
 * Convenções do render: `roughness = 1 − gloss` com piso `2e-4` (`render-raster material.rs`), cor `#rrggbb` sRGB
 * decodificada pela EOTF exata, metal é `metalness` glTF e a transparência de um vidro é `opacity < 1` **com**
 * `alphaMode: blend` (sem o modo, o padrão do contrato é `opaque`).
 */
import type { SceneMaterial } from '@hestia/plugin-api';
import { categoriaDeMaterial, type CategoriaMaterial } from '@hestia/model';

export { categoriaDeMaterial, type CategoriaMaterial } from '@hestia/model';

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

// units-ok: formatacao de detalhe tecnico adimensional na auditoria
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

/* ---------------------------------------------------------------------------------------------------------------
 * W56 — mapas por material: biblioteca/catálogo × o que chega ao render (cor, normal, rugosidade, AO, metal, altura)
 * ------------------------------------------------------------------------------------------------------------- */

/** Slot de mapa avaliado pela W56 (`altura` não tem slot no contrato 1.3: é listada para mostrar a perda). */
export type SlotDeMapa = 'cor' | 'normal' | 'rugosidade' | 'ao' | 'metal' | 'altura';

/** O material tem, naquele slot: um mapa de textura, só um fator escalar ou nada. */
export type EstadoDeMapa = 'mapa' | 'escalar' | 'ausente';

/** Origem da textura declarada pelo material (para explicar por que um mapa não chega). */
export type FonteDaTextura = 'catalogo' | 'basica' | 'procedural' | 'outra' | 'escalar';

/** O que a biblioteca/catálogo declara ANTES da exportação, por material. */
export interface DeclaracaoDeMapas {
  materialId: string;
  nome: string;
  categoria: CategoriaMaterial;
  mapas: Record<SlotDeMapa, EstadoDeMapa>;
  /** Escala UV declarada na biblioteca, em metros por repetição; `null` sem textura. */
  escalaUvM: number | null;
  fonte: FonteDaTextura;
}

export interface LinhaMapasMaterial {
  materialId: string;
  nome: string;
  categoria: CategoriaMaterial;
  /** O que existe na biblioteca/catálogo. */
  biblioteca: Record<SlotDeMapa, EstadoDeMapa>;
  /** O que o `SceneMaterial` do fio entrega ao render. */
  render: Record<SlotDeMapa, EstadoDeMapa>;
  /** Escala que chega no `textureMapping`, em metros; `null` sem textura. */
  escalaUvM: number | null;
  /** Escala declarada na biblioteca, em metros; `null` sem textura. */
  escalaBibliotecaM: number | null;
  /** `true` quando todo mapa declarado na biblioteca também chega ao render. */
  completo: boolean;
}

export type CodigoMapaAchado =
  | 'mapa_nao_enviado'
  | 'escala_uv_divergente'
  | 'rugosidade_sem_mapa'
  | 'catalogo_ausente';

export interface AchadoMapa {
  materialId: string;
  nome: string;
  categoria: CategoriaMaterial;
  codigo: CodigoMapaAchado;
  slot?: SlotDeMapa;
  /** Texto em pt com os valores medidos (sem depender de locale). */
  detalhe: string;
}

export interface ResumoAuditoriaMapas {
  total: number;
  /** Materiais cujos mapas declarados na biblioteca chegam todos ao render. */
  completos: number;
  /** Materiais com mapa de cor / rugosidade / normal no render. */
  comMapaDeCor: number;
  comMapaDeRugosidade: number;
  comMapaNormal: number;
  porCodigo: Record<CodigoMapaAchado, number>;
}

export interface ResultadoAuditoriaMapas {
  linhas: LinhaMapasMaterial[];
  achados: AchadoMapa[];
  resumo: ResumoAuditoriaMapas;
}

export interface OpcoesAuditoriaMapas {
  /** Declaração da biblioteca por id (ver `mapasDaBiblioteca.ts`). Ausente = biblioteca igual ao render. */
  biblioteca?: ReadonlyMap<string, DeclaracaoDeMapas> | Readonly<Record<string, DeclaracaoDeMapas>>;
  /** `false` quando a exportação não teve catálogo: explica a queda dos mapas `catalogo:`/`basica:`. */
  catalogoPresente?: boolean;
}

/** Slots na ordem canônica da saída (determinística). */
const SLOTS_DE_MAPA: readonly SlotDeMapa[] = ['cor', 'normal', 'rugosidade', 'ao', 'metal', 'altura'];

const CODIGOS_DE_MAPA: readonly CodigoMapaAchado[] = [
  'mapa_nao_enviado',
  'escala_uv_divergente',
  'rugosidade_sem_mapa',
  'catalogo_ausente',
];

/** Categorias em que o mapa de rugosidade evita a superfície "toda lisa igual" (W56). */
const CATEGORIAS_COM_RUGOSIDADE_TEXTURIZADA: ReadonlySet<CategoriaMaterial> = new Set([
  'madeira',
  'pedra',
  'concreto',
  'ceramicaPolida',
  'ceramica',
  'tecido',
]);

/** Diferença máxima aceita entre a escala da biblioteca e a do contrato, em metros. */
const TOLERANCIA_ESCALA_M = 1e-6;

/** O que o fio entrega ao render em cada slot (o contrato não tem slot de altura ⇒ sempre `ausente`). */
export function estadoDeMapasDoRender(m: SceneMaterial): Record<SlotDeMapa, EstadoDeMapa> {
  const slots = new Set((m.textures ?? []).map((t) => t.slot));
  const metalEscalar = typeof m.metalness === 'number' && Number.isFinite(m.metalness);
  return {
    cor: slots.has('color') ? 'mapa' : 'escalar',
    normal: slots.has('normal') ? 'mapa' : 'ausente',
    rugosidade: slots.has('roughness') ? 'mapa' : 'escalar',
    ao: slots.has('ao') ? 'mapa' : 'ausente',
    metal: slots.has('metalness') ? 'mapa' : metalEscalar ? 'escalar' : 'ausente',
    // O contrato render-scene/1.3 não tem slot de altura/deslocamento (v2): a listagem registra a perda.
    altura: 'ausente',
  };
}

function declaracaoDo(consulta: OpcoesAuditoriaMapas['biblioteca'], id: string): DeclaracaoDeMapas | undefined {
  if (!consulta) return undefined;
  return consulta instanceof Map ? consulta.get(id) : (consulta as Readonly<Record<string, DeclaracaoDeMapas>>)[id];
}

/**
 * Auditoria W56, determinística: para cada material do fio, lista os mapas da biblioteca/catálogo e os que chegam ao
 * render, a escala UV em metros e os achados (`mapa_nao_enviado`, escala divergente, rugosidade só escalar, catálogo
 * ausente). Sem declaração de biblioteca, os dois lados são iguais e nada é acusado (compatível com a W48).
 */
export function auditarMapasMateriais(
  materiais: readonly SceneMaterial[],
  opcoes: OpcoesAuditoriaMapas = {},
): ResultadoAuditoriaMapas {
  const linhas: LinhaMapasMaterial[] = [];
  const achados: AchadoMapa[] = [];
  const registrar = (m: SceneMaterial, categoria: CategoriaMaterial, codigo: CodigoMapaAchado, detalhe: string, slot?: SlotDeMapa): void => {
    achados.push({ materialId: m.id, nome: m.name, categoria, codigo, ...(slot ? { slot } : {}), detalhe });
  };

  for (const m of [...materiais].sort(porId)) {
    const categoria = categoriaDeMaterial(m);
    const render = estadoDeMapasDoRender(m);
    const declarada = declaracaoDo(opcoes.biblioteca, m.id);
    const biblioteca = declarada?.mapas ?? { ...render };
    const escalaBibliotecaM = declarada?.escalaUvM ?? null;
    const escalaUvM = typeof m.textureMapping?.scaleMeters === 'number' && Number.isFinite(m.textureMapping.scaleMeters) ? m.textureMapping.scaleMeters : null;

    const perdidos: SlotDeMapa[] = [];
    for (const slot of SLOTS_DE_MAPA) {
      if (biblioteca[slot] === 'mapa' && render[slot] !== 'mapa') {
        perdidos.push(slot);
        registrar(m, categoria, 'mapa_nao_enviado', `${slot}: biblioteca tem mapa; render ${render[slot]}`, slot);
      }
    }

    if (escalaBibliotecaM !== null && escalaUvM !== null && Math.abs(escalaBibliotecaM - escalaUvM) > TOLERANCIA_ESCALA_M) {
      registrar(
        m,
        categoria,
        'escala_uv_divergente',
        `escala ${tresCasas(escalaUvM)} m no render ≠ ${tresCasas(escalaBibliotecaM)} m na biblioteca`,
      );
    }

    // A variação procedural de ±0,05 (opcional na ficha) só faz sentido onde a categoria pede superfície texturizada e
    // quando há declaração da biblioteca (sem ela não há o que comparar; o chamador usa só `estadoDeMapasDoRender`).
    if (declarada && CATEGORIAS_COM_RUGOSIDADE_TEXTURIZADA.has(categoria) && biblioteca.rugosidade !== 'mapa' && render.rugosidade !== 'mapa') {
      registrar(m, categoria, 'rugosidade_sem_mapa', `${categoria}: rugosidade só escalar (${tresCasas(rugosidadeDoContrato(m.gloss))})`);
    }

    if (opcoes.catalogoPresente === false && (declarada?.fonte === 'catalogo' || declarada?.fonte === 'basica')) {
      registrar(m, categoria, 'catalogo_ausente', `textura ${declarada.fonte} sem catálogo carregado na exportação`);
    }

    linhas.push({
      materialId: m.id,
      nome: m.name,
      categoria,
      biblioteca,
      render,
      escalaUvM,
      escalaBibliotecaM,
      completo: perdidos.length === 0,
    });
  }

  const porCodigo = {} as Record<CodigoMapaAchado, number>;
  for (const codigo of CODIGOS_DE_MAPA) porCodigo[codigo] = 0;
  for (const achado of achados) porCodigo[achado.codigo] = (porCodigo[achado.codigo] ?? 0) + 1;
  return {
    linhas,
    achados,
    resumo: {
      total: materiais.length,
      completos: linhas.filter((l) => l.completo).length,
      comMapaDeCor: linhas.filter((l) => l.render.cor === 'mapa').length,
      comMapaDeRugosidade: linhas.filter((l) => l.render.rugosidade === 'mapa').length,
      comMapaNormal: linhas.filter((l) => l.render.normal === 'mapa').length,
      porCodigo,
    },
  };
}
