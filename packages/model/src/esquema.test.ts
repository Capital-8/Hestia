import { describe, expect, it } from 'vitest';
import { makeWall, DEFAULT_OPENING_TYPES, DEFAULT_STAIR_TYPES, ProjectStore, createEmptyProject, makeLot, makeMass, makeStair, makeTerrain, makeTerrainRegion, secaoCirculo, migrateProject, openingFamilyOf, SCHEMA_VERSION, type Project } from './index.ts';

/** Projeto no formato da versão 5: sem os campos acrescentados em 6. */
function legacyV5(): Record<string, unknown> {
  const p = JSON.parse(JSON.stringify(createEmptyProject())) as {
    schemaVersion: number;
    settings: unknown;
    wallTypes: Record<string, Record<string, unknown>>;
    openingTypes: Record<string, Record<string, unknown>>;
  };
  p.schemaVersion = 5;
  p.settings = { joinTolerance: 0.02 };
  for (const t of Object.values(p.wallTypes)) {
    delete t.cost;
    delete t.thermalU;
    delete t.acousticRw;
    delete t.fireRating;
    delete t.manufacturer;
  }
  for (const t of Object.values(p.openingTypes)) delete t.plan;
  delete p.openingTypes.ot_vao90;
  return p;
}

describe('vão livre e símbolos de planta', () => {
  it('o tipo padrão Vão livre 90 x 210 é porta sem folha, com fechamento herdado', () => {
    const t = DEFAULT_OPENING_TYPES.find((x) => x.id === 'ot_vao90');
    expect(t).toMatchObject({ kind: 'door', leaves: 0, closure: 'inherit', width: 0.9, height: 2.1 });
  });
  it('cada porta e janela padrão tem uma família de abertura válida', () => {
    // O catálogo cresceu com as famílias de correr, pivotante, fixa e vão livre: a regra passou a ser a do modelo —
    // todo tipo padrão precisa ter família em `OPENING_FAMILIES` (antes o teste fixava o par plano × folhas antigo).
    for (const t of DEFAULT_OPENING_TYPES) expect(openingFamilyOf(t)).not.toBeNull();
  });
});

describe('migração 5 → 6', () => {
  it('acrescenta custo e desempenho vazios aos tipos de parede', () => {
    const m = migrateProject(legacyV5());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    for (const t of Object.values(m.wallTypes)) {
      expect(t).toMatchObject({ cost: 0, thermalU: null, acousticRw: null, fireRating: null, manufacturer: '' });
    }
  });
  it('deriva o símbolo de planta das folhas e da família', () => {
    const m = migrateProject(legacyV5());
    expect(m.openingTypes.ot_p80!.plan).toBe('swing');
    expect(m.openingTypes.ot_p160!.plan).toBe('double');
    expect(m.openingTypes.ot_j120!.plan).toBe('sliding');
    expect(m.openingTypes.ot_j60!.plan).toBe('casement');
    expect(migrateProject({ ...legacyV5(), openingTypes: { w0: { id: 'w0', kind: 'window', leaves: 0 } } }).openingTypes.w0!.plan).toBe('fixed');
  });
  it('configurações novas começam desligadas e no nível médio', () => {
    const m = migrateProject(legacyV5());
    expect(m.settings).toMatchObject({ joinTolerance: 0.02, showTags: false, debugJoins: false, detail: 'medium' });
  });
  it('projeto novo já traz os campos com os mesmos defaults', () => {
    const p = createEmptyProject();
    expect(p.settings).toMatchObject({ showTags: false, debugJoins: false, detail: 'medium' });
    expect(p.wallTypes.wt_alv14).toMatchObject({ cost: 0, thermalU: null, manufacturer: '' });
  });
});

