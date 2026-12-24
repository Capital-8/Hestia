import { CORRENTES_CAIXA_MOLDADA, capacidadeAlimentacaoDoQuadro, consultarCircuitos, correnteGeralDoQuadro, escolherGeralAutomatico, isComponent, secaoSugeridaPorCorrenteA, tabelasDoProjeto, type Id, type ModuloQuadro, type Project, type TipoCircuito } from '@hestia/model';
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
const CHAVES_SECAO_ALIMENTACAO = [
  'secaoAlimentador', 'secaoAlimentadorMm2', 'secaoAlimentacao', 'secaoAlimentacaoMm2', 'bitolaAlimentador', 'bitolaAlimentadorMm2',
  'bitolaAlimentacao', 'bitolaAlimentacaoMm2', 'alimentadorSecao', 'alimentadorBitola', 'alimentacaoSecao', 'alimentacaoBitola',
  'secaoMm2', 'bitolaMm2',
] as const;
const CHAVES_DR_CORRENTE = ['drCorrente', 'drCorrenteA', 'dr_corrente', 'correnteDr', 'correnteDR'] as const;
const CHAVES_DR_SENSIBILIDADE = ['drSensibilidade', 'drSensibilidadeMa', 'drSensibilidade_mA', 'sensibilidadeDr', 'sensibilidadeMa', 'sensibilidade'] as const;
const CHAVES_DPS_CORRENTE = ['dpsCorrente', 'dpsCorrenteA', 'dps_corrente', 'correnteDps', 'correnteDPS'] as const;
const CHAVES_DPS_CAPACIDADE = [
  'dpsCapacidade', 'dpsCapacidadeKa', 'dpsCapacidadeInterrupcaoKa', 'capacidadeDps', 'capacidadeDpsKa', 'dpsKa', 'surtoKa',
] as const;

export interface ProtecaoDiferencialDoCircuito {
  /** Identifica o módulo DR (pacote de circuitos protegidos) quando vem da montagem. */
  id?: string;
  correnteA: number | null;
  sensibilidadeMa: number | null;
  /** DR geral, sem circuitos associados: desenhado uma única vez antes de todos os circuitos. */
  geral?: boolean;
}

