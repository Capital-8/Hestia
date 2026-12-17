import { describe, expect, it } from 'vitest';
import {
  ActionError,
  createActionRegistry,
  type ActionContext,
  type JsonValue,
  type ProjectSnapshot,
} from '@hestia/action-api';
import {
  applyCommand,
  createEmptyProject,
  makeLevel,
  validateProject,
  type Command,
  type Project,
} from '@hestia/model';
import { modelActions } from './index.ts';

const registry = createActionRegistry(modelActions);

interface Cenario {
  readonly base: Project;
  readonly ensaio: Project;
  readonly comandos: Command[];
  run(id: string, params: Readonly<Record<string, JsonValue>>): Promise<{ id?: string; comandos: readonly Command[] }>;
}

function cenario(): Cenario {
  const base = createEmptyProject('teste');
  base.levels.push(makeLevel({ id: 'lv_2', name: 'Cobertura', elevation: 6 }));
  const ensaio = structuredClone(base);
  const comandos: Command[] = [];
  let sequencia = 0;
  const ctx = (): ActionContext => ({
    sessionId: 'teste',
    pluginId: null,
    rev: 1,
    read: () => structuredClone(ensaio) as unknown as ProjectSnapshot,
    newId: (prefix) => `${prefix}_${++sequencia}`,
  });
  return {
    base,
    ensaio,
    comandos,
    async run(id, params) {
      const saida = await registry.run(id, params, ctx());
      const gerados = (saida.commands ?? []) as readonly Command[];
      for (const comando of gerados) applyCommand(ensaio, comando);
      comandos.push(...gerados);
      const resultado = saida.result;
      const primeiro = gerados[0];
      const idNovo =
        typeof resultado === 'object' && resultado !== null && !Array.isArray(resultado) && typeof resultado.id === 'string'
          ? resultado.id
          : primeiro && 'id' in primeiro && typeof primeiro.id === 'string'
            ? primeiro.id
            : undefined;
      return { ...(idNovo ? { id: idNovo } : {}), comandos: gerados };
    },
  };
}

async function erroDe(promessa: Promise<unknown>): Promise<ActionError> {
  try {
    await promessa;
  } catch (e) {
    if (e instanceof ActionError) return e;
    throw e;
  }
  throw new Error('esperava ActionError');
}

function erros(p: Project): Set<string> {
  return new Set(
    validateProject(p)
      .filter((i) => i.severity === 'error')
      .map((i) => `${i.code}:${i.elementId ?? ''}`),
  );
}

const CONTORNO_LOSANGO = [
  { x: -0.1, y: -0.1 },
  { x: 8.1, y: -0.1 },
  { x: 8.1, y: 6.1 },
  { x: -0.1, y: 6.1 },
];

describe('modelActions: catálogo', () => {
  it('expõe só ações headless e mutantes de modelagem', () => {
    expect(modelActions.map((a) => a.id).sort()).toEqual([
      'abertura.criar',
      'ambiente.completo',
      'ambiente.criar',
      'casa.criar',
      'cobertura.criar',
      'elemento.apagar',
      'forro.criar',
      'laje.criar',
      'parede.criar',
      'parede.editar',
      'piso.criar',
      'porta.posicionar',
      'sobrado.criar',
      'superficies.ambiente',
    ]);
    for (const acao of modelActions) {
      expect(acao.group).toBe('model');
      expect(acao.headless).toBe(true);
      expect(acao.mutates).toBe(true);
      expect(acao.params?.type).toBe('object');
    }
  });
});

