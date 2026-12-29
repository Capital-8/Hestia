import { tentar, type Env } from './familia/expressao.ts';
import type { Familia, Valor } from './familia/tipos.ts';
import type { Ligacao } from './familia/tiposLigacao.ts';
import { conexoesIssue, type SistemaMep } from './sistemasMep.ts';
import type { Component, Id, Project } from './types.ts';

/*
 * Comandos das redes de MEP no projeto (ADR 0061, CONTRATO.md §3 e §7): conectar e desconectar ligações de instâncias e
 * renomear sistemas. A conexão é SIMÉTRICA (gravada nos dois lados) e todo comando valida antes de gravar (lança `Error` em
 * português; o histórico trabalha sobre rascunho, então o projeto fica como estava). Desfazer, refazer e colaboração vêm
 * dos patches do histórico, como nos demais comandos. A compatibilidade completa das ligações é da ficha C4.
 */

export type MepCommand =
  /**
   * Conecta `ligacaoA` da instância `a` (a arrastada) com `ligacaoB` da instância `b` (o alvo). Cria o sistema do domínio se
   * faltar, funde sistemas diferentes (o de `a` vira o de `b`) e propaga a bitola (`propagaParametro`). `sistemaId` opcional
   * dá o id do sistema novo (o padrão é derivado do projeto).
   */
  | { type: 'connectComponents'; a: Id; ligacaoA: string; b: Id; ligacaoB: string; sistemaId?: Id }
  /** Desfaz a conexão da ligação nos DOIS lados. */
  | { type: 'disconnectComponents'; a: Id; ligacaoA: string }
  /**
   * Põe (`incluir`) ou tira (`incluir: false`) as conexões das instâncias `ids` do sistema `sistemaId`. Não mexe na geometria:
   * a conexão continua ligada, mas passa a pertencer (ou deixa de pertencer) ao sistema lógico. Ao incluir, todos os domínios das
   * portas precisam ser o do sistema; sistemas que ficaram sem conexão são apagados.
   */
  | { type: 'setSistemaDasConexoes'; sistemaId: Id; ids: readonly Id[]; incluir: boolean }
  | { type: 'renameMepSystem'; id: Id; nome: string };

const LIMITE_PASSADAS = 16;

function instancia(p: Project, id: Id): Component {
  const e = p.elements[id];
  if (e?.kind !== 'component') throw new Error('Componente inexistente: ' + id);
  return e;
}

function ligacaoDa(p: Project, c: Component, ligacaoId: string): Ligacao {
  const l = p.componentFamilies?.[c.familyId]?.ligacoes?.find((x) => x.id === ligacaoId);
  if (!l) throw new Error(`A ligação "${ligacaoId}" não existe na família do componente ${c.id}.`);
  return l;
}

/** Sistema a que a instância já pertence pelas portas do domínio da conexão nova (ignora portas de outros domínios, como a água fria num vaso que também tem esgoto), ou `undefined`. */
function sistemaDaInstancia(p: Project, c: Component, dominios: readonly string[]): Id | undefined {
  const fam = p.componentFamilies?.[c.familyId];
  for (const [portaId, cx] of Object.entries(c.ligacoes ?? {})) {
    if (cx.sistemaId === undefined) continue;
    const porta = fam?.ligacoes?.find((l) => l.id === portaId);
    // Porta de domínio diferente da conexão nova não define o sistema dela.
    if (porta !== undefined && !dominios.includes(porta.dominio)) continue;
    return cx.sistemaId;
  }
  return undefined;
}

function novoIdSistema(p: Project, pedido?: Id): Id {
  const existentes = p.sistemasMep ?? {};
  if (pedido !== undefined) {
    if (!pedido.trim()) throw new Error('O id do sistema não pode ser vazio.');
    if (existentes[pedido]) throw new Error('Já existe um sistema com este id: ' + pedido);
    return pedido;
  }
  let n = Object.keys(existentes).length + 1;
  while (existentes['sis_' + n]) n++;
  return 'sis_' + n;
}

