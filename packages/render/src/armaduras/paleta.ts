import {
  CORES_PAPEL_ARMADURA_DETALHAMENTO,
  COR_ARMADURA_MONOCROMATICA,
  type ArmaduraPapel,
  type EstiloDetalhamentoResolvido,
} from '@hestia/model';

/**
 * Paleta e categorias de cor das armaduras, compartilhadas pelo overlay 3D (`model3d/armaduraOverlay.ts`) e pela
 * projeção 2D (`armaduras/tipos.ts`). Módulo puro (sem THREE/DOM) para os dois lados usarem exatamente as mesmas
 * cores: longitudinal de viga (e barras sem tipo) fica vermelho `#e11d48`; longitudinal de pilar usa azul
 * `#2563eb` para distinguir visualmente a armadura vertical do pilar das vigas.
 */

/** Tipos de elemento que o gerador de armadura atende. */
export type TipoElementoArmadura = 'column' | 'beam' | 'footing' | 'pile' | 'wall' | 'slab' | 'floor' | 'stair';

/** Papéis na ordem estável de legenda e de criação das camadas. */
export const PAPEIS_ARMADURA: readonly ArmaduraPapel[] = [
  'longitudinal',
  'estribo',
  'malha',
  'conector',
  'borda',
  'arranque',
  'abertura',
  'pele',
  'estriboVertical',
  'diagonalX',
];

/** Cor especial da armadura longitudinal de pilar (vertical), distinta do vermelho das vigas. */
export const COR_LONGITUDINAL_PILAR = '#2563eb';

/** Cor de cada papel (hex válido para `THREE.Color` e para a legenda HTML). */
export const CORES_PAPEL_ARMADURA: Record<ArmaduraPapel, string> = {
  longitudinal: '#e11d48',
  estribo: '#f59e0b',
  malha: '#10b981',
  conector: '#8b5cf6',
  borda: '#3b82f6',
  arranque: '#06b6d4',
  abertura: '#ec4899',
  pele: '#a3e635',
  estriboVertical: '#f97316',
  diagonalX: '#d946ef',
};

export const COR_FALLBACK_ARMADURA = '#94a3b8';

/**
 * Categoria de cor/agrupamento: os papéis comuns usam o próprio papel; `longitudinal` é separado em pilar
 * (`longitudinal:column`, azul) e viga (`longitudinal:beam`, vermelho). Barras manuais sem `elementoKind` ficam em
 * `longitudinal` (vermelho padrão, compatível com a API/testes antigos).
 */
export type CategoriaCorArmadura = ArmaduraPapel | 'longitudinal:column' | 'longitudinal:beam';

/** Ordem estável das categorias de cor (legenda/HUD e ordem de criação das malhas). */
export const CATEGORIAS_COR_ARMADURA: readonly CategoriaCorArmadura[] = [
  'longitudinal:column',
  'longitudinal:beam',
  'longitudinal',
  'estribo',
  'malha',
  'conector',
  'borda',
  'arranque',
  'abertura',
  'pele',
  'estriboVertical',
  'diagonalX',
];

/** Mapa opcional papel → cor (`#rrggbb` ou nome CSS), para a UI sobrescrever a paleta sugerida. */
export type MapaCoresPapelArmadura = Partial<Record<ArmaduraPapel, string>>;

/** Categoria de cor da barra considerando o tipo do elemento dono (pilar → azul; viga → vermelho). */
export function categoriaCorArmadura(
  papel: ArmaduraPapel,
  elementoKind?: TipoElementoArmadura | string,
): CategoriaCorArmadura {
  if (papel !== 'longitudinal') return papel;
  if (elementoKind === 'column') return 'longitudinal:column';
  if (elementoKind === 'beam') return 'longitudinal:beam';
  return 'longitudinal';
}

/** Papel base de uma categoria de cor (para agregações por papel compatíveis). */
export function papelDaCategoriaCor(categoria: CategoriaCorArmadura): ArmaduraPapel {
  if (categoria === 'longitudinal:column' || categoria === 'longitudinal:beam') return 'longitudinal';
  return categoria;
}

/** Prefixo do elemento usado em categorias de cor de longitudinal (`column`/`beam`), quando houver. */
export function elementoKindDaCategoriaCor(categoria: CategoriaCorArmadura): 'column' | 'beam' | undefined {
  if (categoria === 'longitudinal:column') return 'column';
  if (categoria === 'longitudinal:beam') return 'beam';
  return undefined;
}