describe('casa térrea pelo canal de ações', () => {
  it('cria 4 paredes, porta, janela, laje, telhado e ambiente sem aplicar no projeto vivo', async () => {
    const c = cenario();
    const altura = c.base.defaults.wallHeight;

    const paredes = [
      await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, levelId: 'lv_0' }),
      await c.run('parede.criar', { a: { x: 8, y: 0 }, b: { x: 8, y: 6 }, levelId: 'lv_0' }),
      await c.run('parede.criar', { a: { x: 8, y: 6 }, b: { x: 0, y: 6 }, levelId: 'lv_0' }),
      await c.run('parede.criar', { a: { x: 0, y: 6 }, b: { x: 0, y: 0 }, levelId: 'lv_0' }),
    ];
    expect(paredes.map((p) => p.id)).toEqual(['w_1', 'w_2', 'w_3', 'w_4']);

    const porta = await c.run('abertura.criar', {
      hostId: 'w_1',
      typeId: 'ot_p80',
      offset: 2.5,
      mark: 'P-01',
    });
    const janela = await c.run('abertura.criar', {
      hostId: 'w_3',
      typeId: 'ot_j120',
      offset: 3,
      flipFacing: true,
      mark: 'J-01',
    });
    expect([porta.id, janela.id]).toEqual(['o_5', 'o_6']);

    const laje = await c.run('laje.criar', { levelId: 'lv_0', contorno: CONTORNO_LOSANGO, typeId: 'ls_mac12' });
    const telhado = await c.run('cobertura.criar', {
      levelId: 'lv_2',
      contorno: [
        { x: -0.6, y: -0.6 },
        { x: 8.6, y: -0.6 },
        { x: 8.6, y: 6.6 },
        { x: -0.6, y: 6.6 },
      ],
      typeId: 'rt_ceramica',
      beiral: 0.5,
      params: { shape: 'hip', slopePercent: 30 },
    });
    const ambiente = await c.run('ambiente.criar', {
      levelId: 'lv_0',
      nome: 'Sala',
      contorno: [
        { x: 0.2, y: 0.2 },
        { x: 7.8, y: 0.2 },
        { x: 7.8, y: 5.8 },
        { x: 0.2, y: 5.8 },
      ],
    });
    expect([laje.id, telhado.id, ambiente.id]).toEqual(['sl_7', 'rf_8', 'rm_9']);

    // A ação nunca aplicou nada: o projeto de origem continua vazio.
    expect(Object.keys(c.base.elements)).toEqual([]);
    expect(c.comandos.map((x) => x.type)).toEqual([
      'addWall',
      'addWall',
      'addWall',
      'addWall',
      'addOpening',
      'addOpening',
      'addSlab',
      'addRoof',
      'addRoom',
    ]);

    const primeira = c.comandos[0] as Extract<Command, { type: 'addWall' }>;
    expect(primeira.wall).toMatchObject({
      id: 'w_1',
      kind: 'wall',
      typeId: 'wt_alv14',
      levelId: 'lv_0',
      a: { x: 0, y: 0 },
      b: { x: 8, y: 0 },
      baseOffset: 0,
      height: altura,
      topLevelId: null,
      topOffset: 0,
      locationLine: 'wallCenter',
      flipped: false,
      sag: 0,
      topProfile: null,
      mark: '',
      comments: '',
    });
    expect(primeira.wall.joinStart).toEqual({ kind: 'butt', flip: false });
    expect(primeira.wall.joinEnd).toEqual({ kind: 'butt', flip: false });

    const aberturaPorta = c.comandos[4] as Extract<Command, { type: 'addOpening' }>;
    expect(aberturaPorta.opening).toMatchObject({
      id: 'o_5',
      kind: 'door',
      typeId: 'ot_p80',
      hostId: 'w_1',
      offset: 2.5,
      flipHand: false,
      flipFacing: false,
      sillOverride: null,
      mark: 'P-01',
    });
    const aberturaJanela = c.comandos[5] as Extract<Command, { type: 'addOpening' }>;
    expect(aberturaJanela.opening).toMatchObject({ kind: 'window', hostId: 'w_3', offset: 3, flipFacing: true });

    const lajeCmd = c.comandos[6] as Extract<Command, { type: 'addSlab' }>;
    expect(lajeCmd.slab).toMatchObject({ id: 'sl_7', levelId: 'lv_0', typeId: 'ls_mac12', holes: [], heightOffset: 0, slope: null });
    expect(lajeCmd.slab.boundary).toHaveLength(4);

    const telhadoCmd = c.comandos[7] as Extract<Command, { type: 'addRoof' }>;
    expect(telhadoCmd.roof).toMatchObject({
      id: 'rf_8',
      levelId: 'lv_2',
      typeId: 'rt_ceramica',
      shape: 'hip',
      slopePercent: 30,
      heightOffset: 0,
      edgeOverhangs: [0.5, 0.5, 0.5, 0.5],
      joinOthers: true,
      rafterCut: 'plumb',
    });
    expect(telhadoCmd.roof.boundary).toHaveLength(4);
    expect(telhadoCmd.roof.edgeSlopes).toHaveLength(4);

    const ambienteCmd = c.comandos[8] as Extract<Command, { type: 'addRoom' }>;
    expect(ambienteCmd.room).toMatchObject({ id: 'rm_9', levelId: 'lv_0', name: 'Sala', number: '1', kind: 'room' });
    expect(ambienteCmd.room.point.x).toBeGreaterThan(0.2);
    expect(ambienteCmd.room.point.x).toBeLessThan(7.8);

    const antes = erros(c.base);
    const projeto = structuredClone(c.base);
    for (const comando of c.comandos) applyCommand(projeto, comando);
    const depois = erros(projeto);
    expect([...depois].filter((chave) => !antes.has(chave))).toEqual([]);
    expect(Object.values(projeto.elements)).toHaveLength(9);
  });
});