describe('migração 10 → 11 (Esquadro removido)', () => {
  /** Projeto v10 com uma parede de junção esquadro (ponta inicial) e uma em esquadria (ponta final). */
  function legacyV10(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown> & { elements: Record<string, unknown> };
    p.schemaVersion = 10;
    const base = { id: 'w', kind: 'wall', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, noJoinStart: false, noJoinEnd: false };
    p.elements = {
      w: { ...base, joinStart: { kind: 'square', flip: true }, joinEnd: { kind: 'miter', flip: false } },
    };
    return p;
  }

  it('junção esquadro vira encosto e mantém a ordem (flip)', () => {
    const m = migrateProject(legacyV10());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const w = m.elements.w as unknown as { joinStart: unknown; joinEnd: unknown };
    expect(w.joinStart).toEqual({ kind: 'butt', flip: true });
  });
  it('esquadria e encosto já salvos não mudam', () => {
    const m = migrateProject(legacyV10());
    const w = m.elements.w as unknown as { joinEnd: unknown };
    expect(w.joinEnd).toEqual({ kind: 'miter', flip: false });
  });
});

describe('migração 11 → 12 (escadas)', () => {
  /** Projeto no formato da versão 11: sem tipos de escada. */
  function legacyV11(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown>;
    p.schemaVersion = 11;
    delete p.stairTypes;
    return p;
  }

  it('projeto antigo ganha os tipos de escada padrão', () => {
    const m = migrateProject(legacyV11());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(Object.keys(m.stairTypes).sort()).toEqual(DEFAULT_STAIR_TYPES.map((t) => t.id).sort());
  });

  it('tipo de escada já existente no arquivo é preservado', () => {
    const custom = { ...DEFAULT_STAIR_TYPES[0]!, name: 'Minha escada', maxRiser: 0.17 };
    const m = migrateProject({ ...legacyV11(), stairTypes: { [custom.id]: custom } });
    expect(m.stairTypes[custom.id]).toEqual(custom);
    expect(m.stairTypes[DEFAULT_STAIR_TYPES[1]!.id]).toBeDefined();
  });

  it('ida e volta de JSON preserva escadas com croqui, patamar e tipos', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({
      type: 'addStair',
      stair: makeStair({
        id: 'st1',
        typeId: 'stt_piso_espelho',
        levelId: 'lv_0',
        openingMode: 'none',
        components: [
          {
            id: 'r1',
            kind: 'run',
            boundaryLeft: [{ a: { x: 0, y: 0 }, b: { x: 0, y: 3 }, sag: 0 }],
            boundaryRight: [{ a: { x: 1, y: 0 }, b: { x: 1, y: 3 }, sag: 0.1 }],
            risers: [{ a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, sag: 0 }],
            path: [],
            generatedBy: 'straight',
          },
          { id: 'l1', kind: 'landing', boundary: [{ a: { x: 0, y: 3 }, b: { x: 1, y: 3 }, sag: 0 }, { a: { x: 1, y: 3 }, b: { x: 0, y: 3 }, sag: 0 }] },
        ],
      }),
    });
    const original: Project = s.project;
    const back = migrateProject(JSON.parse(JSON.stringify(original)));
    expect(back).toEqual(original);
    expect(back.elements.st1).toMatchObject({ kind: 'stair', openingMode: 'none', typeId: 'stt_piso_espelho' });
  });
});