/** Cor de uma categoria de cor (pilar azul, demais papéis na paleta padrão, fallback cinza seguro). */
export function corDaCategoriaArmadura(categoria: CategoriaCorArmadura): string {
  if (categoria === 'longitudinal:column') return COR_LONGITUDINAL_PILAR;
  return CORES_PAPEL_ARMADURA[papelDaCategoriaCor(categoria)] ?? COR_FALLBACK_ARMADURA;
}

/**
 * Cor sugerida para o papel/elemento: override explícito do chamador (mapa por papel) vence; depois o azul do
 * longitudinal de pilar (`elementoKind === 'column'`); depois a paleta padrão; depois cinza seguro.
 * Aceita `corDoPapelArmadura(papel, mapa?, elementoKind?)` (API 2D) e, por conveniência, o tipo do elemento como
 * segundo argumento (`corDoPapelArmadura('longitudinal', 'column')`).
 */
export function corDoPapelArmadura(
  papel: ArmaduraPapel,
  mapaOuElemento?: MapaCoresPapelArmadura | TipoElementoArmadura | string,
  elementoKind?: TipoElementoArmadura | string,
): string {
  const mapa = typeof mapaOuElemento === 'string' ? undefined : mapaOuElemento;
  const kind = typeof mapaOuElemento === 'string' ? mapaOuElemento : elementoKind;
  const override = mapa?.[papel];
  if (override !== undefined) return override;
  if (papel === 'longitudinal' && kind === 'column') return COR_LONGITUDINAL_PILAR;
  return CORES_PAPEL_ARMADURA[papel] ?? COR_FALLBACK_ARMADURA;
}

/** Cor sugerida de uma barra considerando papel e tipo do elemento dono (atalho para `corDoPapelArmadura`). */
export function corDaBarraArmadura(
  papel: ArmaduraPapel,
  elementoKind?: TipoElementoArmadura | string,
  mapa?: MapaCoresPapelArmadura,
): string {
  return corDoPapelArmadura(papel, mapa, elementoKind);
}


/** Reexporta as cores do perfil Detalhamento definidas com o estilo único no modelo. */
export { CORES_PAPEL_ARMADURA_DETALHAMENTO, COR_ARMADURA_MONOCROMATICA };

/** Opções de cor no perfil de detalhamento: override por papel, paleta (`detalhamento` ou `modelo`) e monocromático. */
export interface OpcoesCorDetalhamento {
  /** Override explícito por papel (vence a paleta, exceto o monocromático). */
  cores?: MapaCoresPapelArmadura;
  /** Tipo do elemento dono (só a paleta `modelo` separa longitudinal de pilar e de viga). */
  elementoKind?: TipoElementoArmadura | string;
  /** Resolução do perfil; ausente usa o padrão de detalhamento ligado. */
  estilo?: EstiloDetalhamentoResolvido;
}

/**
 * Cor de uma barra no perfil Detalhamento: monocromático (preto) > override > paleta `modelo` (cores do 3D) > cor única
 * por papel da paleta de detalhamento. O 3D continua usando `corDoPapelArmadura`/`CORES_PAPEL_ARMADURA` sem mudar.
 */
export function corDoPapelDetalhamento(papel: ArmaduraPapel, opts: OpcoesCorDetalhamento = {}): string {
  const estilo = opts.estilo ?? { ativo: true, monocromatico: false, paleta: 'detalhamento' as const };
  if (estilo.monocromatico) return COR_ARMADURA_MONOCROMATICA;
  const override = opts.cores?.[papel];
  if (override !== undefined) return override;
  if (estilo.paleta === 'modelo') return corDoPapelArmadura(papel, undefined, opts.elementoKind);
  return CORES_PAPEL_ARMADURA_DETALHAMENTO[papel] ?? COR_FALLBACK_ARMADURA;
}

/** Cor de uma primitiva no detalhamento (papel + tipo do elemento dono). */
export function corDaPrimitivaDetalhamento(
  primitiva: { papel: ArmaduraPapel; elementoKind?: TipoElementoArmadura | string },
  estilo: EstiloDetalhamentoResolvido,
  cores?: MapaCoresPapelArmadura,
): string {
  return corDoPapelDetalhamento(primitiva.papel, { cores, elementoKind: primitiva.elementoKind, estilo });
}
