import { beforeEach, describe, expect, it } from 'vitest';
import { tipoDaFamiliaDeTubo } from '@hestia/engine';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, type Component, type Familia } from '@hestia/model';
import { createTool, opcoesEletroduto, opcoesTubo, type Tool, type ToolEnv, type ToolId } from '@hestia/tools';
import { DEFAULT_OPTIONS, useUi } from './state.ts';
import { iniciarTuboDaLigacao } from './tuboAqui.ts';

/*
 * L4: a alça de um ponto de ligação livre começa Tubo/Eletroduto naquele ponto, já com o DN e a família do sistema do ponto.
 */

const VASO = 'fam_vaso_sanitario';
const CAIXA = 'fam_caixa_passagem';

const familia = (id: string): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

function componente(id: string, familyId: string, x: number, y: number, z: number): Component {
  const fam = familia(familyId);
  const tipo = fam.tipos.find((t) => t.id === fam.tipoPadrao) ?? fam.tipos[0];
  return { id, kind: 'component', familyId, typeId: tipo?.id ?? null, levelId: 'lv_0', order: 0, x, y, z, rotation: 0, mirrored: false, values: { ...(tipo?.valores ?? {}) }, mark: id };
}

/** Editor falso: projeto real, ferramenta real e `setTool` que cria a ferramenta pedida (como o controlador). */
function editorFalso() {
  const store = new ProjectStore(createEmptyProject('t'));
  for (const id of [VASO, CAIXA]) store.exec({ type: 'upsertFamily', family: familia(id) });
  store.exec({ type: 'addComponent', component: componente('vaso1', VASO, 1, 2, 0) });
  store.exec({ type: 'addComponent', component: componente('cx1', CAIXA, 3, 2, 1.2) });
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => 'lv_0',
    selection: () => [],
    setSelection: () => {},
    exec: (c) => store.exec(c),
    transaction: (l, fn) => store.transaction(l, fn),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.01,
    say: () => {},
    done: () => {},
    options: () => useUi.getState().options,
  };
  const estado: { tool: Tool; id: ToolId } = { tool: createTool('select', env), id: 'select' };
  const ed = {
    get project() { return store.project; },
    get activeTool() { return estado.tool; },
    setTool: (id: ToolId) => { estado.id = id; estado.tool = createTool(id, env); estado.tool.start(); },
  };
  return { store, ed, estado };
}

beforeEach(() => {
  useUi.setState({ options: { ...DEFAULT_OPTIONS } });
  opcoesTubo.dn = 50;
  opcoesTubo.z = 0;
  opcoesTubo.familiaId = undefined;
  opcoesEletroduto.dn = 25;
  opcoesEletroduto.z = 0;
  opcoesEletroduto.familiaId = undefined;
});

describe('alça de ponto de ligação começa o traçado', () => {
  it('a porta de esgoto do vaso começa o Tubo com o DN e a família do sistema do ponto', () => {
    const { ed, estado } = editorFalso();
    expect(iniciarTuboDaLigacao(ed, 'vaso1', 'esgoto')).toBeNull();
    expect(estado.id).toBe('tubo');
    expect(opcoesTubo.dn).toBe(100);
    expect(opcoesTubo.z).toBeCloseTo(0, 6);
    const familiaEscolhida = useUi.getState().options.componentFamilyId;
    expect(familiaEscolhida).toBeDefined();
    expect(tipoDaFamiliaDeTubo(familiaEscolhida!)?.dominio).toBe('esgoto');
  });

  it('a porta de eletroduto da caixa começa o Eletroduto com o DN e a cota do ponto', () => {
    const { ed, estado } = editorFalso();
    expect(iniciarTuboDaLigacao(ed, 'cx1', 'd')).toBeNull();
    expect(estado.id).toBe('eletroduto');
    // O tipo padrão da caixa de passagem é DN 25; o DN vem do ponto de ligação.
    expect(opcoesEletroduto.dn).toBe(25);
    // Cota do ponto no mundo: a instância está em z = 1,2 m e a porta inferior da caixa fica em hInst = 2,00 m.
    expect(opcoesEletroduto.z).toBeCloseTo(3.2, 6);
  });

  it('ponto já usado ou inexistente devolve o motivo e não troca a ferramenta', () => {
    const { ed, estado } = editorFalso();
    expect(iniciarTuboDaLigacao(ed, 'vaso1', 'nao_existe')).toMatch(/não aceita|em uso/);
    expect(estado.id).toBe('select');
  });
});
