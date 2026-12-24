import type { Familia } from './familia/tipos.ts';
import type { DominioLigacao } from './familia/tiposLigacao.ts';
import type { Component, Id, Project } from './types.ts';

/*
 * CONTRATO das REDES de MEP no projeto (ADR 0061 §D6, CONTRATO.md §7). Um sistema agrupa as ligações
 * conectadas de um mesmo domínio (ex.: "Esgoto primário"); a conexão entre duas instâncias é guardada na própria
 * instância (`Component.ligacoes`), nos dois lados (simétrica). Os comandos estão em `mepCommands.ts`.
 */

export interface SistemaMep {
  id: Id;
  nome: string;
  dominio: DominioLigacao;
  /** Cor de exibição (#rrggbb); ausente = a do domínio. */
  cor?: string;
}

/** Conexão de uma ligação desta instância com a ligação de outra. */
export interface ConexaoComponente {
  componenteId: Id;
  ligacaoId: string;
  sistemaId?: Id;
}

/** Instância com o necessário para checar as conexões (o `Component` inteiro serve). */
interface InstanciaLigavel {
  id: Id;
  familyId: string;
  ligacoes?: Record<string, ConexaoComponente>;
}

const temLigacao = (p: Pick<Project, 'componentFamilies'>, familyId: string, ligacaoId: string): boolean =>
  p.componentFamilies?.[familyId]?.ligacoes?.some((l) => l.id === ligacaoId) ?? false;

/**
 * Motivo (em português) pelo qual as conexões da instância são inválidas, ou `null`. Checagem MÍNIMA (ficha C3): a conexão aponta
 * para uma instância e uma ligação que existem, é recíproca e o sistema existe. A compatibilidade (domínio, seção, direção) é da C4.
 */
export function conexoesIssue(p: Project, c: InstanciaLigavel): string | null {
  for (const [ligacaoId, cx] of Object.entries(c.ligacoes ?? {})) {
    if (!temLigacao(p, c.familyId, ligacaoId)) return `A ligação "${ligacaoId}" não existe na família do componente.`;
    if (cx.componenteId === c.id) return 'Um componente não pode se conectar a si mesmo.';
    const outro = p.elements[cx.componenteId];
    if (outro?.kind !== 'component') return `Conexão aponta para um componente que não existe: ${cx.componenteId}.`;
    if (!temLigacao(p, outro.familyId, cx.ligacaoId)) return `A ligação "${cx.ligacaoId}" não existe na família do componente conectado.`;
    const volta = outro.ligacoes?.[cx.ligacaoId];
    if (volta?.componenteId !== c.id || volta.ligacaoId !== ligacaoId) return 'A conexão não é recíproca: a outra ponta não aponta de volta.';
    if (cx.sistemaId !== undefined && !p.sistemasMep?.[cx.sistemaId]) return `Sistema de MEP inexistente: ${cx.sistemaId}.`;
    if (cx.sistemaId !== volta.sistemaId) return 'As duas pontas da conexão estão em sistemas diferentes.';
  }
  return null;
}

const TOLERANCIA_DN_MM = 0.5;

const ehFamiliaDeTubo = (f: Familia | undefined): boolean => f !== undefined && (f.categoria === 'tubulacao' || f.categoria === 'eletroduto');

/** Redução (DN e DN2): cada ponta tem o seu diâmetro, então o nominal não serve para conferir a porta ligada. */
const temDoisDiametros = (f: Familia): boolean => f.parametros.some((q) => q.id === 'DN2');

/** DN nominal (mm) da instância: valor próprio, depois o tipo (padrão quando não há tipo), depois o padrão do parâmetro. */
function dnNominal(p: Project, c: Pick<Component, 'familyId' | 'typeId' | 'values'>): number | null {
  const proprio = c.values?.DN;
  if (typeof proprio === 'number' && Number.isFinite(proprio)) return proprio;
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia) return null;
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  const dn = tipo?.valores.DN;
  if (typeof dn === 'number') return dn;
  const padrao = familia.parametros.find((q) => q.id === 'DN')?.padrao;
  return typeof padrao === 'number' ? padrao : null;
}

