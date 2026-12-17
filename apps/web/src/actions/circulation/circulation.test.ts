import { describe, expect, it } from 'vitest';
import {
  ActionError,
  createActionRegistry,
  type ActionContext,
  type JsonValue,
  type ProjectSnapshot,
} from '@hestia/action-api';
import { resolveStairOne } from '@hestia/engine';
import {
  applyCommand,
  createEmptyProject,
  isStair,
  validateProject,
  type Command,
  type Project,
} from '@hestia/model';
import { circulationActions } from './index.ts';

const registry = createActionRegistry(circulationActions);

interface Cenario {
  readonly base: Project;
  readonly comandos: Command[];
  run(id: string, params: Readonly<Record<string, JsonValue>>): Promise<{ id?: string; comandos: readonly Command[] }>;
}

function cenario(): Cenario {
  const base = createEmptyProject('teste');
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
    comandos,
    async run(id, params) {
      const saida = await registry.run(id, params, ctx());
      const gerados = (saida.commands ?? []) as readonly Command[];
      for (const comando of gerados) applyCommand(ensaio, comando);
      comandos.push(...gerados);
      const resultado = saida.result;
      const idNovo =
        typeof resultado === 'object' && resultado !== null && !Array.isArray(resultado) && typeof resultado.id === 'string'
          ? resultado.id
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

function semErrosNovos(antes: Project, depois: Project): void {
  const velhos = erros(antes);
  expect([...erros(depois)].filter((chave) => !velhos.has(chave))).toEqual([]);
}

describe('circulationActions: catálogo', () => {
  it('expõe as três ações headless de modelagem', () => {
    expect(circulationActions.map((a) => a.id).sort()).toEqual(['escada.criar', 'guardacorpo.criar', 'rampa.criar']);
    for (const acao of circulationActions) {
      expect(acao.group).toBe('model');
      expect(acao.headless).toBe(true);
      expect(acao.mutates).toBe(true);
      expect(acao.params?.type).toBe('object');
    }
  });
});

describe('circulação pelo canal de ações', () => {
  it('cria escada reta, rampa reta e guarda-corpo e valida o projeto', async () => {
    const c = cenario();

    const escada = await c.run('escada.criar', {
      levelId: 'lv_0',
      base: { x: 1, y: 2 },
      width: 1.2,
      rotation: Math.PI / 2,
    });
    expect(escada.id).toBe('st_1');
    const cmdEscada = escada.comandos[0] as Extract<Command, { type: 'addStair' }>;
    expect(escada.comandos.map((x) => x.type)).toEqual(['addStair']);
    expect(cmdEscada.stair).toMatchObject({
      id: 'st_1',
      kind: 'stair',
      levelId: 'lv_0',
      typeId: 'stt_monolitica',
      topLevelId: 'lv_1',
      baseOffset: 0,
      topOffset: 0,
      height: 2.8,
      openingMode: 'headroom',
      mark: '',
    });
    expect(cmdEscada.stair.components).toHaveLength(1);
    const lance = cmdEscada.stair.components[0]!;
    expect(lance.kind).toBe('run');
    if (lance.kind === 'run') {
      // 3 m entre lv_0 e lv_1 com espelho máximo de 0,18 m: 17 espelhos.
      expect(lance.risers).toHaveLength(17);
      expect(lance.boundaryLeft).toHaveLength(1);
      expect(lance.boundaryRight).toHaveLength(1);
      expect(lance.generatedBy).toBe('straight');
      const [a, b] = lance.risers as [(typeof lance.risers)[number], (typeof lance.risers)[number]];
      expect((a.a.x + a.b.x) / 2).toBeCloseTo(1, 9);
      expect((a.a.y + a.b.y) / 2).toBeCloseTo(2, 9);
      // rotation π/2: o lance sobe em +y.
      expect(Math.max(b.a.y, b.b.y)).toBeGreaterThan(2);
    }

    const rampa = await c.run('rampa.criar', { levelId: 'lv_0', base: { x: 3, y: 3 }, width: 1.5 });
    expect(rampa.id).toMatch(/^rp_\d+$/);
    const cmdRampa = rampa.comandos[0] as Extract<Command, { type: 'addRamp' }>;
    expect(rampa.comandos.map((x) => x.type)).toEqual(['addRamp']);
    expect(cmdRampa.ramp).toMatchObject({
      id: rampa.id,
      kind: 'ramp',
      levelId: 'lv_0',
      typeId: 'rmt_concreto_padrao',
      topLevelId: 'lv_1',
      shape: 'straight',
      inputMode: 'slope',
      turn: 'left',
      mark: '',
    });
    expect(cmdRampa.ramp.slopeTarget).toBeCloseTo(1 / 12, 9);
    for (const componente of cmdRampa.ramp.components) {
      if (componente.kind === 'run') {
        expect(componente.risers).toHaveLength(2);
        expect(componente.generatedBy).toBe('straight');
      }
    }
    expect(cmdRampa.ramp.components.filter((x) => x.kind === 'landing')).toHaveLength(3);

    const gc = await c.run('guardacorpo.criar', {
      levelId: 'lv_0',
      path: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 2 },
      ],
      height: 1.2,
    });
    expect(gc.id).toMatch(/^gc_\d+$/);
    const cmdGc = gc.comandos[0] as Extract<Command, { type: 'addGuardaCorpo' }>;
    expect(gc.comandos.map((x) => x.type)).toEqual(['addGuardaCorpo']);
    expect(cmdGc.guardaCorpo).toMatchObject({
      id: gc.id,
      kind: 'railing',
      levelId: 'lv_0',
      typeId: 'gct_balaustres',
      altura: 1.2,
      cotaBase: 0,
      deslocamento: null,
      inverter: false,
    });
    const hospedeiro = cmdGc.guardaCorpo.hospedeiro;
    expect(hospedeiro.tipo).toBe('manual');
    if (hospedeiro.tipo === 'manual') {
      expect(hospedeiro).toMatchObject({ uso: 'livre', fechado: false, ladoDeslocamento: 'esquerdo' });
      expect(hospedeiro.caminho).toEqual([
        { x: 0, y: 0, dz: 0 },
        { x: 4, y: 0, dz: 0 },
        { x: 4, y: 2, dz: 0 },
      ]);
    }

    // A ação nunca aplicou nada no projeto de origem.
    expect(Object.keys(c.base.elements)).toEqual([]);
    expect(c.comandos.map((x) => x.type)).toEqual(['addStair', 'addRamp', 'addGuardaCorpo']);

    const depois = structuredClone(c.base);
    for (const comando of c.comandos) applyCommand(depois, comando);
    expect(Object.values(depois.elements).map((e) => e.kind)).toEqual(['stair', 'ramp', 'railing']);
    semErrosNovos(c.base, depois);
  });

  it('fecha o laço do guarda-corpo e usa a altura do tipo quando omitida', async () => {
    const c = cenario();
    const gc = await c.run('guardacorpo.criar', {
      levelId: 'lv_0',
      typeId: 'gct_vidro',
      path: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 2 },
        { x: 0, y: 2 },
      ],
      fechado: true,
    });
    expect(gc.id).toMatch(/^gc_\d+$/);
    const cmd = gc.comandos[0] as Extract<Command, { type: 'addGuardaCorpo' }>;
    expect(cmd.guardaCorpo).toMatchObject({ typeId: 'gct_vidro', altura: null });
    expect(cmd.guardaCorpo.hospedeiro.tipo).toBe('manual');
    if (cmd.guardaCorpo.hospedeiro.tipo === 'manual') {
      expect(cmd.guardaCorpo.hospedeiro.fechado).toBe(true);
      expect(cmd.guardaCorpo.hospedeiro.caminho).toHaveLength(4);
    }
    const depois = structuredClone(c.base);
    applyCommand(depois, cmd);
    semErrosNovos(c.base, depois);
  });

  it('aceita comprimento explícito no lance da escada e na rampa', async () => {
    const c = cenario();
    const escada = await c.run('escada.criar', {
      levelId: 'lv_0',
      base: { x: 0, y: 0 },
      width: 1,
      length: 4.48,
    });
    const cmdEscada = escada.comandos[0] as Extract<Command, { type: 'addStair' }>;
    expect(cmdEscada.stair.components[0]!.kind).toBe('run');

    const rampa = await c.run('rampa.criar', {
      levelId: 'lv_0',
      base: { x: 5, y: 0 },
      length: 6,
    });
    const cmdRampa = rampa.comandos[0] as Extract<Command, { type: 'addRamp' }>;
    expect(cmdRampa.ramp).toMatchObject({ inputMode: 'length', slopeTarget: null });
    expect(cmdRampa.ramp.components).toHaveLength(1);
  });
});

