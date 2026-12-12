import { isComponent, type Component, type DominioLigacao, type Id, type Project } from '@hestia/model';
import { diagnosticarRede, type Diagnostico } from './diagnosticoRede.ts';
import { classeDe, type Classe } from './movimentoLigadoRede.ts';

/*
 * MODO DE EDIÇÃO DO SISTEMA: leitura pura de uma rede gravada em `Project.sistemasMep`. Um componente pertence ao sistema quando
 * alguma conexão dele aponta para o sistema (`Component.ligacoes[].sistemaId`, simétrico). As funções não alteram o projeto e não
 * lançam; servem ao destaque da vista, ao menu de contexto e ao resumo mostrado no "Concluir".
 */

/** Sistema a que um componente pertence, com o nome que o navegador mostra. */
export interface SistemaDoComponente {
  id: Id;
  nome: string;
  dominio: DominioLigacao;
}

/** Contagem de peças de um mesmo tipo (família) dentro do sistema. */
export interface TipoDoSistema {
  nome: string;
  classe: Classe;
  quantidade: number;
}

/** Resumo do sistema mostrado ao sair do modo de edição. */
export interface ResumoSistema {
  sistemaId: Id;
  nome: string;
  dominio: DominioLigacao | undefined;
  /** Componentes que participam do sistema (tubos, conexões e aparelhos). */
  pecas: number;
  /** Ligações entre dois componentes do sistema, contadas uma vez. */
  conexoes: number;
  /** Peças agrupadas por tipo (família), na ordem tubo, conexão, aparelho e depois por nome. */
  porTipo: TipoDoSistema[];
  /** Ligações abertas sem tampão (cada porta aberta conta uma). */
  pontasAbertas: number;
  /** As ligações abertas, para o resumo levar a cada uma com "Ir para". */
  pontas: Diagnostico[];
  /** Diagnósticos da rede nos elementos do sistema, sem as pontas abertas (que têm contagem própria). */
  problemas: Diagnostico[];
}

const ORDEM_CLASSE: readonly Classe[] = ['tubo', 'peca', 'terminal'];
const COLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

const MEMBROS_POR_PROJETO = new WeakMap<Project, Map<Id, ReadonlySet<Id>>>();

/**
 * Componentes do sistema `sistemaId` (conjunto somente leitura, guardado por projeto). Um aparelho que serve dois sistemas entra
 * nos dois: o que decide é a conexão, não a família.
 */
export function membrosDoSistema(p: Project, sistemaId: Id): ReadonlySet<Id> {
  let porSistema = MEMBROS_POR_PROJETO.get(p);
  if (!porSistema) {
    porSistema = new Map();
    MEMBROS_POR_PROJETO.set(p, porSistema);
  }
  const guardado = porSistema.get(sistemaId);
  if (guardado) return guardado;
  const membros = new Set<Id>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e)) continue;
    if (Object.values(e.ligacoes ?? {}).some((cx) => cx.sistemaId === sistemaId)) membros.add(e.id);
  }
  porSistema.set(sistemaId, membros);
  return membros;
}

/** Sistemas de um componente, na ordem das conexões e sem repetir (para o menu "Editar sistema"). */
export function sistemasDoComponente(p: Project, c: Component): SistemaDoComponente[] {
  const vistos = new Set<Id>();
  const out: SistemaDoComponente[] = [];
  for (const cx of Object.values(c.ligacoes ?? {})) {
    const id = cx.sistemaId;
    if (id === undefined || vistos.has(id)) continue;
    const sis = p.sistemasMep?.[id];
    if (!sis) continue;
    vistos.add(id);
    out.push({ id, nome: sis.nome, dominio: sis.dominio });
  }
  return out;
}

/** Componente ligado a algum sistema (o primeiro em ordem de conexão), ou `undefined`. */
export function sistemaPrincipalDoComponente(p: Project, c: Component): Id | undefined {
  return sistemasDoComponente(p, c)[0]?.id;
}

/** Chave canônica de uma ligação entre duas pontas, para contar cada conexão uma vez. */
function chaveDaConexao(id: Id, ligacaoId: string, outroId: Id, outraLigacaoId: string): string {
  const a = `${id}\n${ligacaoId}`;
  const b = `${outroId}\n${outraLigacaoId}`;
  return a < b ? `${a}\n${b}` : `${b}\n${a}`;
}

/** Resumo do sistema: peças e conexões por tipo, pontas abertas e problemas da rede. */
export function resumoDoSistema(p: Project, sistemaId: Id): ResumoSistema {
  const membros = membrosDoSistema(p, sistemaId);
  const sistemas = p.sistemasMep?.[sistemaId];
  const conexoes = new Set<string>();
  const porTipo = new Map<string, TipoDoSistema>();
  for (const id of membros) {
    const c = p.elements[id];
    if (!isComponent(c)) continue;
    const familia = p.componentFamilies?.[c.familyId];
    const nome = familia?.nome ?? c.familyId;
    const classe = classeDe(p, c);
    const chave = `${classe}\n${nome}`;
    const atual = porTipo.get(chave);
    if (atual) atual.quantidade += 1;
    else porTipo.set(chave, { nome, classe, quantidade: 1 });
    for (const [ligacaoId, cx] of Object.entries(c.ligacoes ?? {})) {
      if (cx.sistemaId !== sistemaId || !membros.has(cx.componenteId)) continue;
      conexoes.add(chaveDaConexao(id, ligacaoId, cx.componenteId, cx.ligacaoId));
    }
  }
  const diagnosticos = diagnosticarRede(p).filter((d) => membros.has(d.elementId));
  const pontas = diagnosticos.filter((d) => d.codigo === 'ligacao_aberta');
  const problemas = diagnosticos.filter((d) => d.codigo !== 'ligacao_aberta');
  const tipos = [...porTipo.values()].sort((a, b) => {
    const ca = ORDEM_CLASSE.indexOf(a.classe);
    const cb = ORDEM_CLASSE.indexOf(b.classe);
    return ca !== cb ? ca - cb : COLATOR.compare(a.nome, b.nome);
  });
  const resumo: ResumoSistema = {
    sistemaId,
    nome: sistemas?.nome ?? sistemaId,
    dominio: sistemas?.dominio,
    pecas: membros.size,
    conexoes: conexoes.size,
    porTipo: tipos,
    pontasAbertas: pontas.length,
    pontas,
    problemas,
  };
  return resumo;
}