/** Valores efetivos da instância (mm): padrão do parâmetro, depois o tipo, depois a instância; fórmulas em passadas limitadas. */
function ambienteDa(f: Familia, c: Component): Env {
  const tipo = f.tipos.find((t) => t.id === c.typeId);
  const env: Record<string, Valor> = {};
  for (const par of f.parametros) env[par.id] = c.values?.[par.id] ?? tipo?.valores[par.id] ?? par.padrao;
  const passadas = Math.min(f.parametros.length, LIMITE_PASSADAS);
  for (let i = 0; i < passadas; i++) {
    for (const par of f.parametros) {
      if (par.formula === undefined) continue;
      const r = tentar(par.formula, env);
      if (r.ok) env[par.id] = r.valor;
    }
  }
  return env;
}

/** Diâmetro (mm) da ligação redonda de `c`, ou `undefined` (seção retangular ou fórmula inválida). */
function diametroMm(p: Project, c: Component, l: Ligacao): number | undefined {
  const f = p.componentFamilies?.[c.familyId];
  if (!f || l.secao !== 'redonda' || l.diametro === undefined) return undefined;
  const r = tentar(l.diametro, ambienteDa(f, c));
  return r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor) && r.valor > 0 ? Math.round(r.valor) : undefined;
}

/** Aplica `propagaParametro`: o parâmetro de `c` recebe o diâmetro (mm) da outra ponta, se for parâmetro de instância numérico. */
function propagar(p: Project, c: Component, l: Ligacao, diametro: number | undefined): void {
  if (l.propagaParametro === undefined || diametro === undefined) return;
  const par = p.componentFamilies?.[c.familyId]?.parametros.find((x) => x.id === l.propagaParametro);
  if (!par || par.escopo !== 'instancia' || par.formula !== undefined) return;
  c.values = { ...(c.values ?? {}), [par.id]: diametro };
}

/** Remove da lista de sistemas os `candidatos` que ficaram sem nenhuma conexão. */
function limparSistemasVazios(p: Project, candidatos: Iterable<Id | undefined>): void {
  const sistemas = p.sistemasMep;
  if (!sistemas) return;
  const faltam = new Set<Id>();
  for (const id of candidatos) if (id !== undefined && sistemas[id] !== undefined) faltam.add(id);
  if (faltam.size === 0) return;
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || !e.ligacoes) continue;
    for (const cx of Object.values(e.ligacoes)) {
      if (cx.sistemaId !== undefined && faltam.delete(cx.sistemaId) && faltam.size === 0) return;
    }
  }
  for (const id of faltam) delete sistemas[id];
}

/** Reaponta toda conexão do sistema `de` para o sistema `para` e apaga `de`. */
function fundirSistemas(p: Project, de: Id, para: Id): void {
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || !e.ligacoes) continue;
    for (const cx of Object.values(e.ligacoes)) if (cx.sistemaId === de) cx.sistemaId = para;
  }
  if (p.sistemasMep) delete p.sistemasMep[de];
}