describe('recusas da circulação', () => {
  it('recusa nível e tipo inexistentes nas três ações', async () => {
    const c = cenario();
    const semNivel = await erroDe(c.run('escada.criar', { levelId: 'lv_99', base: { x: 0, y: 0 } }));
    expect(semNivel.code).toBe('not_found');
    expect(semNivel.details).toMatchObject({ levelId: 'lv_99' });

    const semTipoEscada = await erroDe(
      c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, typeId: 'stt_99' }),
    );
    expect(semTipoEscada.code).toBe('not_found');
    expect(semTipoEscada.details).toMatchObject({ typeId: 'stt_99' });

    const semTipoRampa = await erroDe(
      c.run('rampa.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, typeId: 'rmt_99' }),
    );
    expect(semTipoRampa.code).toBe('not_found');

    const semNivelGc = await erroDe(c.run('guardacorpo.criar', { levelId: 'lv_99', path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }));
    expect(semNivelGc.code).toBe('not_found');
    expect(semNivelGc.details).toMatchObject({ levelId: 'lv_99' });

    const semTipoGc = await erroDe(
      c.run('guardacorpo.criar', { levelId: 'lv_0', typeId: 'gct_99', path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }),
    );
    expect(semTipoGc.code).toBe('not_found');
    expect(semTipoGc.details).toMatchObject({ typeId: 'gct_99' });
  });

  it('recusa geometria inválida da escada e da rampa', async () => {
    const c = cenario();
    const pisoCurto = await erroDe(c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, length: 0.1 }));
    expect(pisoCurto.code).toBe('invalid_params');

    // lv_1 é o nível mais alto: sem nível acima, o topo vem de `height`.
    const espelhosInsuficientes = await erroDe(c.run('escada.criar', { levelId: 'lv_1', base: { x: 0, y: 0 }, height: 0.1 }));
    expect(espelhosInsuficientes.code).toBe('invalid_params');

    const topoAbaixo = await erroDe(c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, baseOffset: 5 }));
    expect(topoAbaixo.code).toBe('invalid_params');

    const rampaCurta = await erroDe(c.run('rampa.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, length: 0.1 }));
    expect(rampaCurta.code).toBe('invalid_params');

    const doisModos = await erroDe(c.run('rampa.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, length: 4, slope: 0.1 }));
    expect(doisModos.code).toBe('invalid_params');
    expect(doisModos.message).toContain('length');
  });

  it('recusa caminho inválido do guarda-corpo', async () => {
    const c = cenario();
    const umPonto = await erroDe(c.run('guardacorpo.criar', { levelId: 'lv_0', path: [{ x: 0, y: 0 }] }));
    expect(umPonto.code).toBe('invalid_params');

    const repetido = await erroDe(
      c.run('guardacorpo.criar', {
        levelId: 'lv_0',
        path: [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
      }),
    );
    expect(repetido.code).toBe('invalid_params');

    const lacoCurto = await erroDe(
      c.run('guardacorpo.criar', {
        levelId: 'lv_0',
        path: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
        fechado: true,
      }),
    );
    expect(lacoCurto.code).toBe('invalid_params');

    const primeiraRepetida = await erroDe(
      c.run('guardacorpo.criar', {
        levelId: 'lv_0',
        path: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 2, y: 2 },
          { x: 0, y: 0 },
        ],
        fechado: true,
      }),
    );
    expect(primeiraRepetida.code).toBe('invalid_params');
  });

  it('recusa campo extra e altura fora da faixa', async () => {
    const c = cenario();
    const extra = await erroDe(
      c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, cor: 'azul' }),
    );
    expect(extra.code).toBe('invalid_params');

    const alturaZero = await erroDe(
      c.run('guardacorpo.criar', { levelId: 'lv_0', path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], height: 0 }),
    );
    expect(alturaZero.code).toBe('invalid_params');
  });
});