export interface CircuitoDoDiagramaUnifilar {
  id: Id;
  nome: string;
  /** Diferencial que protege este circuito (ramo), quando há módulo DR ou declaração de DR. */
  dr?: ProtecaoDiferencialDoCircuito;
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
  /** Disjuntor geral MOSTRADO: montado no quadro, depois declarado; só sem nenhum deles, o calculado como sugestão. */
  disjuntorGeralA: number | null;
  /** Verdadeiro só quando o desenho usa o geral calculado como sugestão (não há módulo nem valor declarado). */
  disjuntorGeralSugerido: boolean;
  /** Avisos de coerência entre o montado e a carga; não alteram o desenho. */
  avisos: string[];
  /** Há proteção diferencial na montagem do quadro ou declarada na instância (`dr` verdadeiro). */
  dr: boolean;
  /** Há protetor contra surto na montagem do quadro ou declarado na instância (`dps` verdadeiro). */
  dps: boolean;
  /** Seção do condutor de alimentação (mm²): declarada ou sugerida pela mesma tabela da montagem; `null` sem dado. */
  secaoMm2: number | null;
  /** Corrente nominal do primeiro diferencial (A), quando declarada ou na montagem. */
  drCorrenteA: number | null;
  /** Sensibilidade do diferencial (mA), quando há diferencial; padrão típico 30 mA. */
  drSensibilidadeMa: number | null;
  /** Corrente nominal do protetor de surto (A), quando declarada ou na montagem. */
  dpsCorrenteA: number | null;
  /** Capacidade de descarga do protetor de surto (kA), quando declarada. */
  dpsCapacidadeInterrupcaoKa: number | null;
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

function numeroPositivoDeclarado(valores: Record<string, number | string | boolean>, chaves: readonly string[]): number | null {
  for (const chave of chaves) {
    const v = valores[chave];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (typeof v === 'string' && v.trim() !== '') {
      const limpo = v.trim().replace(',', '.').replace(/[^0-9.+-]/g, '');
      const n = Number(limpo);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

function numeroDoModulo(m: ModuloQuadro | undefined, chaves: readonly string[]): number | null {
  if (!m) return null;
  const cru = m as unknown as Record<string, unknown>;
  for (const chave of chaves) {
    const v = cru[chave];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (typeof v === 'string' && v.trim() !== '') {
      const limpo = v.trim().replace(',', '.').replace(/[^0-9.+-]/g, '');
      const n = Number(limpo);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

function secaoDaFiacaoDoQuadro(valores: Record<string, number | string | boolean>, quadroId: Id | null, p: Project): number | null {
  if (quadroId === null) return null;
  const e = p.elements[quadroId];
  if (!isComponent(e)) return null;
  let maior = 0;
  const considerar = (valor: unknown): void => {
    if (typeof valor === 'number' && Number.isFinite(valor) && valor > maior) maior = valor;
  };
  for (const l of e.ligacoesQuadro ?? []) {
    if (!/entrada_geral|alimentador|alimentacao/i.test(`${l.origem} ${l.destino}`)) continue;
    considerar(l.secaoMm2);
  }
  for (const f of e.fiosQuadro ?? e.fios ?? []) {
    if (!/entrada_geral|alimentador|alimentacao/i.test(`${f.de} ${f.para}`)) continue;
    considerar(f.secaoMm2);
  }
  if (maior > 0) return maior;
  return numeroPositivoDeclarado(valores, CHAVES_SECAO_ALIMENTACAO);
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

/** Margem mínima (fração do calculado) para o geral montado ser considerado acima da carga no aviso. */
const FOLGA_AVISO_GERAL = 0.2;

/**
 * Geral sugerido pela carga do próprio quadro (mesma conta da auto-montagem, por tipo de rede e fase mais carregada).
 * Acima de 125 A passa à lista de caixa moldada; abaixo, à tabela de disjuntores do projeto. `null` sem carga ou tensão.
 */
function geralPelaCargaDoQuadro(p: Project, quadroId: Id | null, quadro: { linhas: { tensao: number; potenciaVA: number }[]; totalVA: number }): number | null {
  const ib = correnteGeralDoQuadro(quadro.linhas.map((l) => ({ tensao: l.tensao, potenciaVA: l.potenciaVA })));
  if (!(ib > 0)) return null;
  const comp = quadroId === null ? undefined : p.elements[quadroId];
  const capacidade = comp?.kind === 'component' ? capacidadeAlimentacaoDoQuadro(p, comp) : null;
  if (capacidade !== null) {
    return escolherGeralAutomatico(p, ib, capacidade, true, tabelasDoProjeto(p).disjuntoresA).corrente;
  }
  if (ib > 125) {
    const lista = [...CORRENTES_CAIXA_MOLDADA].sort((a, b) => a - b);
    return lista.find((x) => x >= ib - 1e-9) ?? lista[lista.length - 1] ?? null;
  }
  const lista = [...tabelasDoProjeto(p).disjuntoresA].filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  return lista.find((x) => x >= ib - 1e-9) ?? lista[lista.length - 1] ?? null;
}

/**
 * Diagrama unifilar de um quadro (`quadroId`) ou do quadro virtual "Sem quadro" (`null`). Só lê: não altera o projeto e
 * não lança. Circuito com quadro inexistente conta em "Sem quadro", como no quadro de cargas.
 */
export function montarDiagramaUnifilar(p: Project, quadroId: Id | null): DiagramaUnifilar {
  const quadro = montarQuadroDeCargas(p, quadroId);
  const dimensionamento = dimensionarProjeto(p);
  const tipos = new Map(consultarCircuitos(p).circuitos.map((c) => [c.id, c.tipo]));
  const valores = valoresDoQuadro(p, quadroId);
  const modulos = modulosDoQuadro(p, quadroId);
  const correnteDoModulo = (m: ModuloQuadro | undefined): number | null => (
    m !== undefined && typeof m.corrente === 'number' && Number.isFinite(m.corrente) && m.corrente > 0 ? m.corrente : null
  );
  const drModulos = modulos.filter((m) => TIPOS_DR.has(m.tipo));
  const drSemCircuito = drModulos.find((m) => m.circuitoId === undefined && (m.circuitosIds ?? []).length === 0);
  const drDeclarado = drModulos.length === 0 && declarado(valores, CHAVES_DR);
  const drDeclaradoCorrente = numeroPositivoDeclarado(valores, CHAVES_DR_CORRENTE);
  const drDeclaradoSensibilidade = numeroPositivoDeclarado(valores, CHAVES_DR_SENSIBILIDADE) ?? 30;
  const circuitos: CircuitoDoDiagramaUnifilar[] = quadro.linhas.map((l) => {
    const d = dimensionamento[l.circuitoId]?.final;
    const drMod = drModulos.find((m) => m.circuitoId === l.circuitoId || (m.circuitosIds ?? []).includes(l.circuitoId)) ?? drSemCircuito;
    const dr = drMod !== undefined
      ? {
          id: drMod.id,
          correnteA: correnteDoModulo(drMod),
          sensibilidadeMa: numeroDoModulo(drMod, ['sensibilidadeMa', 'sensibilidade', 'sensibilidade_mA'])
            ?? numeroPositivoDeclarado(valores, CHAVES_DR_SENSIBILIDADE) ?? 30,
          ...(drMod === drSemCircuito ? { geral: true } : {}),
        }
      : drDeclarado
        ? { id: 'declarado', correnteA: drDeclaradoCorrente, sensibilidadeMa: drDeclaradoSensibilidade, geral: true }
        : undefined;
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
      ...(dr === undefined ? {} : { dr }),
    };
  });
  const tensoesV = [...new Set(circuitos.map((c) => c.tensaoV))];
  if (tensoesV.length === 0) {
    const tensao = numeroDeclarado(valores, CHAVES_TENSAO);
    if (tensao !== null) tensoesV.push(tensao);
  }
  const geralDoModulo = geralDosModulos(modulos);
  const geralDeclaradoA = numeroDeclarado(valores, CHAVES_GERAL);
  const geralCalculado = geralPelaCargaDoQuadro(p, quadroId, quadro);
  // O desenho só mostra peça que existe: o geral da montagem manda; sem módulo, vale o declarado; só sem nenhum dos
  // dois aparece o calculado, marcado como sugestão. O aviso compara o montado com a carga sem trocar o desenho.
  const disjuntorGeralSugerido = geralDoModulo === null && geralDeclaradoA === null && geralCalculado !== null;
  const geralA = geralDoModulo ?? geralDeclaradoA ?? (disjuntorGeralSugerido ? geralCalculado : null);
  const avisos: string[] = [];
  if (geralDoModulo !== null && geralCalculado !== null && geralCalculado > 0 && geralDoModulo > geralCalculado * (1 + FOLGA_AVISO_GERAL) + 1e-9) {
    avisos.push(`O disjuntor geral montado de ${geralDoModulo} A está muito acima do calculado pela carga do quadro (${geralCalculado} A).`);
  }
  const drModulo = drModulos[0];
  const dpsModulo = modulos.find((m) => m.tipo === 'DPS');
  const dr = drModulo !== undefined || declarado(valores, CHAVES_DR);
  const dps = dpsModulo !== undefined || declarado(valores, CHAVES_DPS);
  const drCorrenteA = correnteDoModulo(drModulo) ?? numeroPositivoDeclarado(valores, CHAVES_DR_CORRENTE);
  const drSensibilidadeMa = dr
    ? numeroDoModulo(drModulo, ['sensibilidadeMa', 'sensibilidade', 'sensibilidade_mA']) ?? numeroPositivoDeclarado(valores, CHAVES_DR_SENSIBILIDADE) ?? 30
    : null;
  const dpsCorrenteA = correnteDoModulo(dpsModulo) ?? numeroPositivoDeclarado(valores, CHAVES_DPS_CORRENTE);
  const dpsCapacidadeInterrupcaoKa = numeroDoModulo(dpsModulo, ['capacidadeInterrupcaoKa', 'capacidadeKa', 'capacidadeInterrupcao', 'grandezaKa'])
    ?? numeroPositivoDeclarado(valores, CHAVES_DPS_CAPACIDADE);
  const temGeralReal = geralDoModulo !== null || geralDeclaradoA !== null;
  const temDadosAlimentacao = modulos.length > 0 || temGeralReal;
  const correnteGeral = Math.max(
    16,
    geralA ?? 0,
    ...modulos.map((m) => (typeof m.corrente === 'number' && Number.isFinite(m.corrente) && m.corrente > 0 ? m.corrente : 0)),
  );
  const secaoDeclarada = numeroPositivoDeclarado(valores, CHAVES_SECAO_ALIMENTACAO);
  const secaoMm2 = secaoDeclarada ?? secaoDaFiacaoDoQuadro(valores, quadroId, p) ?? (temDadosAlimentacao ? secaoSugeridaPorCorrenteA(correnteGeral) : null);
  return {
    quadroId,
    nome: quadro.nome,
    posicoes: quadro.posicoes,
    alimentacao: {
      tensoesV,
      disjuntorGeralA: geralA,
      disjuntorGeralSugerido,
      avisos,
      dr,
      dps,
      secaoMm2,
      drCorrenteA,
      drSensibilidadeMa,
      dpsCorrenteA,
      dpsCapacidadeInterrupcaoKa,
    },
    circuitos,
    totalVA: quadro.totalVA,
  };
}
