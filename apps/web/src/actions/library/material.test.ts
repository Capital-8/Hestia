import { describe, expect, it } from 'vitest';
import { ActionError, createActionRegistry, type ActionContext, type JsonValue, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, validateProject, type Command, type Project } from '@hestia/model';
import { libraryActions } from './index.ts';

const registry = createActionRegistry(libraryActions);

interface Cenario {
  readonly base: Project;
  readonly ensaio: Project;
  comandos: Command[];
  run(id: string, params?: Readonly<Record<string, JsonValue>>): Promise<{ id?: string; comandos: readonly Command[]; result?: JsonValue }>;
}

function cenario(): Cenario {
  const base = createEmptyProject('teste');
  const ensaio = structuredClone(base);
  const comandos: Command[] = [];
  let sequencia = 0;
  const c: Cenario = {
    base,
    ensaio,
    comandos,
    async run(id, params = {}) {
      const ctx: ActionContext = {
        sessionId: 'teste',
        pluginId: null,
        rev: 1,
        read: () => structuredClone(ensaio) as unknown as ProjectSnapshot,
        newId: (prefixo) => `${prefixo}_${++sequencia}`,
      };
      const saida = await registry.run(id, params, ctx);
      const gerados = (saida.commands ?? []) as readonly Command[];
      for (const comando of gerados) applyCommand(ensaio, comando);
      c.comandos.push(...gerados);
      const resultado = saida.result;
      const idNovo =
        typeof resultado === 'object' && resultado !== null && !Array.isArray(resultado) && typeof resultado.id === 'string'
          ? resultado.id
          : undefined;
      return { ...(idNovo ? { id: idNovo } : {}), comandos: gerados, ...(resultado !== undefined ? { result: resultado } : {}) };
    },
  };
  return c;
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

describe('libraryActions: catálogo', () => {
  it('expõe criar, listar e apagar materiais', () => {
    expect(libraryActions.map((a) => a.id).sort()).toEqual(['material.apagar', 'material.criar', 'material.listar']);
    const listar = libraryActions.find((a) => a.id === 'material.listar');
    expect(listar?.group).toBe('query');
    expect(listar?.mutates).toBe(false);
    for (const acao of libraryActions) {
      expect(acao.headless).toBe(true);
      expect(acao.title.pt.length).toBeGreaterThan(0);
      expect(acao.title.en.length).toBeGreaterThan(0);
    }
  });
});

describe('material.criar', () => {
  it('cria o material com os padrões do navegador de materiais', async () => {
    const c = cenario();
    const r = await c.run('material.criar', { material: { name: 'Tinta nova' } });
    expect(r.id).toBe('mat_1');
    const comando = r.comandos[0] as Extract<Command, { type: 'upsertMaterial' }>;
    expect(comando.material).toEqual({
      id: 'mat_1',
      name: 'Tinta nova',
      color: '#b9a98f',
      hatch: 'none',
      gloss: 0.2,
      opacity: 1,
      cost: 0,
      unit: 'm2',
    });
  });

  it('preserva os blocos opcionais e valida os campos', async () => {
    const c = cenario();
    const r = await c.run('material.criar', {
      material: {
        name: 'Madeira de lei',
        color: '#a9794a',
        hatch: 'diagonal',
        gloss: 0.4,
        opacity: 1,
        cost: 150,
        unit: 'm3',
        category: 'wood',
        identidade: { classe: 'Estrutura', fabricante: 'Serralheria X', palavrasChave: ['madeira', 'madeira', 'lei'] },
        aparencia: { cor: '#a9794a', rugosidade: 0.7, metal: 0, opacidade: 1, textura: { imagemId: 'img_1', escalaMetros: 0.5, repetir: false } },
        graficos: { sombreamento: { cor: '#000000', transparencia: 0.5 }, superficie: { primeiroPlano: { padrao: 'cross', cor: '#ffffff' } } },
        fisico: { densidade: 600, moduloElasticidade: 12_000 },
        termico: { condutividadeTermica: 0.15, emissividade: 0.9 },
      },
    });
    const comando = r.comandos[0] as Extract<Command, { type: 'upsertMaterial' }>;
    expect(comando.material).toMatchObject({
      id: 'mat_1',
      name: 'Madeira de lei',
      category: 'wood',
      unit: 'm3',
      cost: 150,
      identidade: { classe: 'Estrutura', fabricante: 'Serralheria X', palavrasChave: ['madeira', 'lei'] },
      aparencia: { rugosidade: 0.7, textura: { imagemId: 'img_1', escalaMetros: 0.5, rotacao: 0, deslocamento: [0, 0], repetir: false } },
      graficos: { sombreamento: { cor: '#000000', transparencia: 0.5 }, superficie: { primeiroPlano: { padrao: 'cross', cor: '#ffffff' } } },
      fisico: { densidade: 600, moduloElasticidade: 12_000 },
      termico: { condutividadeTermica: 0.15, emissividade: 0.9 },
    });
  });

  it('aceita e preserva o tamanho real (m) da camada gráfica e recusa tamanho inválido', async () => {
    const c = cenario();
    const r = await c.run('material.criar', {
      material: {
        name: 'Piso com tamanho',
        graficos: { superficie: { primeiroPlano: { padrao: 'cross', tamanho: { larguraM: 0.6, alturaM: 0.6 } } } },
      },
    });
    const comando = r.comandos[0] as Extract<Command, { type: 'upsertMaterial' }>;
    expect(comando.material.graficos).toEqual({ superficie: { primeiroPlano: { padrao: 'cross', tamanho: { larguraM: 0.6, alturaM: 0.6 } } } });
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', graficos: { superficie: { primeiroPlano: { tamanho: { larguraM: 0, alturaM: 0.6 } } } } } }))).code).toBe(
      'invalid_params',
    );
  });

  it('aplica no projeto e não introduz erro novo de validação', async () => {
    const c = cenario();
    await c.run('material.criar', { material: { name: 'Material novo', color: '#010203' } });
    const antes = new Set(validateProject(c.base).filter((i) => i.severity === 'error').map((i) => `${i.code}:${i.elementId ?? ''}`));
    const projeto = structuredClone(c.base);
    for (const comando of c.comandos) applyCommand(projeto, comando);
    const depois = new Set(validateProject(projeto).filter((i) => i.severity === 'error').map((i) => `${i.code}:${i.elementId ?? ''}`));
    expect([...depois].filter((chave) => !antes.has(chave))).toEqual([]);
    expect(projeto.materials.mat_1?.name).toBe('Material novo');
  });

  it('recusa campos fora do schema e valores inválidos', async () => {
    const c = cenario();
    expect((await erroDe(c.run('material.criar', { material: { name: '' } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', color: 'vermelho' } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', hatch: 'xadrez' } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', unit: 'kg' } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', gloss: 2 } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', category: 'Madeira' } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', id: 'mat_fixo' } }))).code).toBe('invalid_params');
    expect((await erroDe(c.run('material.criar', { material: { name: 'X', aparencia: { textura: { imagemId: 'a', escalaMetros: 0 } } } }))).code).toBe(
      'invalid_params',
    );
  });
});