describe('escada.criar completa (formatos com patamar, leque e caracol)', () => {
  const casos: Array<{
    formato: string;
    landings: number;
    runs: number;
    generator: string;
    extra: Readonly<Record<string, JsonValue>>;
  }> = [
    { formato: 'reta_patamar', landings: 1, runs: 2, generator: 'straight', extra: { width: 1.2, landingDepth: 1.2 } },
    { formato: 'L', landings: 1, runs: 2, generator: 'lshape', extra: { turn: 'right', width: 1.1 } },
    { formato: 'U', landings: 1, runs: 2, generator: 'ushape', extra: { turn: 'left', gap: 0.15 } },
    { formato: 'leque', landings: 0, runs: 3, generator: 'winder', extra: { turn: 'left', winderRisers: 3 } },
    { formato: 'caracol', landings: 0, runs: 1, generator: 'spiral', extra: { rInner: 0.25, rOuter: 1.1 } },
  ];

  it.each(casos)('cria escada $formato que vence exatamente o pé-direito sem erros', async ({ formato, landings, runs, generator, extra }) => {
    const c = cenario();
    const res = await c.run('escada.criar', {
      levelId: 'lv_0',
      base: { x: 2, y: 3 },
      formato,
      ...extra,
    });
    expect(res.id).toBe('st_1');
    const cmd = res.comandos[0] as Extract<Command, { type: 'addStair' }>;
    const lances = cmd.stair.components.filter((x) => x.kind === 'run');
    const patamares = cmd.stair.components.filter((x) => x.kind === 'landing');
    expect(lances).toHaveLength(runs);
    expect(patamares).toHaveLength(landings);
    if (formato === 'leque') {
      expect(lances[1]!.generatedBy).toBe('winder');
    } else {
      expect(lances[0]!.generatedBy).toBe(generator);
    }

    // Verifica diretamente aplicando num projeto limpo (c.base continua vazio):
    expect(Object.values(c.base.elements)).toEqual([]);
    const p = structuredClone(c.base);
    applyCommand(p, cmd);
    const stairAplicada = p.elements[cmd.stair.id];
    expect(isStair(stairAplicada)).toBe(true);
    const rs = isStair(stairAplicada) ? resolveStairOne(p, stairAplicada)! : null;
    expect(rs).not.toBeNull();
    // lv_0 (0 m) -> lv_1 (3 m): altura vence exatamente os 3 m entre pavimentos com espelho <= maxRiser.
    expect(rs!.baseZ).toBeCloseTo(0, 6);
    expect(rs!.topZ).toBeCloseTo(3, 6);
    expect(rs!.riserCount * rs!.riserHeight).toBeCloseTo(3, 6);
    expect(rs!.riserHeight).toBeLessThanOrEqual(p.stairTypes[cmd.stair.typeId]!.maxRiser + 1e-6);
    expect(rs!.issues.filter((i) => i.severity === 'error')).toEqual([]);
    semErrosNovos(c.base, p);
  });

  it('recusa parâmetros inválidos em formatos complexos', async () => {
    const c = cenario();
    const lCurto = await erroDe(c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, formato: 'L', width: 1.2, landingDepth: 0.9 }));
    expect(lCurto.code).toBe('invalid_params');

    const compNaoReto = await erroDe(c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, formato: 'U', length: 4 }));
    expect(compNaoReto.code).toBe('invalid_params');

    const rInternoMinimo = await erroDe(c.run('escada.criar', { levelId: 'lv_0', base: { x: 0, y: 0 }, formato: 'caracol', rInner: 0.02 }));
    expect(rInternoMinimo.code).toBe('invalid_params');
  });
});
