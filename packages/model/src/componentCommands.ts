import { applyTransform, type Transform, type Vec2 } from '@hestia/geom';
import { componentIssue, componentesDaFamilia, componentesDoGrupo, familyIssue, transformComponent } from './componentes.ts';
import type { Familia } from './familia/tipos.ts';
import { conexoesIssue } from './sistemasMep.ts';
import { limparCircuitosExcluidos } from './circuitosCommands.ts';
import { limparMep029Excluidos } from './mep029Commands.ts';
import { applyMepCommand, desconectarExcluidas, mepCommandLabel, type MepCommand } from './mepCommands.ts';
import type { Component, ComponentGroup, Id, Project } from './types.ts';
import { dimensoesModuloQuadro, modulosCabemNoQuadro, parametrosDeMontagemDoQuadro, problemasDosModulosQuadro, type ModuloQuadro } from './quadroModulos.ts';
import { dimensoesMontagemDoQuadro, podeColocarModulo, validarMontagemQuadro } from './quadroMontagem.ts';
import type { BarramentoQuadro, CoresLigacoesQuadro, LigacaoInternaQuadro, PenteQuadro, TrilhoQuadro } from './quadroTipos.ts';
import type { ConfigFiacaoQuadro, FioQuadro } from './quadroFiacao.ts';
import { inicializarInteriorDoQuadroNovo, sincronizarInteriorComTamanhoDoQuadro } from './quadroInterior.ts';

/*
 * Comandos de componentes, famílias e conjuntos do projeto (ADR 0049). Todo comando valida ANTES de alterar (lança `Error` em
 * português e o projeto fica como estava, porque o histórico trabalha sobre rascunho) e entra no desfazer/refazer como qualquer outro.
 */

export type ComponentCommand =
  | { type: 'addComponent'; component: Omit<Component, 'order'> }
  | { type: 'updateComponent'; id: Id; patch: Partial<Omit<Component, 'id' | 'kind' | 'order'>> }
  /** Define a inclinação 3D `[inclinação, giro]` (rad) da instância (ADR 0061). */
  | { type: 'setComponentInclination'; id: Id; inclinacao: [number, number] }
  /** Grava (ou troca) a família no projeto; as instâncias existentes passam a usar a versão nova. */
  | { type: 'upsertFamily'; family: Familia }
  /** Remove a família; recusa se alguma instância ainda a usa. */
  | { type: 'deleteFamily'; id: Id }
  /** Grava (ou troca) o conjunto e acerta o `groupId` dos membros. */
  | { type: 'upsertComponentGroup'; group: ComponentGroup }
  /** Remove o conjunto e deixa os componentes soltos (eles continuam no projeto). */
  | { type: 'deleteComponentGroup'; id: Id }
  /** Move os membros e a linha do conjunto. */
  | { type: 'moveComponentGroup'; id: Id; dx: number; dy: number }
  /** Gira os membros em torno de `centro`, soma o ângulo à rotação e gira a linha junto. */
  | { type: 'rotateComponentGroup'; id: Id; centro: Vec2; angulo: number }
  /** Redes de MEP: conectar, desconectar e renomear sistema (ver `mepCommands.ts`). */
  | MepCommand
  /** Módulos DIN do quadro de distribuição: adicionar, remover, mover (reordenar ou posicionar) e editar um módulo. */
  | { type: 'addModuloQuadro'; quadroId: Id; modulo: ModuloQuadro; indice?: number }
  | { type: 'removeModuloQuadro'; quadroId: Id; moduloId: Id }
  | { type: 'moveModuloQuadro'; quadroId: Id; moduloId: Id; indice?: number; trilho?: number; slot?: number }
  | { type: 'updateModuloQuadro'; quadroId: Id; moduloId: Id; patch: Partial<Omit<ModuloQuadro, 'id'>> }
  | { type: 'setModulosQuadro'; quadroId: Id; modulos: ModuloQuadro[] }
  /** Interior configurável do quadro (ficha elet-quadro-trilhos): trilhos, barramentos, ligações internas, pentes e cores. */
  | { type: 'setTrilhosQuadro'; quadroId: Id; trilhos: TrilhoQuadro[] }
  | { type: 'setBarramentosQuadro'; quadroId: Id; barramentos: BarramentoQuadro[] }
  | { type: 'setLigacoesQuadro'; quadroId: Id; ligacoes: LigacaoInternaQuadro[] }
  | { type: 'setPentesQuadro'; quadroId: Id; pentes: PenteQuadro[] }
  | { type: 'setCoresLigacoesQuadro'; quadroId: Id; cores?: CoresLigacoesQuadro }
  /** Fiação física do quadro (ficha elet-quadro-fiacao): lista de fios e configuração de cores/ponteiras. */
  | { type: 'setFiosQuadro'; quadroId: Id; fios: FioQuadro[] }
  | { type: 'setConfigFiacaoQuadro'; quadroId: Id; config?: ConfigFiacaoQuadro };