describe('material.listar', () => {
  it('lista os materiais do projeto com o uso de cada um', async () => {
    const c = cenario();
    const r = await c.run('material.listar');
    const materials = (r.result as { materials: Array<{ id: string; usos: number }> }).materials;
    expect(materials.length).toBe(Object.keys(c.base.materials).length);
    expect(materials.find((m) => m.id === 'mat_tinta')?.usos).toBeGreaterThan(0);
    expect(materials.find((m) => m.id === 'mat_vidro')?.usos).toBeGreaterThan(0);
  });

  it('busca sem acento e filtra por classe e unidade', async () => {
    const c = cenario();
    const semAcento = await c.run('material.listar', { termo: 'ceramico' });
    const ids = (semAcento.result as { materials: Array<{ id: string }> }).materials.map((m) => m.id);
    expect(ids).toContain('mat_ceramica');

    await c.run('material.criar', { material: { name: 'Porcelanato', identidade: { classe: 'Acabamentos' } } });
    const porClasse = await c.run('material.listar', { classe: 'acabamentos' });
    const daClasse = (porClasse.result as { materials: Array<{ id: string; classe?: string }> }).materials;
    expect(daClasse.map((m) => m.id)).toEqual(['mat_1']);
    expect(daClasse[0]?.classe).toBe('Acabamentos');

    const porUnidade = await c.run('material.listar', { unidade: 'm3' });
    const comM3 = (porUnidade.result as { materials: Array<{ id: string; unit: string }> }).materials;
    expect(comM3.length).toBeGreaterThan(0);
    expect(comM3.every((m) => m.unit === 'm3')).toBe(true);
    expect(comM3.map((m) => m.id)).toContain('mat_concreto');
  });
});

describe('material.apagar', () => {
  it('apaga um material criado e sem uso', async () => {
    const c = cenario();
    await c.run('material.criar', { material: { name: 'Descartável' } });
    const r = await c.run('material.apagar', { id: 'mat_1' });
    expect(r.comandos[0]).toEqual({ type: 'deleteMaterial', id: 'mat_1' });
    expect(c.ensaio.materials.mat_1).toBeUndefined();
  });

  it('recusa material inexistente e material em uso', async () => {
    const c = cenario();
    const semMaterial = await erroDe(c.run('material.apagar', { id: 'mat_99' }));
    expect(semMaterial.code).toBe('not_found');
    expect(semMaterial.details).toMatchObject({ id: 'mat_99' });

    const emUso = await erroDe(c.run('material.apagar', { id: 'mat_tinta' }));
    expect(emUso.code).toBe('invalid_params');
    expect(emUso.details).toMatchObject({ id: 'mat_tinta' });
    expect((emUso.details as { usos: number }).usos).toBeGreaterThan(0);
    expect(c.ensaio.materials.mat_tinta).toBeDefined();
  });
});
