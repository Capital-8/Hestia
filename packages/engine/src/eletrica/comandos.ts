import { newId, type Command, type ComandoEletrico, type Component, type Id, type Project, type TipoComandoEletrico } from '@hestia/model';
import { classeDoPonto } from './classeEletrica.ts';
import { caminhosDoQuadro } from './comprimentoCircuito.ts';

/*
 * Comandos de iluminação (ficha M56): o interruptor liga as luminárias. Um comando tem um interruptor principal e, no
 * paralelo (dois pontos de comando) e no intermediário (três ou mais), os `interruptoresExtras`. O tipo segue o número de
 * interruptores. Tudo aqui é puro: devolve motivos e comandos, e a interface decide quando gravar.
 */

export interface ResultadoComando {
  ok: boolean;
  motivo?: string;
  comandos: Command[];
  /** Id do comando criado ou alterado. */
  comandoId?: Id;
}

/** Tipo do comando pelo número de interruptores (1 simples, 2 paralelo, 3 ou mais intermediário). */
export function tipoPorQuantidade(interruptores: number): TipoComandoEletrico {
  return interruptores >= 3 ? 'intermediario' : interruptores === 2 ? 'paralelo' : 'simples';
}

/** Todos os interruptores do comando: o principal primeiro. */
export const interruptoresDoComando = (c: ComandoEletrico): Id[] => [c.interruptorId, ...(c.interruptoresExtras ?? [])];

const todos = (p: Project): ComandoEletrico[] => Object.values(p.comandosEletricos ?? {});

/** Comando que tem o interruptor (principal ou extra). */
export function comandoDoInterruptor(p: Project, interruptorId: Id): ComandoEletrico | null {
  return todos(p).find((c) => interruptoresDoComando(c).includes(interruptorId)) ?? null;
}

/** Comando que acende a luminária. */
export function comandoDaLuminaria(p: Project, luminariaId: Id): ComandoEletrico | null {
  return todos(p).find((c) => c.luminariaIds.includes(luminariaId)) ?? null;
}

function componenteDaClasse(p: Project, id: Id, classe: 'interruptor' | 'luminaria'): Component | null {
  const c = p.elements[id];
  if (c?.kind !== 'component') return null;
  return classeDoPonto(p, c) === classe ? c : null;
}

const recusa = (motivo: string): ResultadoComando => ({ ok: false, motivo, comandos: [] });

/**
 * Liga luminárias a um interruptor. Se o interruptor já comanda algo, as luminárias entram no comando dele; senão nasce um
 * comando simples. Uma luminária só tem um comando: a que já responde a outro interruptor é recusada.
 */
export function planejarLigarLuminarias(p: Project, interruptorId: Id, luminariaIds: readonly Id[], novoId: (prefixo: string) => Id = newId): ResultadoComando {
  if (!componenteDaClasse(p, interruptorId, 'interruptor')) return recusa('O primeiro clique precisa ser um interruptor.');
  const existente = comandoDoInterruptor(p, interruptorId);
  const novas: Id[] = [];
  for (const id of luminariaIds) {
    if (!componenteDaClasse(p, id, 'luminaria')) return recusa('Só luminárias podem ser comandadas por interruptor.');
    const dono = comandoDaLuminaria(p, id);
    if (dono && dono.id !== existente?.id) return recusa('Essa luminária já responde a outro interruptor.');
    if (!existente?.luminariaIds.includes(id) && !novas.includes(id)) novas.push(id);
  }
  if (novas.length === 0) return recusa('Nenhuma luminária nova para ligar.');
  if (existente) {
    return {
      ok: true,
      comandoId: existente.id,
      comandos: [{ type: 'updateComandoEletrico', id: existente.id, patch: { luminariaIds: [...existente.luminariaIds, ...novas] } }],
    };
  }
  const id = novoId('cmd');
  return {
    ok: true,
    comandoId: id,
    comandos: [{ type: 'addComandoEletrico', comando: { id, interruptorId, luminariaIds: novas, tipo: 'simples' } }],
  };
}

/**
 * Acrescenta um segundo (ou terceiro...) interruptor a um comando: paralelo com dois, intermediário com três ou mais.
 * O interruptor novo não pode já comandar outra coisa.
 */
export function planejarInterruptorExtra(p: Project, comandoId: Id, interruptorId: Id): ResultadoComando {
  const cmd = p.comandosEletricos?.[comandoId];
  if (!cmd) return recusa('Comando inexistente.');
  if (!componenteDaClasse(p, interruptorId, 'interruptor')) return recusa('Escolha um interruptor.');
  if (interruptoresDoComando(cmd).includes(interruptorId)) return recusa('Esse interruptor já faz parte do comando.');
  if (comandoDoInterruptor(p, interruptorId)) return recusa('Esse interruptor já comanda outras luminárias.');
  const extras = [...(cmd.interruptoresExtras ?? []), interruptorId];
  return {
    ok: true,
    comandoId,
    comandos: [{ type: 'updateComandoEletrico', id: comandoId, patch: { interruptoresExtras: extras, tipo: tipoPorQuantidade(extras.length + 1) } }],
  };
}