/** Motivo pelo qual o conjunto não pode entrar no projeto, ou `null`. */
function groupIssue(p: Project, g: ComponentGroup): string | null {
  if (!g.id.trim()) return 'O conjunto precisa de um id.';
  if (!g.nome.trim()) return 'O conjunto precisa de um nome.';
  if (!p.levels.some((l) => l.id === g.levelId)) return 'Nível do conjunto não existe.';
  if (g.membros.length === 0) return 'O conjunto precisa de ao menos um componente.';
  const vistos = new Set<Id>();
  for (const id of g.membros) {
    if (vistos.has(id)) return 'Componente repetido no conjunto: ' + id;
    vistos.add(id);
    const e = p.elements[id];
    if (e?.kind !== 'component') return 'Componente do conjunto não existe: ' + id;
    if (e.levelId !== g.levelId) return 'Componente do conjunto está em outro nível: ' + id;
    if (e.groupId !== undefined && e.groupId !== g.id) return 'Componente já pertence a outro conjunto: ' + id;
  }
  if (g.linha && g.linha.a.x === g.linha.b.x && g.linha.a.y === g.linha.b.y) {
    return 'A linha do conjunto precisa de dois pontos diferentes.';
  }
  return null;
}

/** Tira dos conjuntos os componentes que saíram do projeto e apaga o conjunto que ficou sem membros. */
export function removerMembrosExcluidos(p: Project, excluidos: ReadonlySet<Id>): void {
  desconectarExcluidas(p, excluidos);
  limparCircuitosExcluidos(p, excluidos);
  limparMep029Excluidos(p, excluidos);
  const grupos = p.componentGroups;
  if (!grupos) return;
  for (const [id, grupo] of Object.entries(grupos)) {
    const membros = grupo.membros.filter((membro) => !excluidos.has(membro));
    if (membros.length === grupo.membros.length) continue;
    if (membros.length === 0) delete grupos[id];
    else grupos[id] = { ...grupo, membros };
  }
}

/**
 * Acompanha a linha dos conjuntos numa transformação padrão: com todos os membros transformados a linha vai junto; com só parte
 * deles o conjunto vira livre (perde a linha) e mantém os membros.
 */
export function ajustarLinhasDeGrupos(p: Project, ids: readonly Id[], t: Transform): void {
  const grupos = p.componentGroups;
  if (!grupos) return;
  const transformados = new Set(ids);
  for (const grupo of Object.values(grupos)) {
    const tocados = grupo.membros.filter((id) => transformados.has(id)).length;
    if (tocados === 0) continue;
    if (tocados === grupo.membros.length) {
      if (grupo.linha) {
        grupo.linha = { ...grupo.linha, a: applyTransform(t, grupo.linha.a), b: applyTransform(t, grupo.linha.b) };
      }
    } else {
      delete grupo.linha;
    }
  }
}

