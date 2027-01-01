import { FAMILIA_ARMARIO, ProjectStore, createEmptyProject } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { nomeLivreNoProjeto } from './carregarNoProjeto.ts';
import { CHAVE_RECENTES } from './criadorRecentes.ts';
import { definirFonteDeIds, idsDeFamiliaEmUso, idsGuardados } from './idsFamilia.ts';
import { CHAVE_MEUS_MODELOS, type Armazenamento } from './meusModelos.ts';

const memoria = (itens: Record<string, string>): Armazenamento => ({ getItem: (c) => itens[c] ?? null, setItem: () => undefined });

describe('ids guardados no navegador', () => {
  it('junta os ids gerados das duas listas, sem validar o texto', () => {
    const storage = memoria({
      [CHAVE_MEUS_MODELOS]: '{"versao":999,"familias":[{"id":"fam_usuario_12"},{"id":"fam_variacao_3"},{"id":"fam_sofa"}',
      [CHAVE_RECENTES]: '{"itens":[{"familia":{"id":"fam_caixaria_7"}},{"familia":{"id":"fam_usuario_12"}}]}',
    });
    expect(idsGuardados(storage).sort()).toEqual(['fam_caixaria_7', 'fam_usuario_12', 'fam_variacao_3']);
  });

  it('uma lista bloqueada não esconde a outra, e sem armazenamento não há ids', () => {
    const storage: Armazenamento = {
      getItem: (c) => { if (c === CHAVE_MEUS_MODELOS) throw new Error('bloqueado'); return 'fam_usuario_4'; },
      setItem: () => undefined,
    };
    expect(idsGuardados(storage)).toEqual(['fam_usuario_4']);
    expect(idsGuardados(null)).toEqual([]);
    expect(idsGuardados(memoria({}))).toEqual([]);
  });

  it('as fontes ligadas entram na conta e a mesma chave troca a anterior', () => {
    definirFonteDeIds('teste', () => ['fam_usuario_8']);
    definirFonteDeIds('teste', () => ['fam_usuario_9']);
    const ids = idsDeFamiliaEmUso(memoria({ [CHAVE_RECENTES]: 'fam_usuario_2' }));
    expect(ids).toEqual(expect.arrayContaining(['fam_usuario_2', 'fam_usuario_9']));
    expect(ids).not.toContain('fam_usuario_8');
    definirFonteDeIds('teste', () => []);
  });
});

describe('nome livre no projeto', () => {
  it('só muda o nome repetido, com um número quando "(nova)" também já existe', () => {
    const store = new ProjectStore(createEmptyProject('teste'));
    for (const [id, nome] of [['a', 'Mesa'], ['b', 'Sofá'], ['c', 'Sofá (nova)'], ['d', 'Sofá (nova 2)']] as const) {
      store.exec({ type: 'upsertFamily', family: { ...structuredClone(FAMILIA_ARMARIO), id: `fam_${id}`, nome } });
    }
    expect(nomeLivreNoProjeto(store, 'Cama')).toBe('Cama');
    expect(nomeLivreNoProjeto(store, 'Mesa')).toBe('Mesa (nova)');
    expect(nomeLivreNoProjeto(store, 'Sofá')).toBe('Sofá (nova 3)');
    expect(nomeLivreNoProjeto(store, 'Sofá (nova)')).toBe('Sofá (nova 3)');
  });
});