describe('migração 12 → 13 (face inferior da escada)', () => {
  /** Projeto no formato da versão 12: tipos de escada sem `undersideStyle`. */
  function legacyV12(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown> & { stairTypes: Record<string, Record<string, unknown>> };
    p.schemaVersion = 12;
    for (const t of Object.values(p.stairTypes)) delete t.undersideStyle;
    return p;
  }

  it('todo tipo de escada existente ganha face lisa', () => {
    const m = migrateProject(legacyV12());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(37);
    for (const t of Object.values(m.stairTypes)) expect(t.undersideStyle).toBe('smooth');
  });

  it('preserva os demais campos do tipo e os tipos padrão continuam os mesmos', () => {
    const custom = { ...DEFAULT_STAIR_TYPES[0]!, name: 'Minha escada', maxRiser: 0.17 };
    delete (custom as Partial<typeof custom>).undersideStyle;
    const m = migrateProject({ ...legacyV12(), stairTypes: { [custom.id]: custom } });
    expect(m.stairTypes[custom.id]).toEqual({ ...custom, undersideStyle: 'smooth' });
  });

  it('face escalonada já salva no arquivo é preservada', () => {
    const custom = { ...DEFAULT_STAIR_TYPES[0]!, undersideStyle: 'stepped' as const };
    const m = migrateProject({ ...legacyV12(), stairTypes: { [custom.id]: custom } });
    expect(m.stairTypes[custom.id]!.undersideStyle).toBe('stepped');
  });

  it('projeto já na versão 13 não muda na migração', () => {
    const p = createEmptyProject();
    p.stairTypes.stt_monolitica = { ...p.stairTypes.stt_monolitica!, undersideStyle: 'stepped' };
    const raw = JSON.parse(JSON.stringify(p)) as Project;
    expect(migrateProject(raw)).toEqual(p);
  });

  it('ida e volta de JSON preserva a face inferior escalonada', () => {
    const p = createEmptyProject();
    p.stairTypes.stt_monolitica = { ...p.stairTypes.stt_monolitica!, undersideStyle: 'stepped' };
    const back = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(back.stairTypes.stt_monolitica!.undersideStyle).toBe('stepped');
  });
});

