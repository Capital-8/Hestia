/**
 * Ações de instalações (água, esgoto, elétrica, dutos e eletrocalha) para a faixa, o chat e o MCP.
 *
 * Todas são headless e reusam o motor das ferramentas de desenho/planejadores do app; o host ensaia, mostra a prévia e
 * aplica o lote atômico num passo de desfazer. O diagnóstico da rede vai no resultado de toda criação/alteração/remoção.
 */

import type { ActionDef, ActionResult, JsonValue, ParamSchema } from '@hestia/action-api';
import {
  PARAMS_APARELHO_CRIAR,
  PARAMS_CAIXA_CRIAR,
  PARAMS_COMPONENTE_EDITAR,
  PARAMS_PONTO_CRIAR,
  executarAparelhoCriar,
  executarCaixaCriar,
  executarComponenteEditar,
  executarPontoCriar,
} from './componentes.ts';
import {
  PARAMS_CIRCUITO_APAGAR,
  PARAMS_CIRCUITO_EDITAR,
  PARAMS_INSTALACOES_APAGAR,
  PARAMS_INSTALACOES_DIAGNOSTICAR,
  PARAMS_INSTALACOES_LISTAR,
  PARAMS_QUADRO,
  executarCircuitoApagar,
  executarCircuitoCriar,
  executarCircuitoEditar,
  executarCircuitoListar,
  executarInstalacoesApagar,
  executarInstalacoesDiagnosticar,
  executarInstalacoesListar,
  executarQuadroCriar,
} from './eletrica.ts';
import { PARAMS_TUBO, tubosActions } from './tubos.ts';