/** Tira uma luminária do comando; sem luminárias o comando é apagado. */
export function planejarSoltarLuminaria(p: Project, luminariaId: Id): ResultadoComando {
  const cmd = comandoDaLuminaria(p, luminariaId);
  if (!cmd) return recusa('Essa luminária não tem interruptor.');
  const resto = cmd.luminariaIds.filter((l) => l !== luminariaId);
  if (resto.length === 0) return { ok: true, comandoId: cmd.id, comandos: [{ type: 'removeComandoEletrico', id: cmd.id }] };
  return { ok: true, comandoId: cmd.id, comandos: [{ type: 'updateComandoEletrico', id: cmd.id, patch: { luminariaIds: resto } }] };
}

/** Apaga o comando inteiro do interruptor (principal ou extra). */
export function planejarApagarComandoDoInterruptor(p: Project, interruptorId: Id): ResultadoComando {
  const cmd = comandoDoInterruptor(p, interruptorId);
  if (!cmd) return recusa('Esse interruptor não comanda nada.');
  return { ok: true, comandoId: cmd.id, comandos: [{ type: 'removeComandoEletrico', id: cmd.id }] };
}

export interface LigacaoDeComando {
  comandoId: Id;
  tipo: TipoComandoEletrico;
  de: { x: number; y: number };
  para: { x: number; y: number };
  interruptorId: Id;
  luminariaId: Id;
}

/** Linhas interruptor → luminária de cada comando do pavimento, para o desenho (cada interruptor liga a cada luminária). */
export function ligacoesDeComando(p: Project, levelId: Id): LigacaoDeComando[] {
  const saida: LigacaoDeComando[] = [];
  for (const cmd of todos(p)) {
    for (const iid of interruptoresDoComando(cmd)) {
      const i = p.elements[iid];
      if (i?.kind !== 'component' || i.levelId !== levelId) continue;
      for (const lid of cmd.luminariaIds) {
        const l = p.elements[lid];
        if (l?.kind !== 'component' || l.levelId !== levelId) continue;
        saida.push({ comandoId: cmd.id, tipo: cmd.tipo, de: { x: i.x, y: i.y }, para: { x: l.x, y: l.y }, interruptorId: iid, luminariaId: lid });
      }
    }
  }
  return saida;
}

/** Resumo para o painel: o interruptor tem comando e quantas luminárias ele acende. */
export function resumoDoComando(c: ComandoEletrico): { tipo: TipoComandoEletrico; interruptores: number; luminarias: number } {
  return { tipo: c.tipo, interruptores: interruptoresDoComando(c).length, luminarias: c.luminariaIds.length };
}

export interface AvisoComando {
  codigo: 'luminaria_sem_comando';
  /** A luminária que nenhum interruptor acende. */
  elementId: Id;
}

/** Luminárias do projeto que não respondem a nenhum interruptor (só avisa; quem liga é o usuário, com a ferramenta Interruptor). */
export function verificarComandos(p: Project): AvisoComando[] {
  const comandadas = new Set(todos(p).flatMap((c) => c.luminariaIds));
  return Object.values(p.elements)
    .filter((e): e is Component => e.kind === 'component' && classeDoPonto(p, e) === 'luminaria' && !comandadas.has(e.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((e) => ({ codigo: 'luminaria_sem_comando' as const, elementId: e.id }));
}

export interface AvisoInterruptorSemLigacao {
  codigo: 'interruptor_sem_eletroduto';
  /** O interruptor que o eletroduto não alcança: a fase e o retorno ficam fora do desenho. */
  elementId: Id;
}

/** Interruptores que comandam luminárias de um circuito com quadro, mas que nenhum eletroduto liga a ele. */
export function interruptoresSemLigacao(p: Project): AvisoInterruptorSemLigacao[] {
  const alcance = new Map<Id, ReturnType<typeof caminhosDoQuadro>['dist']>();
  const soltos = new Set<Id>();
  for (const cmd of todos(p)) {
    for (const circuito of Object.values(p.circuitosEletricos ?? {})) {
      const quadro = circuito.quadroId;
      if (quadro === undefined || !p.elements[quadro] || !circuito.pontos.some((pt) => cmd.luminariaIds.includes(pt.componenteId))) continue;
      let dist = alcance.get(quadro);
      if (!dist) alcance.set(quadro, (dist = caminhosDoQuadro(p, quadro).dist));
      for (const id of interruptoresDoComando(cmd)) if (p.elements[id] && !dist.has(id)) soltos.add(id);
    }
  }
  return [...soltos].sort().map((elementId) => ({ codigo: 'interruptor_sem_eletroduto' as const, elementId }));
}