describe('migração 13 → 14 (abertura da laje)', () => {
  /** Projeto no formato da versão 13: escadas com `openSlab` e sem os campos de abertura. */
  function legacyV13(): Record<string, unknown> {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addStair', stair: makeStair({ id: 'st_on', typeId: 'stt_monolitica', levelId: 'lv_0' }) });
    s.exec({ type: 'addStair', stair: makeStair({ id: 'st_off', typeId: 'stt_monolitica', levelId: 'lv_0' }) });
    s.exec({ type: 'addStair', stair: makeStair({ id: 'st_none', typeId: 'stt_monolitica', levelId: 'lv_0' }) });
    const p = JSON.parse(JSON.stringify(s.project)) as Record<string, unknown> & { elements: Record<string, Record<string, unknown>> };
    for (const id of ['st_on', 'st_off', 'st_none']) {
      const e = p.elements[id]!;
      delete e.openingMode;
      delete e.openingHeadroom;
      delete e.openingMargin;
      delete e.openingRect;
    }
    p.elements.st_on!.openSlab = true;
    p.elements.st_off!.openSlab = false;
    delete p.elements.st_none!.openSlab;
    p.schemaVersion = 13;
    return p;
  }

  it('"Abrir laje" ligada vira pé-direito livre; desligada vira sem abertura', () => {
    const m = migrateProject(legacyV13());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.elements.st_on).toMatchObject({ openingMode: 'headroom' });
    expect(m.elements.st_off).toMatchObject({ openingMode: 'none' });
  });

  it('escada sem o campo (arquivo antigo) segue ligada; todas ganham os campos de folga e retângulo', () => {
    const m = migrateProject(legacyV13());
    expect(m.elements.st_none).toMatchObject({ openingMode: 'headroom' });
    for (const id of ['st_on', 'st_off', 'st_none']) {
      expect(m.elements[id]).toMatchObject({ openingHeadroom: null, openingMargin: 0.05, openingRect: false });
    }
  });

  it('o campo `openSlab` sai do arquivo', () => {
    const m = migrateProject(legacyV13());
    for (const id of ['st_on', 'st_off', 'st_none']) expect(m.elements[id]).not.toHaveProperty('openSlab');
  });

  it('ida e volta depois da migração preserva o projeto', () => {
    const m = migrateProject(legacyV13());
    expect(migrateProject(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });
});

describe('migração 15 → 16 (escada caracol)', () => {
  /** Projeto no formato da versão 15: tipos de escada sem sobreposição e poste, sem os dois caracol e sem aço. */
  function legacyV15(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown> & {
      stairTypes: Record<string, Record<string, unknown>>;
      materials: Record<string, Record<string, unknown>>;
    };
    p.schemaVersion = 15;
    for (const t of Object.values(p.stairTypes)) {
      delete t.treadOverlap;
      delete t.postMaterialId;
    }
    delete p.stairTypes.stt_caracol_monolitica;
    delete p.stairTypes.stt_caracol_poste;
    delete p.materials.mat_aco;
    return p;
  }

  it('todo tipo existente ganha sobreposição e material do poste padrão', () => {
    const m = migrateProject(legacyV15());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(37);
    for (const id of ['stt_monolitica', 'stt_piso_espelho']) {
      expect(m.stairTypes[id]).toMatchObject({ treadOverlap: 0.025, postMaterialId: 'mat_aco' });
    }
  });

  it('os dois tipos caracol entram com os valores padrão e o material aço entra', () => {
    const m = migrateProject(legacyV15());
    expect(m.stairTypes.stt_caracol_monolitica).toEqual(DEFAULT_STAIR_TYPES.find((t) => t.id === 'stt_caracol_monolitica'));
    expect(m.stairTypes.stt_caracol_poste).toEqual(DEFAULT_STAIR_TYPES.find((t) => t.id === 'stt_caracol_poste'));
    expect(m.stairTypes.stt_caracol_poste).toMatchObject({ runStyle: 'post', treadThickness: 0.05, riserThickness: 0 });
    expect(m.materials.mat_aco).toMatchObject({ name: 'Aço' });
  });

  it('ids existentes são preservados e nenhum tipo some; os demais campos ficam como estavam', () => {
    const raw = legacyV15();
    const ids = Object.keys(raw.stairTypes as object);
    const m = migrateProject(raw);
    for (const id of ids) expect(m.stairTypes[id]).toBeDefined();
    expect(m.stairTypes.stt_piso_espelho).toEqual({ ...DEFAULT_STAIR_TYPES[1]! });
  });

  it('tipo do usuário com o mesmo id de um caracol padrão não é sobrescrito; o campo novo recebe o padrão', () => {
    const custom = { ...DEFAULT_STAIR_TYPES[3]!, name: 'Poste da obra', maxRiser: 0.17 };
    delete (custom as Partial<typeof custom>).treadOverlap;
    delete (custom as Partial<typeof custom>).postMaterialId;
    const raw = legacyV15();
    (raw.stairTypes as Record<string, unknown>)[custom.id] = custom;
    const m = migrateProject(raw);
    expect(m.stairTypes[custom.id]).toEqual({ ...custom, treadOverlap: 0.025, postMaterialId: 'mat_aco' });
  });

  it('um material aço já salvo no arquivo é preservado', () => {
    const raw = legacyV15();
    (raw.materials as Record<string, unknown>).mat_aco = { id: 'mat_aco', name: 'Aço da obra', color: '#000000', hatch: 'solid', gloss: 0, opacity: 1, cost: 1, unit: 'm3' };
    const m = migrateProject(raw);
    expect(m.materials.mat_aco).toMatchObject({ name: 'Aço da obra', color: '#000000' });
  });

  it('ida e volta depois da migração preserva o projeto', () => {
    const m = migrateProject(legacyV15());
    expect(migrateProject(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });
});

describe('migração 19 → 20 (regra de cálculo por tipo)', () => {
  /** Projeto no formato da versão 19: tipos de escada sem a regra de cálculo. */
  function legacyV19(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown> & {
      stairTypes: Record<string, Record<string, unknown>>;
    };
    p.schemaVersion = 19;
    for (const t of Object.values(p.stairTypes)) {
      delete t.calcRiserFactor;
      delete t.calcTreadFactor;
      delete t.calcTarget;
      delete t.calcMin;
      delete t.calcMax;
      delete t.maxTread;
    }
    return p;
  }

  it('todo tipo existente ganha a regra padrão (2R + T de 0,63 a 0,65 m, alvo 0,63 e piso máximo 0,32)', () => {
    const m = migrateProject(legacyV19());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    for (const t of Object.values(m.stairTypes)) {
      expect(t).toMatchObject({ calcRiserFactor: 2, calcTreadFactor: 1, calcTarget: 0.63, calcMin: 0.63, calcMax: 0.65, maxTread: 0.32 });
    }
  });

  it('regra já salva no arquivo é preservada', () => {
    const custom = { ...DEFAULT_STAIR_TYPES[0]!, calcRiserFactor: 3, calcTreadFactor: 2, calcTarget: 0.7 };
    const m = migrateProject({ ...legacyV19(), stairTypes: { [custom.id]: custom } });
    expect(m.stairTypes[custom.id]).toMatchObject({ calcRiserFactor: 3, calcTreadFactor: 2, calcTarget: 0.7 });
  });

  it('ida e volta depois da migração preserva o projeto', () => {
    const m = migrateProject(legacyV19());
    expect(migrateProject(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('tipo antigo com piso mínimo maior que 0,32 ganha piso máximo igual ao mínimo e continua válido ao salvar', () => {
    const antigo = { ...DEFAULT_STAIR_TYPES[0]!, minTread: 0.35 };
    delete (antigo as Partial<typeof antigo>).maxTread;
    const raw = { ...legacyV19(), stairTypes: { [antigo.id]: antigo } };
    const m = migrateProject(raw);
    expect(m.stairTypes[antigo.id]).toMatchObject({ minTread: 0.35, maxTread: 0.35 });
    const s = new ProjectStore(m);
    expect(() => s.exec({ type: 'upsertStairType', stairType: m.stairTypes[antigo.id]! })).not.toThrow();
  });

  it('tipo antigo com piso mínimo de 0,25 mantém piso máximo de 0,32', () => {
    const antigo = { ...DEFAULT_STAIR_TYPES[0]!, minTread: 0.25 };
    delete (antigo as Partial<typeof antigo>).maxTread;
    const m = migrateProject({ ...legacyV19(), stairTypes: { [antigo.id]: antigo } });
    expect(m.stairTypes[antigo.id]).toMatchObject({ minTread: 0.25, maxTread: 0.32 });
  });
});

describe('migração 20 → 21 (rampas)', () => {
  /** Projeto v20: sem tipo de rampa (as rampas só nascem nesta versão). */
  function legacyV20(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown>;
    p.schemaVersion = 20;
    delete p.rampTypes;
    return p;
  }

  it('projeto antigo ganha os 2 tipos de rampa padrão e nenhuma rampa', () => {
    const m = migrateProject(legacyV20());
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(Object.keys(m.rampTypes).sort()).toEqual(['rmt_concreto_acessivel', 'rmt_concreto_padrao']);
    expect(m.rampTypes.rmt_concreto_padrao).toMatchObject({ defaultWidth: 1.5, minWidth: 1.2, normChecked: false });
    expect(m.rampTypes.rmt_concreto_acessivel).toMatchObject({ defaultWidth: 1.2, minWidth: 0.915, landingMinLength: 1.525, normChecked: true });
    expect(Object.values(m.elements).filter((e) => e.kind === 'ramp')).toHaveLength(0);
  });

  it('tipo de rampa já salvo no arquivo não é sobrescrito', () => {
    const custom = { id: 'rmt_concreto_padrao', name: 'Custom', normTable: [] };
    const m = migrateProject({ ...legacyV20(), rampTypes: { rmt_concreto_padrao: custom, rmt_extra: { id: 'rmt_extra' } } });
    expect(m.rampTypes.rmt_concreto_padrao!.name).toBe('Custom');
    expect(m.rampTypes.rmt_extra).toBeDefined();
    expect(m.rampTypes.rmt_concreto_acessivel).toBeDefined();
  });
});

describe('migração 28 → 29 (terreno, lote e localização)', () => {
  /** Projeto no formato da versão 28, sem terreno, lote nem localização. */
  function legacyV28(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown>;
    p.schemaVersion = 28;
    return p;
  }

  it('só avança a versão e não altera nenhum dado', () => {
    const antigo = legacyV28();
    const m = migrateProject(JSON.parse(JSON.stringify(antigo)));
    expect(m.schemaVersion).toBe(37);
    const { schemaVersion: _v, ...resto } = m as unknown as Record<string, unknown>;
    const { schemaVersion: _a, ...restoAntigo } = antigo;
    expect(resto).toEqual(restoAntigo);
    expect(m.localizacao).toBeUndefined();
  });

  it('ida e volta: projeto com terreno, região, lote e localização salva e abre igual, com desfazer', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setLocalizacao', localizacao: { origemE: 500000, origemN: 7400000, cotaZero: 760, norteVerdadeiro: 0.2, sistema: 'SIRGAS 2000 / UTM 23S' } });
    s.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'tn1', levelId: 'lv_0', pontos: [0, 0, 1, 10, 0, 2, 5, 8, 3], curvas: [{ z: 2, xy: [0, 0, 5, 5], fechada: false }], borda: [0, 0, 10, 0, 5, 8] }) });
    s.exec({ type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'tr1', levelId: 'lv_0', terrenoId: 'tn1', papel: 'plataforma', cota: 2, contorno: [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }] }) });
    s.exec({ type: 'addLot', lot: makeLot({ id: 'lt1', levelId: 'lv_0', contorno: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }, { x: 0, y: 30 }], lados: [{ papel: 'frente', recuo: 5 }, { papel: 'lateral', recuo: 1.5 }, { papel: 'fundo', recuo: 3 }, { papel: 'lateral', recuo: 1.5 }] }) });
    const json = JSON.parse(JSON.stringify(s.project));
    expect(json.schemaVersion).toBe(37);
    const volta = migrateProject(json);
    for (const id of ['tn1', 'tr1', 'lt1']) expect(volta.elements[id]).toEqual(s.project.elements[id]);
    expect(volta.localizacao).toEqual(s.project.localizacao);
    expect(migrateProject(JSON.parse(JSON.stringify(volta)))).toEqual(volta);
    s.undo();
    expect(s.project.elements['lt1']).toBeUndefined();
    s.undo();
    s.undo();
    s.undo();
    expect(s.project.elements['tn1']).toBeUndefined();
    expect(s.project.localizacao).toBeUndefined();
  });

  it('arquivo mais novo que o programa continua recusado', () => {
    expect(() => migrateProject({ ...legacyV28(), schemaVersion: 38 })).toThrow();
  });

  it('projeto salvo pela versão 28 da main abre e migra para a versão atual', () => {
    const m = migrateProject(legacyV28());
    expect(m.schemaVersion).toBe(37);
    expect(m.columnTypes).toBeDefined();
  });

  it('projeto com terreno salvo na antiga versão 26 do terreno segue a cadeia 26 → 30 sem perda', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'tn1', levelId: 'lv_0', pontos: [0, 0, 1, 10, 0, 2, 5, 8, 3], borda: [0, 0, 10, 0, 5, 8] }) });
    s.exec({ type: 'addLot', lot: makeLot({ id: 'lt1', levelId: 'lv_0', contorno: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }, { x: 0, y: 30 }], lados: [{ papel: 'frente', recuo: 5 }, { papel: 'lateral', recuo: 1.5 }, { papel: 'fundo', recuo: 3 }, { papel: 'lateral', recuo: 1.5 }] }) });
    const antigo = JSON.parse(JSON.stringify(s.project)) as Record<string, unknown>;
    antigo.schemaVersion = 26;
    delete antigo.columnTypes;
    delete antigo.beamTypes;
    delete antigo.footingTypes;
    const m = migrateProject(antigo);
    expect(m.schemaVersion).toBe(37);
    expect(m.elements['tn1']).toEqual(s.project.elements['tn1']);
    expect(m.elements['lt1']).toEqual(s.project.elements['lt1']);
    expect(Object.keys(m.columnTypes ?? {}).length).toBeGreaterThan(0);
  });
});