function conectar(p: Project, c: Extract<MepCommand, { type: 'connectComponents' }>): void {
  if (c.a === c.b) throw new Error('Um componente não pode se conectar a si mesmo.');
  const a = instancia(p, c.a);
  const b = instancia(p, c.b);
  const la = ligacaoDa(p, a, c.ligacaoA);
  const lb = ligacaoDa(p, b, c.ligacaoB);
  if (a.ligacoes?.[c.ligacaoA]) throw new Error(`A ligação "${c.ligacaoA}" do componente ${a.id} já está conectada.`);
  if (b.ligacoes?.[c.ligacaoB]) throw new Error(`A ligação "${c.ligacaoB}" do componente ${b.id} já está conectada.`);
  // Mesmo sistema/domínio: tubos de domínios diferentes nunca se unem, mesmo antes de existir um sistema no projeto; `aceita` nos
  // dois lados é a única exceção explícita das famílias MEP antigas.
  const famA = p.componentFamilies?.[a.familyId];
  const famB = p.componentFamilies?.[b.familyId];
  const ehTubo = (f: Familia | undefined): boolean =>
    f !== undefined && (f.categoria === 'tubulacao' || f.categoria === 'eletroduto' || (f.corpos?.some((corpo) => corpo.papel === 'tubo') ?? false));
  const aceitaCruzado = (la.aceita ?? []).includes(lb.dominio) && (lb.aceita ?? []).includes(la.dominio);
  if ((ehTubo(famA) || ehTubo(famB)) && la.dominio !== lb.dominio && !aceitaCruzado) {
    throw new Error('Não é possível fundir sistemas de domínios diferentes.');
  }

  // Sistema: o de `a` vira o de `b` quando diferem; sem nenhum, nasce um do domínio da ligação de `a`. Num aparelho que
  // serve dois sistemas (água fria e esgoto, por exemplo), só conta o sistema do domínio desta conexão.
  const dominiosConexao = la.dominio === lb.dominio ? [la.dominio] : [la.dominio, lb.dominio];
  const sa = sistemaDaInstancia(p, a, dominiosConexao);
  const sb = sistemaDaInstancia(p, b, dominiosConexao);
  const sistemas = { ...(p.sistemasMep ?? {}) };
  if (sa !== undefined && !sistemas[sa]) throw new Error('Sistema de MEP inexistente: ' + sa);
  if (sb !== undefined && !sistemas[sb]) throw new Error('Sistema de MEP inexistente: ' + sb);
  const dominio = sistemas[sa ?? sb ?? '']?.dominio ?? la.dominio;
  if (sa !== undefined && sb !== undefined && sistemas[sa]?.dominio !== sistemas[sb]?.dominio) {
    throw new Error('Não é possível fundir sistemas de domínios diferentes.');
  }
  p.sistemasMep = sistemas;
  let alvo = sb ?? sa;
  if (alvo === undefined) {
    alvo = novoIdSistema(p, c.sistemaId);
    const novo: SistemaMep = { id: alvo, nome: la.sistema?.trim() || lb.sistema?.trim() || 'Sistema ' + dominio, dominio };
    p.sistemasMep[alvo] = novo;
  } else if (sa !== undefined && sb !== undefined && sa !== sb) {
    fundirSistemas(p, sa, sb);
  }

  // Propagação de bitola, calculada antes de qualquer gravação (as duas pontas leem os valores de antes). Só resolve o
  // diâmetro de uma ponta quando a ligação da outra efetivamente propaga parâmetro: sem `propagaParametro` o valor não é lido.
  const da = lb.propagaParametro !== undefined ? diametroMm(p, a, la) : undefined;
  const db = la.propagaParametro !== undefined ? diametroMm(p, b, lb) : undefined;

  a.ligacoes = { ...(a.ligacoes ?? {}), [c.ligacaoA]: { componenteId: b.id, ligacaoId: c.ligacaoB, sistemaId: alvo } };
  b.ligacoes = { ...(b.ligacoes ?? {}), [c.ligacaoB]: { componenteId: a.id, ligacaoId: c.ligacaoA, sistemaId: alvo } };
  // `a` ou `b` podem ter sido tocados pelo reapontamento: os objetos em `elements` são os mesmos, então não há cópia velha.
  propagar(p, a, la, db);
  propagar(p, b, lb, da);

  for (const x of [a, b]) {
    const issue = conexoesIssue(p, x);
    if (issue) throw new Error(issue);
  }
}

function desconectar(p: Project, c: Extract<MepCommand, { type: 'disconnectComponents' }>): void {
  const a = instancia(p, c.a);
  const cx = a.ligacoes?.[c.ligacaoA];
  if (!cx) throw new Error(`A ligação "${c.ligacaoA}" do componente ${a.id} não está conectada.`);
  const b = p.elements[cx.componenteId];
  tirarConexao(a, c.ligacaoA);
  if (b?.kind === 'component' && b.ligacoes?.[cx.ligacaoId]?.componenteId === a.id) tirarConexao(b, cx.ligacaoId);
  limparSistemasVazios(p, [cx.sistemaId]);
}