function moverGrupo(p: Project, id: Id, dx: number, dy: number): void {
  const grupo = p.componentGroups?.[id];
  if (!grupo) throw new Error('Conjunto inexistente: ' + id);
  const t: Transform = { kind: 'translate', d: { x: dx, y: dy } };
  for (const componente of componentesDoGrupo(p, id)) p.elements[componente.id] = transformComponent(componente, t);
  if (grupo.linha) {
    grupo.linha = { ...grupo.linha, a: applyTransform(t, grupo.linha.a), b: applyTransform(t, grupo.linha.b) };
  }
}

function girarGrupo(p: Project, id: Id, centro: Vec2, angulo: number): void {
  const grupo = p.componentGroups?.[id];
  if (!grupo) throw new Error('Conjunto inexistente: ' + id);
  const t: Transform = { kind: 'rotate', about: centro, angle: angulo };
  for (const componente of componentesDoGrupo(p, id)) p.elements[componente.id] = transformComponent(componente, t);
  if (grupo.linha) {
    grupo.linha = { ...grupo.linha, a: applyTransform(t, grupo.linha.a), b: applyTransform(t, grupo.linha.b) };
  }
}

function componenteQuadro(p: Project, id: Id): Component {
  const e = p.elements[id];
  if (e?.kind !== 'component') throw new Error('Quadro inexistente: ' + id);
  const familia = p.componentFamilies?.[e.familyId];
  if (!familia?.parametros.some((q) => q.id === 'modulosDIN')) throw new Error('O componente não é um quadro de distribuição: ' + id);
  return e;
}

function modulosQuadroValidos(p: Project, e: Component, modulos: ModuloQuadro[]): void {
  for (const problema of problemasDosModulosQuadro(modulos)) throw new Error(problema.mensagem);
  const ids = new Set<string>();
  for (const m of modulos) {
    if (ids.has(m.id)) throw new Error('Já existe um módulo com este id no quadro: ' + m.id);
    ids.add(m.id);
  }
  // Colisão/estouro com posição explícita (trilho/slot): mensagem própria e bloqueio antes da mensagem genérica.
  const temPosicaoExplicita = modulos.some((m) => m.trilho !== undefined || m.slot !== undefined);
  if (temPosicaoExplicita) {
    for (const problema of validarMontagemQuadro(p, { ...e, modulos })) {
      if (problema.severidade !== 'erro') continue;
      if (problema.codigo === 'quadro-colisao-modulo' || problema.codigo === 'quadro-trilho-excede' || problema.codigo === 'quadro-modulo-invade-barramento') throw new Error(problema.mensagem);
    }
  }
  const { modulosDIN } = parametrosDeMontagemDoQuadro(p, e);
  const d = dimensoesMontagemDoQuadro(p, e);
  if (Array.isArray(e.trilhosQuadro)) {
    const capacidade = d.trilhosConfig!.reduce((soma, t) => soma + Math.max(0, Math.round(Number(t.comprimentoModulos) || 0)), 0);
    const usados = modulos.reduce((soma, m) => soma + Math.max(1, Math.ceil(dimensoesModuloQuadro(m.tipo, m.polos).larguraMm / 18)), 0);
    if (usados > capacidade) throw new Error(`Os módulos não cabem nas ${capacidade} posições DIN dos trilhos do quadro.`);
  } else if (!modulosCabemNoQuadro(modulos, modulosDIN, { L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho })) {
    throw new Error(`Os módulos não cabem nas ${modulosDIN} posições DIN do quadro.`);
  }
}