describe('recusas', () => {
  it('recusa nível e tipo inexistentes e parede de comprimento nulo', async () => {
    const c = cenario();
    const semNivel = await erroDe(c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_99' }));
    expect(semNivel.code).toBe('not_found');
    expect(semNivel.details).toMatchObject({ levelId: 'lv_99' });

    const semTipo = await erroDe(
      c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0', typeId: 'wt_nao_existe' }),
    );
    expect(semTipo.code).toBe('not_found');

    const degenerada = await erroDe(c.run('parede.criar', { a: { x: 1, y: 1 }, b: { x: 1, y: 1 }, levelId: 'lv_0' }));
    expect(degenerada.code).toBe('invalid_params');

    const campoExtra = await erroDe(
      c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, levelId: 'lv_0', cor: 'azul' }),
    );
    expect(campoExtra.code).toBe('invalid_params');
  });

  it('recusa parede sobre outra de mesmo eixo e altura, e topo na base ou abaixo (regras da ferramenta 0.2.8)', async () => {
    const c = cenario();
    await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0' });
    const sobre = await erroDe(c.run('parede.criar', { a: { x: 1, y: 0 }, b: { x: 3, y: 0 }, levelId: 'lv_0' }));
    expect(sobre.code).toBe('invalid_params');
    expect(sobre.details).toMatchObject({ conflictWallId: 'w_1' });
    const topo = await erroDe(c.run('parede.criar', { a: { x: 0, y: 3 }, b: { x: 4, y: 3 }, levelId: 'lv_0', topLevelId: 'lv_0' }));
    expect(topo.details).toMatchObject({ issue: 'below-base' });
    // Empilhada (faixas de cota disjuntas) convive.
    const empilhada = await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_2' });
    expect(empilhada.id).toBeTruthy();
  });

  it('aceita porta e janela em parede curva e inclinada ao mesmo tempo (suportada desde a 0.3.0)', async () => {
    const c = cenario();
    await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, levelId: 'lv_0' });
    const w = c.ensaio.elements['w_1'] as { sag?: number; tilt?: number };
    w.sag = 0.5;
    w.tilt = 10;
    const porta = await c.run('abertura.criar', { hostId: 'w_1', typeId: 'ot_p80' });
    expect(porta.id).toBeTruthy();
    const janela = await c.run('abertura.criar', { hostId: 'w_1', typeId: 'ot_j120', offset: 4.5 });
    expect(janela.id).toBeTruthy();
  });

  it('recusa abertura fora da parede, hospedeira que não é parede e tipo inexistente', async () => {
    const c = cenario();
    await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0' });

    const fora = await erroDe(c.run('abertura.criar', { hostId: 'w_1', typeId: 'ot_p80', offset: 0.1 }));
    expect(fora.code).toBe('invalid_params');
    expect(fora.details).toMatchObject({ hostId: 'w_1', offset: 0.1 });

    const semHospedeira = await erroDe(c.run('abertura.criar', { hostId: 'nao_existe', typeId: 'ot_p80' }));
    expect(semHospedeira.code).toBe('not_found');

    await c.run('laje.criar', { levelId: 'lv_0', contorno: CONTORNO_LOSANGO });
    const naoParede = await erroDe(c.run('abertura.criar', { hostId: 'sl_2', typeId: 'ot_p80' }));
    expect(naoParede.code).toBe('not_found');

    const semTipo = await erroDe(c.run('abertura.criar', { hostId: 'w_1', typeId: 'ot_nao_existe' }));
    expect(semTipo.code).toBe('not_found');

    await c.run('parede.criar', { a: { x: 0, y: 2 }, b: { x: 1, y: 2 }, levelId: 'lv_0' });
    const naoCabe = await erroDe(
      c.run('abertura.criar', { hostId: 'w_3', typeId: 'ot_p160', offset: 0.5 }),
    );
    expect(naoCabe.code).toBe('invalid_params');
  });

  it('recusa contorno inválido em laje, piso, forro, telhado e ambiente', async () => {
    const c = cenario();
    const doisPontos = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ];
    for (const id of ['laje.criar', 'piso.criar', 'forro.criar', 'cobertura.criar', 'ambiente.criar']) {
      const params: Record<string, JsonValue> = { levelId: 'lv_0', contorno: doisPontos };
      if (id === 'ambiente.criar') params.nome = 'Sala';
      const e = await erroDe(c.run(id, params));
      expect(e.code, id).toBe('invalid_params');
    }

    const repetido = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 2 },
    ];
    const e = await erroDe(c.run('laje.criar', { levelId: 'lv_0', contorno: repetido }));
    expect(e.code).toBe('invalid_params');

    const semArea = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    expect((await erroDe(c.run('piso.criar', { levelId: 'lv_0', contorno: semArea }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('forro.criar', { levelId: 'lv_0', contorno: semArea }))).code).toBe('invalid_params');
  });

  it('recusa tipo inexistente nas superfícies e nível inexistente no telhado', async () => {
    const c = cenario();
    const semTipo = await erroDe(c.run('laje.criar', { levelId: 'lv_0', contorno: CONTORNO_LOSANGO, typeId: 'ls_99' }));
    expect(semTipo.code).toBe('not_found');
    const semNivel = await erroDe(c.run('cobertura.criar', { levelId: 'lv_99', contorno: CONTORNO_LOSANGO }));
    expect(semNivel.code).toBe('not_found');
    const semTipoTelhado = await erroDe(
      c.run('cobertura.criar', { levelId: 'lv_2', contorno: CONTORNO_LOSANGO, typeId: 'rt_99' }),
    );
    expect(semTipoTelhado.code).toBe('not_found');
  });

  it('o ensaio do telhado recusa direção não unitária', async () => {
    const c = cenario();
    const e = await erroDe(
      c.run('cobertura.criar', {
        levelId: 'lv_2',
        contorno: CONTORNO_LOSANGO,
        params: { shape: 'gable', dir: { x: 2, y: 0 } },
      }),
    );
    expect(e.code).toBe('invalid_params');
    expect(e.message).toContain('verificação');
  });

  it('recusa apagar id inexistente e editar parede inexistente ou com patch vazio', async () => {
    const c = cenario();
    const apagar = await erroDe(c.run('elemento.apagar', { ids: ['w_nao_existe'] }));
    expect(apagar.code).toBe('not_found');

    const editar = await erroDe(c.run('parede.editar', { id: 'w_nao_existe', patch: { height: 3 } }));
    expect(editar.code).toBe('not_found');

    await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0' });
    const vazio = await erroDe(c.run('parede.editar', { id: 'w_1', patch: {} }));
    expect(vazio.code).toBe('invalid_params');
    const semAltura = await erroDe(c.run('parede.editar', { id: 'w_1', patch: { height: 0 } }));
    expect(semAltura.code).toBe('invalid_params');
  });
});

