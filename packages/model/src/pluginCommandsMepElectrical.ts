import {
  checkCircuitoRefs, circuitExists, comandoExists, finite, missing, modulosDoQuadro, newIssuedId, obj,
  quadroModuloOf, quadroOf, requireCircuit, requireComando, requireComponent, stateOf, text, type MepScope,
} from './pluginCommandsMepShared.ts';

export const ELECTRICAL_MEP_COMMANDS: ReadonlySet<string> = new Set([
  'addCircuitoEletrico', 'updateCircuitoEletrico', 'renameCircuitoEletrico', 'moveCircuitoEletrico',
  'removeCircuitoEletrico', 'assignPontoCircuito', 'removePontoCircuito',
  'addComandoEletrico', 'updateComandoEletrico', 'removeComandoEletrico',
  'addModuloQuadro', 'updateModuloQuadro', 'moveModuloQuadro', 'removeModuloQuadro', 'setModulosQuadro',
  'renameQuadroEletrico', 'setCaixaDoDispositivo',
]);

const CIRCUIT_PATCH_KEYS = new Set(['tipo', 'tensao', 'cor', 'notas', 'entradaQuadroId', 'neutro']);
const COMMAND_PATCH_KEYS = new Set(['interruptorId', 'luminariaIds', 'tipo', 'interruptoresExtras']);

