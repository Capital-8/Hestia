import { isComponent, projetoParaEnsaio, ProjectStore, type Command, type Component, type Id, type Project } from '@hestia/model';
import { diagnosticarRede, type Diagnostico } from './diagnosticoRede.ts';

/*
 * Tipos e utilitários da correção guiada dos avisos da Verificar rede (fase 4, ficha F10). Tudo puro: o plano é uma lista de comandos
 * do modelo (uma transação = um passo de desfazer) com a descrição legível; quem grava é a camada de ferramentas, depois do ensaio.
 */

/** Correção planejada. `automatico` = entra no 'Corrigir tudo que for seguro' (só ajusta posição, bitola ou ligação sem perder peça). */
export interface PlanoCorrecao {
  descricao: string;
  comandos: Command[];
  alertas: string[];
  automatico: boolean;
}

/** Sem correção: `motivo` em português; `tracar` = o botão vira 'Traçar eletroduto daqui' (origem na porta livre do dispositivo). */
export type ResultadoCorrecao = { ok: true; plano: PlanoCorrecao } | { ok: false; motivo: string; tracar?: { componentId: Id; ligacaoId: string } };

export const semCorrecao = (motivo: string, tracar?: { componentId: Id; ligacaoId: string }): ResultadoCorrecao => ({ ok: false, motivo, ...(tracar ? { tracar } : {}) });
export const comPlano = (descricao: string, comandos: Command[], alertas: string[] = [], automatico = true): ResultadoCorrecao => ({ ok: true, plano: { descricao, comandos, alertas, automatico } });

export const componenteDe = (p: Project, id: Id | undefined): Component | undefined => {
  const e = id === undefined ? undefined : p.elements[id];
  return isComponent(e) ? e : undefined;
};

/** Id novo e determinístico (`base`, `base_2`...) que não existe no projeto. */
export function idLivre(p: Project, base: string, usados: Set<Id> = new Set()): Id {
  let id = base;
  for (let i = 2; p.elements[id] !== undefined || usados.has(id); i++) id = `${base}_${i}`;
  usados.add(id);
  return id;
}

/** Projeto depois dos `comandos`, ou `null` se algum comando é recusado (nunca lança). */
export function simular(p: Project, comandos: readonly Command[]): Project | null {
  const store = new ProjectStore(projetoParaEnsaio(p));
  try {
    for (const c of comandos) store.exec(c);
    return store.project;
  } catch {
    return null;
  }
}

const COMANDOS_LOCAIS = new Set(['addComponent', 'updateComponent', 'deleteElements', 'connectComponents', 'disconnectComponents', 'upsertFamily', 'moveCircuitoEletrico']);

function coletarSementes(comandos: readonly Command[], alvo: Diagnostico): Set<Id> | null {
  const sementes = new Set<Id>([alvo.elementId]);
  if (alvo.outroId) sementes.add(alvo.outroId);
  for (const cmd of comandos) {
    if (!COMANDOS_LOCAIS.has(cmd.type)) return null;
    if (cmd.type === 'addComponent') {
      sementes.add(cmd.component.id);
      for (const cx of Object.values(cmd.component.ligacoes ?? {})) sementes.add(cx.componenteId);
    } else if (cmd.type === 'updateComponent') {
      sementes.add(cmd.id);
    } else if (cmd.type === 'deleteElements') {
      for (const id of cmd.ids) sementes.add(id);
    } else if (cmd.type === 'connectComponents' || cmd.type === 'disconnectComponents') {
      sementes.add(cmd.a);
      if (cmd.type === 'connectComponents') sementes.add(cmd.b);
    }
  }
  return sementes;
}

/** Subprojeto local (2 saltos nas ligações) para validar alterações locais sem re-varrer projetos de milhares de peças. */
function subProjetoLocal(p: Project, comandos: readonly Command[], alvo: Diagnostico): Project {
  const fronteira = coletarSementes(comandos, alvo);
  if (!fronteira) return p;
  const incluidos = new Set<Id>(fronteira);
  let camada = [...fronteira];
  for (let salto = 0; salto < 2 && camada.length > 0; salto++) {
    const prox: Id[] = [];
    for (const id of camada) {
      const el = p.elements[id];
      if (!isComponent(el)) continue;
      for (const cx of Object.values(el.ligacoes ?? {})) {
        if (!incluidos.has(cx.componenteId) && p.elements[cx.componenteId]) {
          incluidos.add(cx.componenteId);
          prox.push(cx.componenteId);
        }
      }
    }
    camada = prox;
  }
  const elements: Project['elements'] = {};
  for (const id of incluidos) {
    const el = p.elements[id];
    if (el) elements[id] = el;
  }
  return { ...p, elements, circuitosEletricos: {} };
}

/** Códigos que contam como defeito de conexão ao conferir que a correção não piorou a rede. */
const DEFEITOS = new Set(['conexao_afastada', 'incompativel', 'conexoes_coladas', 'curvatura_fechada', 'conexao_invalida']);
const chave = (d: Diagnostico): string => `${d.codigo}|${d.elementId}|${d.ligacaoId ?? ''}|${d.outroId ?? ''}`;

/**
 * Confere (projeto descartável local) que os comandos valem: aplicam, o aviso `alvo` some e nenhum defeito de conexão novo aparece. `null` =
 * vale; senão o motivo. A ponta aberta que uma ligação desfeita deixa não conta (o plano avisa).
 */
export function conferirCorrecao(p: Project, comandos: readonly Command[], alvo: Diagnostico): string | null {
  const base = subProjetoLocal(p, comandos, alvo);
  const depois = simular(base, comandos);
  if (!depois) return 'os comandos da correção foram recusados pelo modelo';
  const velhos = new Set(diagnosticarRede(base).filter((d) => DEFEITOS.has(d.codigo)).map(chave));
  const novos = diagnosticarRede(depois);
  if (novos.some((d) => chave(d) === chave(alvo))) return 'o aviso continuaria depois da correção';
  const pior = novos.find((d) => DEFEITOS.has(d.codigo) && !velhos.has(chave(d)));
  return pior ? `a rede ficaria com outro problema (${pior.codigo})` : null;
}
