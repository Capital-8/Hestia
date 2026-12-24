import { consultarCircuitos, type Id, type Project, type TipoCircuito } from '@hestia/model';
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
  /** A instância declara proteção diferencial (`dr` verdadeiro). */
  dr: boolean;
  /** A instância declara protetor contra surto (`dps` verdadeiro). */
  dps: boolean;
}

export interface DiagramaUnifilar {
  /** Quadro do diagrama; `null` é o quadro virtual "Sem quadro". */
  quadroId: Id | null;
  nome: string;
  uso?: 'geral' | 'distribuicao';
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
  const tensoesV = [...new Set(circuitos.map((c) => c.tensaoV))];
  if (tensoesV.length === 0) {
    const tensao = numeroDeclarado(valores, CHAVES_TENSAO);
    if (tensao !== null) tensoesV.push(tensao);
  }
  return {
    quadroId,
    nome: quadro.nome,
    ...(quadro.uso ? { uso: quadro.uso } : {}),
    posicoes: quadro.posicoes,
    alimentacao: {
      tensoesV,
      disjuntorGeralA: numeroDeclarado(valores, CHAVES_GERAL),
      dr: declarado(valores, CHAVES_DR),
      dps: declarado(valores, CHAVES_DPS),
    },
    circuitos,
    totalVA: quadro.totalVA,
  };
}