describe('migração 25 → 26 (massa conceitual)', () => {
  /** Projeto no formato da versão 25, sem massas. */
  function legacyV25(): Record<string, unknown> {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown>;
    p.schemaVersion = 25;
    return p;
  }

  it('só avança a versão e não altera nenhum dado', () => {
    const antigo = legacyV25();
    const m = migrateProject(JSON.parse(JSON.stringify(antigo)));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const { schemaVersion: _v, ...resto } = m as unknown as Record<string, unknown>;
    const { schemaVersion: _a, ...restoAntigo } = antigo;
    expect(resto).toEqual(restoAntigo);
  });

  it('ida e volta: projeto com massa salva e abre igual, com desfazer', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addMass', mass: makeMass({ id: 'm1', levelId: 'lv_0', secoes: [secaoCirculo(0, 3), secaoCirculo(12, 5)], interpolacao: 'suave', arranjo: { n: 3, cx: 1, cy: 2, anguloTotal: Math.PI } }) });
    const json = JSON.parse(JSON.stringify(s.project));
    expect(json.schemaVersion).toBe(SCHEMA_VERSION);
    const volta = migrateProject(json);
    expect(volta.elements['m1']).toEqual(s.project.elements['m1']);
    const relido = migrateProject(JSON.parse(JSON.stringify(volta)));
    expect(relido).toEqual(volta);
    s.undo();
    expect(s.project.elements['m1']).toBeUndefined();
  });

  it('arquivo mais novo que o programa continua recusado', () => {
    expect(() => migrateProject({ ...legacyV25(), schemaVersion: SCHEMA_VERSION + 1 })).toThrow();
  });
});