export function applyComponentCommand(p: Project, c: ComponentCommand): void {
  switch (c.type) {
    case 'addComponent': {
      const issue = componentIssue(p, c.component);
      if (issue) throw new Error(issue);
      if (p.elements[c.component.id]) throw new Error('Já existe um elemento com este id.');
      const inicial = inicializarInteriorDoQuadroNovo(p, c.component);
      p.elements[c.component.id] = { ...inicial, order: p.nextOrder++ };
      break;
    }
    case 'updateComponent': {
      const e = p.elements[c.id];
      if (e?.kind !== 'component') throw new Error('Componente inexistente: ' + c.id);
      let next: Component = { ...e, ...c.patch };
      // Mover/posicionar a própria peça pelo comando a solta do hospedeiro: a peça passou a ser livre. Trocar de face
      // (ou qualquer mudança de vínculo) vai pelo campo `hospedeiro`, que é preservado.
      if (next.hospedeiro && c.patch.hospedeiro === undefined && (c.patch.x !== undefined || c.patch.y !== undefined || c.patch.rotation !== undefined || c.patch.z !== undefined)) {
        delete next.hospedeiro;
      }
      const issue = componentIssue(p, next);
      if (issue) throw new Error(issue);
      // Trocar `ligacoes` por aqui só vale se continuar recíproco (a conexão normal é `connectComponents`).
      const conexoes = c.patch.ligacoes !== undefined ? conexoesIssue(p, next) : null;
      if (conexoes) throw new Error(conexoes);
      if (c.patch.values !== undefined && c.patch.trilhosQuadro === undefined) {
        next = sincronizarInteriorComTamanhoDoQuadro(p, e, next);
      }
      p.elements[c.id] = next;
      break;
    }
    case 'setComponentInclination': {
      const e = p.elements[c.id];
      if (e?.kind !== 'component') throw new Error('Componente inexistente: ' + c.id);
      const next: Component = { ...e, inclinacao: [c.inclinacao[0], c.inclinacao[1]] };
      const issue = componentIssue(p, next);
      if (issue) throw new Error(issue);
      p.elements[c.id] = next;
      break;
    }
    case 'upsertFamily': {
      const issue = familyIssue(c.family);
      if (issue) throw new Error(issue);
      p.componentFamilies = { ...(p.componentFamilies ?? {}), [c.family.id]: structuredClone(c.family) };
      break;
    }
    case 'deleteFamily': {
      if (!p.componentFamilies?.[c.id]) throw new Error('Família inexistente: ' + c.id);
      const usos = componentesDaFamilia(p, c.id).length;
      if (usos > 0) throw new Error(`Família em uso por ${usos} componente${usos > 1 ? 's' : ''}.`);
      const { [c.id]: _removida, ...resto } = p.componentFamilies;
      void _removida;
      p.componentFamilies = resto;
      break;
    }
    case 'upsertComponentGroup': {
      const issue = groupIssue(p, c.group);
      if (issue) throw new Error(issue);
      const anteriores = componentesDoGrupo(p, c.group.id);
      const membros = new Set(c.group.membros);
      // Membros que saíram da lista (numa troca) voltam a ser componentes soltos.
      for (const antigo of anteriores) {
        if (membros.has(antigo.id)) continue;
        const e = p.elements[antigo.id];
        if (e?.kind === 'component' && e.groupId === c.group.id) delete e.groupId;
      }
      p.componentGroups = { ...(p.componentGroups ?? {}), [c.group.id]: structuredClone(c.group) };
      for (const id of c.group.membros) {
        const e = p.elements[id];
        if (e?.kind === 'component') e.groupId = c.group.id;
      }
      break;
    }
    case 'deleteComponentGroup': {
      const grupo = p.componentGroups?.[c.id];
      if (!grupo) throw new Error('Conjunto inexistente: ' + c.id);
      for (const id of grupo.membros) {
        const e = p.elements[id];
        if (e?.kind === 'component' && e.groupId === c.id) delete e.groupId;
      }
      const { [c.id]: _removido, ...resto } = p.componentGroups ?? {};
      void _removido;
      p.componentGroups = resto;
      break;
    }
    case 'moveComponentGroup':
      moverGrupo(p, c.id, c.dx, c.dy);
      break;
    case 'rotateComponentGroup':
      girarGrupo(p, c.id, c.centro, c.angulo);
      break;
    case 'addModuloQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const atuais = e.modulos ?? [];
      if (atuais.some((m) => m.id === c.modulo.id)) throw new Error('Já existe um módulo com este id no quadro: ' + c.modulo.id);
      const indice = c.indice ?? atuais.length;
      if (!Number.isInteger(indice) || indice < 0 || indice > atuais.length) throw new Error('Posição inválida para inserir o módulo no quadro.');
      const novos = [...atuais.slice(0, indice), structuredClone(c.modulo), ...atuais.slice(indice)];
      modulosQuadroValidos(p, e, novos);
      p.elements[c.quadroId] = { ...e, modulos: novos };
      break;
    }
    case 'removeModuloQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const atuais = e.modulos ?? [];
      if (!atuais.some((m) => m.id === c.moduloId)) throw new Error('Módulo inexistente no quadro: ' + c.moduloId);
      const novos = atuais.filter((m) => m.id !== c.moduloId);
      p.elements[c.quadroId] = novos.length === 0 ? (() => { const next = { ...e }; delete next.modulos; return next; })() : { ...e, modulos: novos };
      break;
    }
    case 'moveModuloQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const atuais = e.modulos ?? [];
      const alvo = atuais.find((m) => m.id === c.moduloId);
      if (!alvo) throw new Error('Módulo inexistente no quadro: ' + c.moduloId);
      if (c.trilho !== undefined || c.slot !== undefined) {
        if (c.trilho === undefined || c.slot === undefined) throw new Error('Mover por posição exige trilho e slot.');
        const d = dimensoesMontagemDoQuadro(p, e);
        const r = podeColocarModulo(atuais, { tipo: alvo.tipo, polos: alvo.polos, trilho: c.trilho, slot: c.slot }, d, alvo.id);
        if (!r.ok) throw new Error(r.mensagem);
        const novos = atuais.map((m) => (m.id === alvo.id ? { ...m, trilho: c.trilho, slot: c.slot } : m));
        modulosQuadroValidos(p, e, novos);
        p.elements[c.quadroId] = { ...e, modulos: novos };
        break;
      }
      if (!Number.isInteger(c.indice) || c.indice === undefined || c.indice < 0 || c.indice >= atuais.length) throw new Error('Posição inválida para mover o módulo no quadro.');
      const sem = atuais.filter((m) => m.id !== c.moduloId);
      const novos = [...sem.slice(0, c.indice), alvo, ...sem.slice(c.indice)];
      modulosQuadroValidos(p, e, novos);
      p.elements[c.quadroId] = { ...e, modulos: novos };
      break;
    }
    case 'updateModuloQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const atuais = e.modulos ?? [];
      const alvo = atuais.find((m) => m.id === c.moduloId);
      if (!alvo) throw new Error('Módulo inexistente no quadro: ' + c.moduloId);
      const patch = { ...c.patch };
      delete (patch as { id?: unknown }).id;
      const atualizado: ModuloQuadro = { ...alvo, ...patch, id: alvo.id };
      const novos = atuais.map((m) => (m.id === alvo.id ? atualizado : m));
      modulosQuadroValidos(p, e, novos);
      p.elements[c.quadroId] = { ...e, modulos: novos };
      break;
    }
    case 'setModulosQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const novos = structuredClone(c.modulos);
      modulosQuadroValidos(p, e, novos);
      const next = { ...e };
      if (novos.length === 0) delete next.modulos;
      else next.modulos = novos;
      p.elements[c.quadroId] = next;
      break;
    }
    case 'setTrilhosQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      if (!Array.isArray(c.trilhos)) throw new Error('A lista de trilhos do quadro precisa ser uma lista.');
      p.elements[c.quadroId] = { ...e, trilhosQuadro: structuredClone(c.trilhos) };
      break;
    }
    case 'setBarramentosQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      if (!Array.isArray(c.barramentos)) throw new Error('A lista de barramentos do quadro precisa ser uma lista.');
      p.elements[c.quadroId] = { ...e, barramentosQuadro: structuredClone(c.barramentos) };
      break;
    }
    case 'setLigacoesQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      if (!Array.isArray(c.ligacoes)) throw new Error('A lista de ligações internas do quadro precisa ser uma lista.');
      p.elements[c.quadroId] = { ...e, ligacoesQuadro: structuredClone(c.ligacoes) };
      break;
    }
    case 'setPentesQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      if (!Array.isArray(c.pentes)) throw new Error('A lista de barramentos pente do quadro precisa ser uma lista.');
      p.elements[c.quadroId] = { ...e, pentesQuadro: structuredClone(c.pentes) };
      break;
    }
    case 'setCoresLigacoesQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const next = { ...e };
      if (c.cores === undefined) delete next.coresLigacoesQuadro;
      else next.coresLigacoesQuadro = structuredClone(c.cores);
      p.elements[c.quadroId] = next;
      break;
    }
    case 'setFiosQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      if (!Array.isArray(c.fios)) throw new Error('A lista de fios do quadro precisa ser uma lista.');
      const fios = structuredClone(c.fios);
      const next: Component = { ...e };
      delete next.fios;
      if (fios.length === 0) delete next.fiosQuadro;
      else next.fiosQuadro = fios;
      p.elements[c.quadroId] = next;
      break;
    }
    case 'setConfigFiacaoQuadro': {
      const e = componenteQuadro(p, c.quadroId);
      const next: Component = { ...e };
      if (c.config === undefined) delete next.configFiacaoQuadro;
      else next.configFiacaoQuadro = structuredClone(c.config);
      p.elements[c.quadroId] = next;
      break;
    }
    case 'connectComponents':
    case 'disconnectComponents':
    case 'setSistemaDasConexoes':
    case 'renameMepSystem':
      applyMepCommand(p, c);
      break;
  }
}