function setSistemaDasConexoes(p: Project, c: Extract<MepCommand, { type: 'setSistemaDasConexoes' }>): void {
  const sistema = p.sistemasMep?.[c.sistemaId];
  if (!sistema) throw new Error('Sistema de MEP inexistente: ' + c.sistemaId);
  const ids = [...new Set(c.ids)];
  for (const id of ids) instancia(p, id);
  // Incluir só vale para portas do mesmo domínio do sistema; misturar água e esgoto na mesma rede deixaria a conexão inválida.
  if (c.incluir) {
    for (const id of ids) {
      const a = instancia(p, id);
      for (const ligacaoId of Object.keys(a.ligacoes ?? {})) {
        if (ligacaoDa(p, a, ligacaoId).dominio !== sistema.dominio) {
          throw new Error(`A porta "${ligacaoId}" do componente ${a.id} não é do domínio do sistema ${sistema.nome}.`);
        }
      }
    }
  }
  const antigos = new Set<Id>();
  for (const id of ids) {
    const a = instancia(p, id);
    for (const cx of Object.values(a.ligacoes ?? {})) {
      if (!c.incluir && cx.sistemaId !== c.sistemaId) continue;
      if (cx.sistemaId !== undefined) antigos.add(cx.sistemaId);
      if (c.incluir) cx.sistemaId = c.sistemaId;
      else delete cx.sistemaId;
      const outro = p.elements[cx.componenteId];
      if (outro?.kind !== 'component' || outro.ligacoes?.[cx.ligacaoId]?.componenteId !== a.id) continue;
      const volta = outro.ligacoes[cx.ligacaoId];
      if (!volta) continue;
      if (c.incluir) volta.sistemaId = c.sistemaId;
      else delete volta.sistemaId;
    }
  }
  limparSistemasVazios(p, antigos);
}

function tirarConexao(c: Component, ligacaoId: string): void {
  if (!c.ligacoes) return;
  const { [ligacaoId]: _tirada, ...resto } = c.ligacoes;
  void _tirada;
  if (Object.keys(resto).length === 0) delete c.ligacoes;
  else c.ligacoes = resto;
}

/**
 * Excluir instâncias desconecta as vizinhas na mesma operação (um só passo de desfazer): toda conexão que aponta para uma
 * instância excluída sai da vizinha, e os sistemas que ficaram vazios saem do projeto. Chamado por `removerMembrosExcluidos`.
 */
export function desconectarExcluidas(p: Project, excluidos: ReadonlySet<Id>): void {
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || !e.ligacoes) continue;
    for (const [ligacaoId, cx] of Object.entries(e.ligacoes)) {
      if (!excluidos.has(cx.componenteId)) continue;
      tirarConexao(e, ligacaoId);
    }
  }
  // As pontas excluídas já saíram do projeto: qualquer sistema sem conexão restante é resto delas.
  if (p.sistemasMep) limparSistemasVazios(p, Object.keys(p.sistemasMep));
}

export function applyMepCommand(p: Project, c: MepCommand): void {
  switch (c.type) {
    case 'connectComponents':
      conectar(p, c);
      break;
    case 'disconnectComponents':
      desconectar(p, c);
      break;
    case 'setSistemaDasConexoes':
      setSistemaDasConexoes(p, c);
      break;
    case 'renameMepSystem': {
      const s = p.sistemasMep?.[c.id];
      if (!s) throw new Error('Sistema de MEP inexistente: ' + c.id);
      const nome = c.nome.trim();
      if (!nome) throw new Error('O sistema precisa de um nome.');
      s.nome = nome;
      break;
    }
  }
}

export function mepCommandLabel(c: MepCommand): string {
  switch (c.type) {
    case 'connectComponents': return 'Conectar ligações';
    case 'disconnectComponents': return 'Desconectar ligações';
    case 'setSistemaDasConexoes': return c.incluir ? 'Pôr peças no sistema' : 'Tirar peças do sistema';
    case 'renameMepSystem': return 'Renomear sistema';
  }
}