describe('lote único: parede e abertura', () => {
  it('abertura.criar aceita hostWall do mesmo lote, antes de a parede existir no projeto', async () => {
    const base = createEmptyProject('teste');
    let sequencia = 0;
    const ctx: ActionContext = {
      sessionId: 'teste',
      pluginId: null,
      rev: 1,
      read: () => structuredClone(base) as unknown as ProjectSnapshot,
      newId: (prefixo) => `${prefixo}_${++sequencia}`,
    };
    const parede = await registry.run(
      'parede.criar',
      { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0' },
      ctx,
    );
    const addWall = (parede.commands ?? [])[0] as { wall?: { id: string; a: { x: number; y: number }; b: { x: number; y: number } } };
    expect(addWall.wall).toBeDefined();
    const paredeCmd = addWall.wall!;
    const abertura = await registry.run(
      'abertura.criar',
      { hostWall: { id: paredeCmd.id, a: paredeCmd.a, b: paredeCmd.b }, typeId: 'ot_p80' },
      ctx,
    );
    const copia = structuredClone(base);
    for (const comando of [...(parede.commands ?? []), ...(abertura.commands ?? [])]) applyCommand(copia, comando as Command);
    expect(validateProject(copia)).toEqual([]);
    expect((abertura.commands ?? [])[0]).toMatchObject({ type: 'addOpening', opening: { hostId: paredeCmd.id } });
  });
});

describe('edição e remoção', () => {
  it('edita campos seguros da parede e apaga um lote de elementos', async () => {
    const c = cenario();
    await c.run('parede.criar', { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0' });
    const edicao = await c.run('parede.editar', {
      id: 'w_1',
      patch: { height: 3.2, mark: 'P-EDITADA', topLevelId: 'lv_1', flipped: true },
    });
    const comando = edicao.comandos[0] as Extract<Command, { type: 'updateElements' }>;
    expect(comando).toMatchObject({
      type: 'updateElements',
      ids: ['w_1'],
      patch: { height: 3.2, mark: 'P-EDITADA', topLevelId: 'lv_1', flipped: true },
    });
    expect((await c.run('elemento.apagar', { ids: ['w_1', 'w_1'] })).comandos[0]).toEqual({
      type: 'deleteElements',
      ids: ['w_1'],
    });
  });
});

describe('superfícies pelas paredes (face, não eixo)', () => {
  async function salaComParedes(c: Cenario): Promise<string> {
    const cantos = [
      [{ x: 0, y: 0 }, { x: 8, y: 0 }],
      [{ x: 8, y: 0 }, { x: 8, y: 6 }],
      [{ x: 8, y: 6 }, { x: 0, y: 6 }],
      [{ x: 0, y: 6 }, { x: 0, y: 0 }],
    ] as const;
    for (const [a, b] of cantos) await c.run('parede.criar', { a, b, levelId: 'lv_0', typeId: 'wt_alv14' });
    const sala = await c.run('ambiente.criar', {
      levelId: 'lv_0',
      nome: 'Sala',
      contorno: [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 5 }, { x: 1, y: 5 }],
    });
    return sala.id ?? '';
  }

  const caixa = (anel: readonly { x: number; y: number }[]): { x0: number; x1: number; y0: number; y1: number } => ({
    x0: Math.min(...anel.map((q) => q.x)),
    x1: Math.max(...anel.map((q) => q.x)),
    y0: Math.min(...anel.map((q) => q.y)),
    y1: Math.max(...anel.map((q) => q.y)),
  });

  it('laje por perímetro usa a face EXTERNA das paredes (fora do eixo) e acompanha as paredes', async () => {
    const c = cenario();
    await salaComParedes(c);
    const laje = await c.run('laje.criar', { levelId: 'lv_0', modo: 'perimetro' });
    const comando = laje.comandos[0] as Extract<Command, { type: 'addSlab' }>;
    const b = caixa(comando.slab.boundary);
    // alv14 = 18,4 cm no total: a face externa fica 9,2 cm além do eixo, não no eixo (0..8 x 0..6).
    expect(b.x0).toBeLessThan(-0.05);
    expect(b.x0).toBeGreaterThan(-0.15);
    expect(b.x1).toBeGreaterThan(8.05);
    expect(b.y0).toBeLessThan(-0.05);
    expect(b.y1).toBeGreaterThan(6.05);
    expect(comando.slab.outlineSource).toMatchObject({ mode: 'perimeter', linked: true });
  });

  it('piso por ambiente usa a face INTERNA (dentro do eixo) e o forro acompanha o ambiente', async () => {
    const c = cenario();
    const sala = await salaComParedes(c);
    const piso = await c.run('piso.criar', { levelId: 'lv_0', modo: 'ambiente', ambienteId: sala });
    const pf = piso.comandos[0] as Extract<Command, { type: 'addFloor' }>;
    const b = caixa(pf.floor.boundary);
    expect(b.x0).toBeGreaterThan(0.05);
    expect(b.x1).toBeLessThan(7.95);
    expect(b.y0).toBeGreaterThan(0.05);
    expect(b.y1).toBeLessThan(5.95);
    const forro = await c.run('forro.criar', { levelId: 'lv_0', modo: 'ambiente', ambienteId: sala });
    const cf = forro.comandos[0] as Extract<Command, { type: 'addCeiling' }>;
    expect(cf.ceiling.roomId).toBe(sala);
  });

  it('telhado por perímetro parte da face externa; sem paredes ou sem contorno, recusa com o motivo', async () => {
    const c = cenario();
    await salaComParedes(c);
    const tel = await c.run('cobertura.criar', { levelId: 'lv_0', modo: 'perimetro', beiral: 0.5, params: { shape: 'gable' } });
    const cr = tel.comandos[0] as Extract<Command, { type: 'addRoof' }>;
    expect(caixa(cr.roof.boundary).x0).toBeLessThan(-0.05);

    const vazio = cenario();
    expect((await erroDe(vazio.run('laje.criar', { levelId: 'lv_0', modo: 'perimetro' }))).message).toMatch(/paredes/);
    expect((await erroDe(vazio.run('piso.criar', { levelId: 'lv_0' }))).message).toMatch(/contorno/);
    expect((await erroDe(c.run('piso.criar', { levelId: 'lv_0', modo: 'ambiente', ambienteId: 'rm_nao_existe' }))).code).toBe('not_found');
    expect((await erroDe(c.run('piso.criar', { levelId: 'lv_0', modo: 'perimetro', contorno: CONTORNO_LOSANGO }))).message).toMatch(/OU/);
  });

  it('piso sobreLaje apoia o piso na face de cima da laje: sem aviso de sobreposição laje×piso', async () => {
    const c = cenario();
    const sala = await salaComParedes(c);
    await c.run('laje.criar', { levelId: 'lv_0', modo: 'perimetro' });
    // Mesmo nível, sem apoiar: o modelo avisa (é o que a IA fazia).
    const ruim = cenario();
    const salaRuim = await salaComParedes(ruim);
    await ruim.run('laje.criar', { levelId: 'lv_0', modo: 'perimetro' });
    await ruim.run('piso.criar', { levelId: 'lv_0', modo: 'ambiente', ambienteId: salaRuim, typeId: 'ft_acab' });
    expect([...validateProject(ruim.ensaio).map((i) => i.code)]).toContain('slab-floor-overlap');

    const piso = await c.run('piso.criar', { levelId: 'lv_0', modo: 'ambiente', ambienteId: sala, typeId: 'ft_acab', sobreLaje: true });
    const pf = piso.comandos[0] as Extract<Command, { type: 'addFloor' }>;
    expect(pf.floor.heightOffset).toBeCloseTo(0.04, 3);
    expect(validateProject(c.ensaio).map((i) => i.code)).not.toContain('slab-floor-overlap');
  });

  it('o contorno literal continua valendo', async () => {
    const c = cenario();
    const laje = await c.run('laje.criar', { levelId: 'lv_0', contorno: CONTORNO_LOSANGO });
    const comando = laje.comandos[0] as Extract<Command, { type: 'addSlab' }>;
    expect(comando.slab.boundary).toHaveLength(4);
    expect(comando.slab.outlineSource).toBeUndefined();
  });
});