/** DN (mm) que o TIPO selecionado declara; `null` sem tipo explícito ou sem `DN` no tipo. */
function dnDoTipoSelecionado(p: Project, c: Pick<Component, 'familyId' | 'typeId'>): number | null {
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia || c.typeId === null) return null;
  const dn = familia.tipos.find((t) => t.id === c.typeId)?.valores.DN;
  return typeof dn === 'number' ? dn : null;
}

/** DN (mm) da porta ligada: tubo pelo DN da instância; aparelho/caixa/terminal pelo próprio DN ou pelo diâmetro literal da porta. */
function dnDaPortaConectada(p: Project, outro: Pick<Component, 'familyId' | 'typeId' | 'values'>, ligacaoId: string): number | null {
  const familia = p.componentFamilies?.[outro.familyId];
  if (!familia || temDoisDiametros(familia)) return null;
  if (ehFamiliaDeTubo(familia)) return dnNominal(p, outro);
  // Peça de conexão pode ter DN e DN2 (redução); comparar nominal ali daria falso positivo.
  if (familia.categoria === 'conexao_tubo') return null;
  // Porta com diâmetro literal (entrada de ralo ou caixa): vale a medida da porta, não o DN da instância.
  const texto = familia.ligacoes?.find((l) => l.id === ligacaoId)?.diametro?.trim();
  const literal = texto ? Number(texto) : NaN;
  return Number.isFinite(literal) ? literal : dnNominal(p, outro);
}

const nomeDoComponente = (c: { id: Id; mark?: string }): string => (c.mark ? `"${c.mark}" (${c.id})` : `"${c.id}"`);

/**
 * Problemas de conexão e de DN do projeto inteiro (para a verificação do modelo): um por instância com defeito. O DN incoerente
 * aparece tanto quando o valor próprio do tubo diverge do tipo escolhido quanto quando o tubo e a porta ligada estão em DNs diferentes
 * (o que deixaria o desenho com a boca trocada, sem redução).
 */
export function problemasDeConexoes(p: Project): { elementId: Id; mensagem: string }[] {
  const out: { elementId: Id; mensagem: string }[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    const mensagem = conexoesIssue(p, e);
    if (mensagem) out.push({ elementId: e.id, mensagem });

    const familia = p.componentFamilies?.[e.familyId];
    if (!ehFamiliaDeTubo(familia)) continue;
    const proprio = e.values?.DN;
    const tipo = dnDoTipoSelecionado(p, e);
    if (typeof proprio === 'number' && tipo !== null && Math.abs(proprio - tipo) > TOLERANCIA_DN_MM) {
      out.push({
        elementId: e.id,
        mensagem: `DN incoerente: o tubo ${nomeDoComponente(e)} está em DN ${proprio} mm, mas o tipo selecionado é DN ${tipo} mm.`,
      });
    }
    const dnTubo = dnNominal(p, e);
    if (dnTubo === null || temDoisDiametros(familia!)) continue;
    for (const [ligacaoId, cx] of Object.entries(e.ligacoes ?? {})) {
      const outro = p.elements[cx.componenteId];
      if (outro?.kind !== 'component') continue;
      const familiaOutro = p.componentFamilies?.[outro.familyId];
      if (!familiaOutro) continue;
      const canonica = `${e.id}\n${ligacaoId}` < `${outro.id}\n${cx.ligacaoId}`;
      if (ehFamiliaDeTubo(familiaOutro) && !canonica) continue;
      const dnPorta = dnDaPortaConectada(p, outro, cx.ligacaoId);
      if (dnPorta !== null && Math.abs(dnTubo - dnPorta) > TOLERANCIA_DN_MM) {
        out.push({
          elementId: e.id,
          mensagem: `DN incoerente: o tubo ${nomeDoComponente(e)} está em DN ${dnTubo} mm e a porta ligada em ${nomeDoComponente(outro)} está em DN ${dnPorta} mm.`,
        });
      }
    }
  }
  return out;
}