/** Comandos de elétrica: circuitos, comandos de iluminação, quadros e módulos DIN. */
export function checkElectricalMepCommand(sc: MepScope, c: Record<string, unknown>): void {
  const st = stateOf(sc);
  switch (c.type) {
    case 'addCircuitoEletrico': {
      const circuito = obj(c.circuito, 'Circuito');
      const id = newIssuedId(sc, circuito.id, 'Id do circuito');
      if (st.removedCircuits.has(id)) throw new Error(`O circuito "${id}" foi apagado no lote e não pode ser reutilizado.`);
      if (circuitExists(sc, st, id)) throw new Error(`Já existe um circuito com este id: ${id}.`);
      if (!Array.isArray(circuito.pontos)) throw new Error('Os pontos do circuito devem ser uma lista.');
      for (const item of circuito.pontos) {
        const ponto = obj(item, 'Ponto do circuito');
        requireComponent(sc, st, ponto.componenteId);
        const potencia = finite(ponto.potenciaVA, 'Potência do ponto');
        if (potencia < 0) throw new Error('A potência do ponto precisa ser maior ou igual a zero (VA).');
        if (ponto.fator !== undefined) {
          const fator = finite(ponto.fator, 'Fator do ponto');
          if (fator < 0) throw new Error('O fator do ponto precisa ser maior ou igual a zero.');
        }
      }
      if (circuito.quadroId !== undefined) quadroOf(sc, st, circuito.quadroId);
      st.circuits.add(id);
      return;
    }
    case 'updateCircuitoEletrico': {
      requireCircuit(sc, st, c.id);
      const patch = obj(c.patch, 'Alteração do circuito');
      for (const k of Object.keys(patch)) {
        if (!CIRCUIT_PATCH_KEYS.has(k)) throw new Error(`O patch do circuito não aceita a chave "${k}".`);
      }
      if (patch.tensao !== undefined) finite(patch.tensao, 'Tensão do circuito');
      return;
    }
    case 'renameCircuitoEletrico': {
      requireCircuit(sc, st, c.id);
      text(c.nome, 'Nome do circuito');
      return;
    }
    case 'moveCircuitoEletrico': {
      requireCircuit(sc, st, c.id);
      if (c.quadroId !== undefined) quadroOf(sc, st, c.quadroId);
      return;
    }
    case 'removeCircuitoEletrico': {
      const id = requireCircuit(sc, st, c.id);
      st.circuits.delete(id);
      st.removedCircuits.add(id);
      return;
    }
    case 'assignPontoCircuito': {
      requireCircuit(sc, st, c.circuitoId);
      const ponto = obj(c.ponto, 'Ponto do circuito');
      requireComponent(sc, st, ponto.componenteId);
      const potencia = finite(ponto.potenciaVA, 'Potência do ponto');
      if (potencia < 0) throw new Error('A potência do ponto precisa ser maior ou igual a zero (VA).');
      if (ponto.fator !== undefined) {
        const fator = finite(ponto.fator, 'Fator do ponto');
        if (fator < 0) throw new Error('O fator do ponto precisa ser maior ou igual a zero.');
      }
      return;
    }
    case 'removePontoCircuito':
      requireComponent(sc, st, c.componenteId);
      return;
    case 'addComandoEletrico': {
      const comando = obj(c.comando, 'Comando elétrico');
      const id = text(comando.id, 'Id do comando elétrico');
      if (comandoExists(sc, st, id)) throw new Error(`Já existe um comando elétrico com o id ${id}.`);
      requireComponent(sc, st, comando.interruptorId, 'Interruptor');
      if (!Array.isArray(comando.luminariaIds)) throw new Error('Lista de luminárias do comando inválida.');
      for (const lid of comando.luminariaIds) requireComponent(sc, st, lid, 'Luminária');
      if (comando.interruptoresExtras !== undefined) {
        if (!Array.isArray(comando.interruptoresExtras)) throw new Error('Lista de interruptores extras inválida.');
        for (const iid of comando.interruptoresExtras) requireComponent(sc, st, iid, 'Interruptor');
      }
      st.comandos.add(id);
      st.removedComandos.delete(id);
      return;
    }
    case 'updateComandoEletrico': {
      requireComando(sc, st, c.id);
      const patch = obj(c.patch, 'Alteração do comando elétrico');
      if ('id' in patch) throw new Error('O patch do comando elétrico não pode alterar "id".');
      for (const k of Object.keys(patch)) {
        if (!COMMAND_PATCH_KEYS.has(k)) throw new Error(`Chave desconhecida no patch do comando elétrico: "${k}".`);
      }
      if (patch.interruptorId !== undefined) requireComponent(sc, st, patch.interruptorId, 'Interruptor');
      if (patch.luminariaIds !== undefined) {
        if (!Array.isArray(patch.luminariaIds)) throw new Error('Lista de luminárias do comando inválida.');
        for (const lid of patch.luminariaIds) requireComponent(sc, st, lid, 'Luminária');
      }
      if (patch.interruptoresExtras !== undefined) {
        if (!Array.isArray(patch.interruptoresExtras)) throw new Error('Lista de interruptores extras inválida.');
        for (const iid of patch.interruptoresExtras) requireComponent(sc, st, iid, 'Interruptor');
      }
      return;
    }
    case 'removeComandoEletrico': {
      const id = requireComando(sc, st, c.id);
      st.comandos.delete(id);
      st.removedComandos.add(id);
      return;
    }
    case 'addModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const modulo = obj(c.modulo, 'Módulo do quadro');
      const moduloId = text(modulo.id, 'Id do módulo');
      checkCircuitoRefs(sc, st, modulo);
      const ids = modulosDoQuadro(sc, st, quadroId);
      if (ids.has(moduloId)) throw new Error(`Já existe um módulo com este id no quadro: ${moduloId}.`);
      if (c.indice !== undefined) finite(c.indice, 'Índice do módulo');
      ids.add(moduloId);
      return;
    }
    case 'updateModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const moduloId = text(c.moduloId, 'Id do módulo');
      if (!modulosDoQuadro(sc, st, quadroId).has(moduloId)) missing('Módulo', moduloId);
      const patch = obj(c.patch, 'Alteração do módulo');
      if ('id' in patch) throw new Error('O patch do módulo não pode alterar "id".');
      checkCircuitoRefs(sc, st, patch);
      return;
    }
    case 'moveModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const moduloId = text(c.moduloId, 'Id do módulo');
      if (!modulosDoQuadro(sc, st, quadroId).has(moduloId)) missing('Módulo', moduloId);
      for (const k of ['indice', 'trilho', 'slot']) if (c[k] !== undefined) finite(c[k], `Campo ${k} do módulo`);
      return;
    }
    case 'removeModuloQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      const moduloId = text(c.moduloId, 'Id do módulo');
      const ids = modulosDoQuadro(sc, st, quadroId);
      if (!ids.has(moduloId)) missing('Módulo', moduloId);
      ids.delete(moduloId);
      return;
    }
    case 'setModulosQuadro': {
      const quadroId = quadroModuloOf(sc, st, c.quadroId);
      if (!Array.isArray(c.modulos)) throw new Error('Lista de módulos do quadro inválida.');
      const next = new Set<string>();
      for (const item of c.modulos) {
        const modulo = obj(item, 'Módulo do quadro');
        const moduloId = text(modulo.id, 'Id do módulo');
        if (next.has(moduloId)) throw new Error(`Módulo repetido no quadro: ${moduloId}.`);
        checkCircuitoRefs(sc, st, modulo);
        next.add(moduloId);
      }
      const ids = modulosDoQuadro(sc, st, quadroId);
      ids.clear();
      for (const id of next) ids.add(id);
      return;
    }
    case 'renameQuadroEletrico': {
      quadroOf(sc, st, c.id);
      text(c.nome, 'Nome do quadro');
      return;
    }
    case 'setCaixaDoDispositivo': {
      const dispositivoId = requireComponent(sc, st, c.dispositivoId, 'Dispositivo');
      if (c.caixaId !== null) {
        const caixaId = requireComponent(sc, st, c.caixaId, 'Caixa');
        if (caixaId === dispositivoId) throw new Error('Um dispositivo não pode ser a própria caixa.');
      }
      return;
    }
  }
}
