import { consultarCircuitos, isComponent, type Id, type ModuloQuadro, type Project, type TipoCircuito } from '@hestia/model';
import { dimensionarProjeto, type SituacaoDimensionamento } from './dimensionamento.ts';
import { montarQuadroDeCargas } from './quadroDeCargas.ts';

/*
 * DIAGRAMA UNIFILAR do quadro de distribuição: lê o quadro de cargas existente e devolve o que o desenho precisa, sem
 * geometria. Uma linha por circuito, na mesma ordem do quadro de cargas, com o disjuntor e a seção que o dimensionamento
 * básico já sugere (ou a escolha manual do projetista). DR e DPS só aparecem quando a instância do quadro declara os
 * valores opcionais `dr`/`dps`; o disjuntor geral vem de `disjuntorGeral`/`geral`. Nada é gravado no projeto: como o
 * desenho é derivado a cada leitura, ele acompanha sozinho qualquer mudança de circuito. Função pura, nunca lança.
 */

/** Valores opcionais lidos da instância do quadro (não são campos do esquema). */
const CHAVES_GERAL = ['disjuntorGeral', 'disjuntor_geral', 'geral'] as const;
const CHAVES_TENSAO = ['tensao', 'tensaoV', 'tensao_v'] as const;
const CHAVES_DR = ['dr', 'DR', 'dispositivoDiferencial'] as const;
const CHAVES_DPS = ['dps', 'DPS', 'protetorSurto'] as const;

export interface CircuitoDoDiagramaUnifilar {
  id: Id;
  nome: string;
  tipo: TipoCircuito;
  /** Notas do usuário ('' quando não há). */
  notas: string;
  tensaoV: number;
  potenciaVA: number;
  /** Disjuntor final (escolha manual ou sugestão); `null` quando o dimensionamento não fecha. */
  disjuntorA: number | null;
  /** Seção do condutor em milímetros quadrados; `null` quando o dimensionamento não fecha. */
  secaoMm2: number | null;
  /** Queda de tensão (%) final; `null` sem comprimento de traçado. */
  quedaPct: number | null;
  situacao: SituacaoDimensionamento;
  cor: string;
}

export interface AlimentacaoDoDiagramaUnifilar {
  /** Tensões dos circuitos, sem repetição, na ordem do quadro (vazio quando o quadro não tem circuito). */
  tensoesV: number[];
  /** Disjuntor geral declarado na instância do quadro; `null` quando não há valor. */
  disjuntorGeralA: number | null;
  /** Há proteção diferencial na montagem do quadro ou declarada na instância (`dr` verdadeiro). */
  dr: boolean;
  /** Há protetor contra surto na montagem do quadro ou declarado na instância (`dps` verdadeiro). */
  dps: boolean;
}

export interface DiagramaUnifilar {
  /** Quadro do diagrama; `null` é o quadro virtual "Sem quadro". */
  quadroId: Id | null;
  nome: string;
  /** Posições de disjuntor do quadro, ou `null` quando não há. */
  posicoes: number | null;
  alimentacao: AlimentacaoDoDiagramaUnifilar;
  circuitos: CircuitoDoDiagramaUnifilar[];
  totalVA: number;
}

function numeroDeclarado(valores: Record<string, number | string | boolean>, chaves: readonly string[]): number | null {
  for (const chave of chaves) {
    const v = valores[chave];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

function declarado(valores: Record<string, number | string | boolean>, chaves: readonly string[]): boolean {
  for (const chave of chaves) {
    const v = valores[chave];
    if (v === true || v === 1) return true;
    if (typeof v === 'string' && v.trim().toLowerCase() === 'true') return true;
  }
  return false;
}

/** Valores opcionais da instância do quadro; instância inexistente ou de outro tipo devolve objeto vazio. */
function valoresDoQuadro(p: Project, quadroId: Id | null): Record<string, number | string | boolean> {
  if (quadroId === null) return {};
  const e = p.elements[quadroId];
  return e?.kind === 'component' ? (e.values ?? {}) : {};
}

/** Módulos da montagem do quadro: é a montagem que diz o geral, os diferenciais e o surto que existem na placa. */
function modulosDoQuadro(p: Project, quadroId: Id | null): readonly ModuloQuadro[] {
  if (quadroId === null) return [];
  const e = p.elements[quadroId];
  return isComponent(e) && Array.isArray(e.modulos) ? e.modulos : [];
}

const TIPOS_GERAL = new Set(['GERAL', 'CAIXA_MOLDADA']);
const TIPOS_DR = new Set(['DR2P', 'DR4P']);

function geralDosModulos(modulos: readonly ModuloQuadro[]): number | null {
  const g = modulos.find((m) => TIPOS_GERAL.has(m.tipo));
  return g && Number.isFinite(g.corrente) && g.corrente > 0 ? g.corrente : null;
}

/**
 * Diagrama unifilar de um quadro (`quadroId`) ou do quadro virtual "Sem quadro" (`null`). Só lê: não altera o projeto e
 * não lança. Circuito com quadro inexistente conta em "Sem quadro", como no quadro de cargas.
 */
export function montarDiagramaUnifilar(p: Project, quadroId: Id | null): DiagramaUnifilar {
  const quadro = montarQuadroDeCargas(p, quadroId);
  const dimensionamento = dimensionarProjeto(p);
  const tipos = new Map(consultarCircuitos(p).circuitos.map((c) => [c.id, c.tipo]));
  const circuitos: CircuitoDoDiagramaUnifilar[] = quadro.linhas.map((l) => {
    const d = dimensionamento[l.circuitoId]?.final;
    return {
      id: l.circuitoId,
      nome: l.nome,
      tipo: tipos.get(l.circuitoId) ?? 'iluminacao',
      notas: l.notas,
      tensaoV: l.tensao,
      potenciaVA: l.potenciaVA,
      disjuntorA: d?.disjuntorSugeridoA ?? null,
      secaoMm2: d?.secaoSugeridaMm2 ?? null,
      quedaPct: d?.quedaPct ?? null,
      situacao: d?.situacao ?? 'dados_invalidos',
      cor: l.cor,
    };
  });
  const valores = valoresDoQuadro(p, quadroId);
  const modulos = modulosDoQuadro(p, quadroId);
  const tensoesV = [...new Set(circuitos.map((c) => c.tensaoV))];
  if (tensoesV.length === 0) {
    const tensao = numeroDeclarado(valores, CHAVES_TENSAO);
    if (tensao !== null) tensoesV.push(tensao);
  }
  return {
    quadroId,
    nome: quadro.nome,
    posicoes: quadro.posicoes,
    alimentacao: {
      tensoesV,
      disjuntorGeralA: geralDosModulos(modulos) ?? numeroDeclarado(valores, CHAVES_GERAL),
      dr: modulos.some((m) => TIPOS_DR.has(m.tipo)) || declarado(valores, CHAVES_DR),
      dps: modulos.some((m) => m.tipo === 'DPS') || declarado(valores, CHAVES_DPS),
    },
    circuitos,
    totalVA: quadro.totalVA,
  };
}