export function componentCommandLabel(c: ComponentCommand): string {
  switch (c.type) {
    case 'addComponent': return 'Inserir componente';
    case 'updateComponent': return 'Alterar componente';
    case 'setComponentInclination': return 'Inclinar componente';
    case 'upsertFamily': return 'Carregar família';
    case 'deleteFamily': return 'Excluir família';
    case 'upsertComponentGroup': return 'Criar conjunto';
    case 'deleteComponentGroup': return 'Desfazer conjunto';
    case 'moveComponentGroup': return 'Mover conjunto';
    case 'rotateComponentGroup': return 'Girar conjunto';
    case 'addModuloQuadro': return 'Adicionar módulo ao quadro';
    case 'removeModuloQuadro': return 'Remover módulo do quadro';
    case 'moveModuloQuadro': return 'Mover módulo do quadro';
    case 'updateModuloQuadro': return 'Alterar módulo do quadro';
    case 'setModulosQuadro': return 'Montar módulos do quadro';
    case 'setTrilhosQuadro': return 'Alterar trilhos do quadro';
    case 'setBarramentosQuadro': return 'Alterar barramentos do quadro';
    case 'setLigacoesQuadro': return 'Alterar ligações internas do quadro';
    case 'setPentesQuadro': return 'Alterar barramento pente do quadro';
    case 'setCoresLigacoesQuadro': return 'Alterar cores das ligações do quadro';
    case 'setFiosQuadro': return 'Alterar fios do quadro';
    case 'setConfigFiacaoQuadro': return 'Alterar configuração da fiação do quadro';
    case 'connectComponents':
    case 'disconnectComponents':
    case 'setSistemaDasConexoes':
    case 'renameMepSystem': return mepCommandLabel(c);
  }
}