describe('migração 26 → 27 (parede inclinada)', () => {
  const legacyV26 = (): Record<string, unknown> => {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Record<string, unknown>;
    p.schemaVersion = 26;
    return p;
  };

  it('só avança a versão: idêntico fora do número', () => {
    const antigo = legacyV26();
    const m = migrateProject(JSON.parse(JSON.stringify(antigo)));
    expect(m.schemaVersion).toBe(37);
    const { schemaVersion: _v, ...resto } = m as unknown as Record<string, unknown>;
    const { schemaVersion: _a, ...restoAntigo } = antigo;
    expect(JSON.stringify(resto)).toBe(JSON.stringify(restoAntigo));
  });

  it('ida e volta com parede inclinada e desfazer', () => {
    const s = new ProjectStore(createEmptyProject());
    const typeId = Object.keys(s.project.wallTypes)[0]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId, levelId: s.project.levels[0]!.id, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, tilt: 12 }) });
    const volta = migrateProject(JSON.parse(JSON.stringify(s.project)));
    expect(volta).toEqual(s.project);
    expect((volta.elements['w1'] as { tilt?: number }).tilt).toBe(12);
  });

  it('setWallTilt: um passo de desfazer, recusa atômica e regras', () => {
    const s = new ProjectStore(createEmptyProject());
    const typeId = Object.keys(s.project.wallTypes)[0]!;
    const levelId = s.project.levels[0]!.id;
    const mk = (id: string, o: object = {}) => s.exec({ type: 'addWall', wall: makeWall({ id, typeId, levelId, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, ...o }) });
    mk('w1'); mk('w2'); mk('w3', { topProfile: [{ t: 0, h: 2 }, { t: 4, h: 3 }] }); mk('w4', { sag: 1 });
    const tilt = (id: string) => (s.project.elements[id] as { tilt?: number }).tilt;
    s.exec({ type: 'setWallTilt', ids: ['w1', 'w2'], tilt: 10 });
    expect([tilt('w1'), tilt('w2')]).toEqual([10, 10]);
    s.undo();
    expect([tilt('w1'), tilt('w2')]).toEqual([undefined, undefined]);
    for (const bad of [Number.NaN, 61, -90]) expect(() => s.exec({ type: 'setWallTilt', ids: ['w1'], tilt: bad })).toThrow();
    expect(() => s.exec({ type: 'setWallTilt', ids: ['w1', 'w3'], tilt: 5 })).toThrow();
    expect(tilt('w1')).toBeUndefined();
    expect(() => s.exec({ type: 'updateElements', ids: ['w1'], patch: { tilt: 5, topProfile: [{ t: 0, h: 2 }] } })).toThrow();
    // arco com flecha à esquerda: centro à direita; topo à esquerda (positivo) abre, à direita (negativo) fecha
    s.exec({ type: 'setWallTilt', ids: ['w4'], tilt: 20 });
    expect(tilt('w4')).toBe(20);
    expect(() => s.exec({ type: 'setWallTilt', ids: ['w4'], tilt: -60 })).toThrow();
  });
});