const PARAMS_CIRCUITO_CRIAR: ParamSchema = {
  type: 'object',
  properties: {
    nome: { type: 'string', minLength: 1, maxLength: 120 },
    tipo: { type: 'string', enum: ['iluminacao', 'tomadas_uso_geral', 'tomadas_uso_especifico', 'alarme', 'emergencia'] },
    tensao: { type: 'number', minimum: 1, maximum: 100000 },
    quadroId: { type: 'string', minLength: 1 },
    cor: { type: 'string', minLength: 7, maxLength: 7 },
    notas: { type: 'string', maxLength: 2000 },
    pontos: {
      type: 'array',
      maxItems: 2000,
      items: {
        type: 'object',
        properties: {
          componenteId: { type: 'string', minLength: 1 },
          potenciaVA: { type: 'number', minimum: 0, maximum: 10000000 },
          fator: { type: 'number', minimum: 0, maximum: 100 },
        },
        required: ['componenteId', 'potenciaVA'],
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

const PARAMS_CIRCUITO_LISTAR: ParamSchema = { type: 'object', properties: {}, additionalProperties: false };

const criacao: readonly ActionDef[] = [
  {
    id: 'aparelho.criar',
    group: 'model',
    title: { pt: 'Criar aparelho sanitário', en: 'Create plumbing fixture' },
    note: {
      pt: 'Use para vaso, lavatório, chuveiro, ralo, pia, tanque, prumada e demais aparelhos da biblioteca. Informe tipo/familiaId e o ponto (ou paredeId+posicaoAoLongo); confira as portas abertas no diagnóstico.',
      en: 'Use for toilet, basin, shower, drain, sink, tank, riser and other library fixtures. Give type/familyId and point (or paredeId+posicaoAoLongo); check open ports in the diagnostic.',
    },
    description: {
      pt: 'Insere um aparelho sanitário da biblioteca pela mesma ferramenta Componente (hospedagem na parede, altura e pontos de água/esgoto).',
      en: 'Places a library plumbing fixture through the same Component tool (wall hosting, height and water/sewage ports).',
    },
    params: PARAMS_APARELHO_CRIAR,
    headless: true,
    mutates: true,
    run: executarAparelhoCriar,
  },
  {
    id: 'caixa.criar',
    group: 'model',
    title: { pt: 'Criar caixa elétrica', en: 'Create electrical box' },
    note: {
      pt: 'Use para caixas de luz/passagem (padrão 4x2; escolha familiaId para 4x4, octogonal ou passagem). Confira a parede e as portas no diagnóstico.',
      en: 'Use for lighting/junction boxes (default 4x2; pick familiaId for 4x4, octagonal or pass-through). Check the wall and ports in the diagnostic.',
    },
    description: {
      pt: 'Insere uma caixa elétrica da biblioteca pela ferramenta Componente; aceita posição em x/y ou na parede.',
      en: 'Places a library electrical box through the Component tool; accepts x/y or wall placement.',
    },
    params: PARAMS_CAIXA_CRIAR,
    headless: true,
    mutates: true,
    run: executarCaixaCriar,
  },
  {
    id: 'ponto.criar',
    group: 'model',
    title: { pt: 'Criar ponto elétrico', en: 'Create electrical point' },
    note: {
      pt: 'Use para tomada/interruptor na parede (planejador da faixa: caixa embutida, altura da nota e agrupamento) ou luz no teto. Confira parede, tipo e as portas no diagnóstico.',
      en: 'Use for wall outlets/switches (ribbon planner: built-in box, note height and grouping) or ceiling light. Check wall, type and ports in the diagnostic.',
    },
    description: {
      pt: 'Cria tomada, interruptor ou luminária com o mesmo planejador/ferramenta do app; o dispositivo nasce com caixa embutida quando a família a tem.',
      en: 'Creates an outlet, switch or luminaire with the app planner/tool; the device gets a built-in box when its family supports it.',
    },
    params: PARAMS_PONTO_CRIAR,
    headless: true,
    mutates: true,
    run: executarPontoCriar,
  },
  {
    id: 'quadro.criar',
    group: 'model',
    title: { pt: 'Criar quadro de distribuição', en: 'Create distribution board' },
    note: {
      pt: 'Use para o quadro elétrico na parede (posição x/y ou paredeId+posicaoAoLongo). Confira nome QDn, altura da nota e o número de posições.',
      en: 'Use for the electrical board on a wall (x/y or paredeId+posicaoAoLongo). Check the QDn name, note height and number of positions.',
    },
    description: {
      pt: 'Planeja e grava o quadro de distribuição com o mesmo planejador da faixa (centro na altura da nota, nome QDn).',
      en: 'Plans and stores the distribution board with the same planner as the ribbon (centre at note height, QDn name).',
    },
    params: PARAMS_QUADRO,
    headless: true,
    mutates: true,
    run: executarQuadroCriar,
  },
  {
    id: 'circuito.criar',
    group: 'model',
    title: { pt: 'Criar circuito elétrico', en: 'Create electrical circuit' },
    note: {
      pt: 'Use para criar um circuito (nome/tipo/tensão/cor padrão do projeto) e, opcionalmente, atribuir pontos (componenteId + potenciaVA). Confira o quadro e os pontos.',
      en: 'Use to create a circuit (project default name/type/voltage/color) and optionally assign points (componentId + potenciaVA). Check the board and points.',
    },
    description: {
      pt: 'Cria um CircuitoEletrico e os pontos atribuídos com os mesmos comandos do painel Circuitos; devolve o id e o diagnóstico.',
      en: 'Creates an electrical circuit and assigned points with the same commands as the Circuits panel; returns the id and diagnostic.',
    },
    params: PARAMS_CIRCUITO_CRIAR,
    headless: true,
    mutates: true,
    run: executarCircuitoCriar,
  },
  {
    id: 'circuito.editar',
    group: 'model',
    title: { pt: 'Editar circuito elétrico', en: 'Edit electrical circuit' },
    note: {
      pt: 'Use para renomear, mudar tipo/tensão/cor/notas, entrarQuadro ou mover o circuito de quadro (quadroId vazio solta). Confira o patch e o circuito devolvido.',
      en: 'Use to rename, change type/voltage/color/notes, entradaQuadro or move the circuit between boards (empty quadroId detaches). Check patch and returned circuit.',
    },
    description: {
      pt: 'Altera campos seguros do circuito com os comandos de rename/update/moveCircuitos.',
      en: 'Changes safe circuit fields with the rename/update/move circuit commands.',
    },
    params: PARAMS_CIRCUITO_EDITAR,
    headless: true,
    mutates: true,
    run: executarCircuitoEditar,
  },
  {
    id: 'circuito.apagar',
    group: 'model',
    title: { pt: 'Apagar circuito elétrico', en: 'Delete electrical circuit' },
    note: {
      pt: 'Use para remover o circuito e liberar os pontos; confira o id e o diagnóstico.',
      en: 'Use to remove the circuit and release its points; check the id and diagnostic.',
    },
    description: {
      pt: 'Apaga o circuito pelo id com removeCircuitoEletrico (os pontos deixam de pertencer a ele).',
      en: 'Deletes the circuit by id with removeCircuitoEletrico (points no longer belong to it).',
    },
    params: PARAMS_CIRCUITO_APAGAR,
    headless: true,
    mutates: true,
    run: executarCircuitoApagar,
  },
];

const edicao: readonly ActionDef[] = [
  {
    id: 'componente.editar',
    group: 'content',
    title: { pt: 'Editar componente', en: 'Edit component' },
    note: {
      pt: 'Use para alterar marca, valores, tipo, posição, giro ou espelho de um componente (inclusive peças MEP). Confira o patch e o diagnóstico; em peça hospedada a pose vem do hospedeiro.',
      en: 'Use to change mark, values, type, position, rotation or mirror of a component (including MEP parts). Check patch and diagnostic; hosted pose comes from the host.',
    },
    description: {
      pt: 'Altera campos seguros de um componente em um único comando updateComponent.',
      en: 'Changes safe component fields with a single updateComponent command.',
    },
    params: PARAMS_COMPONENTE_EDITAR,
    headless: true,
    mutates: true,
    run: executarComponenteEditar,
  },
  {
    id: 'instalacoes.apagar',
    group: 'model',
    title: { pt: 'Apagar elementos de instalações', en: 'Delete MEP elements' },
    note: {
      pt: 'Use para apagar componentes MEP (e circuitos) pelo id; confira ids inexistentes e o diagnóstico.',
      en: 'Use to delete MEP components (and circuits) by id; check unknown ids and the diagnostic.',
    },
    description: {
      pt: 'Apaga elementos ou circuitos pelo id; recusa ids inexistentes e devolve o diagnóstico da rede.',
      en: 'Deletes elements or circuits by id; refuses unknown ids and returns the network diagnostic.',
    },
    params: PARAMS_INSTALACOES_APAGAR,
    headless: true,
    mutates: true,
    run: executarInstalacoesApagar,
  },
];

const consultas: readonly ActionDef[] = [
  {
    id: 'instalacoes.listar',
    group: 'query',
    title: { pt: 'Listar instalações', en: 'List MEP elements' },
    note: {
      pt: 'Use para consultar os componentes MEP (aparelhos, tubos, conexões, eletrodutos, caixas, pontos, quadro, dutos, eletrocalhas), filtrando por nível, domínio, categoria ou família.',
      en: 'Use to query MEP components (fixtures, pipes, fittings, conduits, boxes, points, board, ducts, trays), filtered by level, domain, category or family.',
    },
    description: {
      pt: 'Lista componentes MEP com id, família, tipo, nível, posição, domínio, categoria e portas abertas; paginado.',
      en: 'Lists MEP components with id, family, type, level, position, domain, category and open ports; paginated.',
    },
    params: PARAMS_INSTALACOES_LISTAR,
    headless: true,
    mutates: false,
    run: executarInstalacoesListar,
  },
  {
    id: 'instalacoes.diagnosticar',
    group: 'query',
    title: { pt: 'Diagnosticar rede de instalações', en: 'Diagnose MEP network' },
    note: {
      pt: 'Use para verificar ligações abertas, incompatíveis, afastadas ou bitolas incoerentes na rede; filtre por nível, domínio, código ou só portas abertas.',
      en: 'Use to check open, incompatible, detached connections or inconsistent pipe sizes; filter by level, domain, code or open ports only.',
    },
    description: {
      pt: 'Devolve o resultado de diagnosticarRede (mesmo motor de Verificar rede), com filtros leves.',
      en: 'Returns the diagnosticarRede result (same engine as Check Network), with light filters.',
    },
    params: PARAMS_INSTALACOES_DIAGNOSTICAR,
    headless: true,
    mutates: false,
    run: executarInstalacoesDiagnosticar,
  },
  {
    id: 'circuito.listar',
    group: 'query',
    title: { pt: 'Listar circuitos', en: 'List circuits' },
    note: {
      pt: 'Use para consultar circuitos, pontos, potências (VA), totais por circuito e por quadro e pontos órfãos.',
      en: 'Use to query circuits, points, loads (VA), totals per circuit and board, and orphan points.',
    },
    description: {
      pt: 'Lista os circuitos do projeto com pontos, totais e quadros (consultarCircuitos).',
      en: 'Lists project circuits with points, totals and boards (consultarCircuitos).',
    },
    params: PARAMS_CIRCUITO_LISTAR,
    headless: true,
    mutates: false,
    run: executarCircuitoListar,
  },
];

export const instalacoesActions: readonly ActionDef[] = [
  ...criacao,
  ...tubosActions,
  ...edicao,
  ...consultas,
];

export { PARAMS_TUBO };
export type { ActionResult, JsonValue };
