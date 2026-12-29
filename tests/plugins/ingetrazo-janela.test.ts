/** Janela de exportação do suplemento IngeTrazo (1.1.0) no Worker de teste: destino, opções, aviso final, erro e cancelar. */
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { carregarPasta, criarTeste } from '../../sdk/testkit.ts';

const PASTA = path.resolve(import.meta.dirname, '..', '..', 'plugins-exemplo', 'exportar-ingetrazo');
const identidade = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const malha = { vertexCount: 3, indexCount: 3, positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2], groups: [], hash: 'h' };
const ent = (id: string, kind: string, levelId?: string) => ({ id, kind, name: id, transform: identidade, visible: true, mesh: malha, ...(levelId ? { levelId } : {}) });

type Teste = Awaited<ReturnType<typeof criarTeste>>;
type Aviso = { title: { pt: string }; message: { pt: string; en: string } };
type Opcoes = NonNullable<Parameters<typeof criarTeste>[1]>;

let t: Teste | null = null;
afterEach(() => { t?.fechar(); t = null; });

async function abrir(extra: Opcoes = {}): Promise<{ t: Teste; niveis: string[] }> {
  t = await criarTeste(carregarPasta(PASTA), extra);
  return { t, niveis: t.store.project.levels.map((l) => l.name) };
}
const cena = (entities: unknown[]) => ({ projectId: 'p', projectName: 'Casa', entities, materials: [], textures: [] }) as never;
const cenaDoProjeto = (nivel: (i: number) => string) =>
  cena([ent('parede', 'wall', nivel(0)), ent('sofa', 'component', nivel(0)), ent('chao', 'terrain')]);
const grupos = (x: Teste): string[] =>
  (JSON.parse(new TextDecoder().decode(x.arquivosSalvos[0]!.bytes)) as { scene: { groups: { name: string }[] } }).scene.groups.map((g) => g.name).sort();

describe('exportar-ingetrazo: janela', () => {
  it('grava pelo seletor de arquivos e termina com aviso que diz o nome e a quantidade', async () => {
    const { t } = await abrir({ scene: cenaDoProjeto(() => 'lv') });
    const r = (await t.call('exportarPelaJanela', {})) as Aviso;
    expect(t.arquivosSalvos).toHaveLength(1);
    expect(t.arquivosSalvos[0]!.name).toMatch(/\.igz$/);
    expect(grupos(t)).toEqual(['chao', 'parede', 'sofa']);
    expect(r.message.pt).toContain(`Arquivo salvo: ${t.arquivosSalvos[0]!.name}`);
    expect(r.message.pt).toContain('3 elementos');
    expect(r.message.en).toContain('File saved');
    expect(t.jobs[0]).toMatchObject({ state: 'succeeded' });
  });

  it('respeita as opções de componentes e terreno', async () => {
    const { t } = await abrir({ scene: cenaDoProjeto(() => 'lv') });
    await t.call('exportarPelaJanela', { componentes: false, terreno: false });
    expect(grupos(t)).toEqual(['parede']);
  });

  it('filtra por pavimento sem ligar para acento nem maiúscula e recusa nome que não existe', async () => {
    let id = '';
    const { t, niveis } = await abrir({ scene: { read: () => cena([ent('a', 'wall', id), ent('b', 'wall', 'outro')]), texture: () => null } });
    id = t.store.project.levels[0]!.id;
    const ruim = (await t.call('exportarPelaJanela', { pavimentos: 'Não existe' })) as Aviso;
    expect(ruim.message.pt).toContain('Pavimento não encontrado: Não existe');
    expect(ruim.message.pt).toContain(niveis[0]!);
    expect(t.arquivosSalvos).toHaveLength(0);
    await t.call('exportarPelaJanela', { pavimentos: ` ${niveis[0]!.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()} ` });
    expect(grupos(t)).toEqual(['a']);
  });

  it('sem nada para exportar avisa, não deixa arquivo e permite exportar de novo', async () => {
    const { t } = await abrir({ scene: cena([ent('sofa', 'component', 'lv')]) });
    const r = (await t.call('exportarPelaJanela', { componentes: false })) as Aviso;
    expect(r.message.pt).toContain('nada para exportar');
    expect(t.arquivosSalvos).toHaveLength(0);
    expect(((await t.call('exportarPelaJanela', {})) as Aviso).message.pt).toContain('Arquivo salvo');
  });

  it('erro ao ler a cena vira aviso com o detalhe', async () => {
    const { t } = await abrir({ scene: { read: () => { throw new Error('cena quebrada'); }, texture: () => null } });
    const r = (await t.call('exportarPelaJanela', {})) as Aviso;
    expect(r.message.pt).toContain('A exportação falhou');
    expect(r.message.pt).toContain('cena quebrada');
    expect(t.arquivosSalvos).toHaveLength(0);
  });

  it('desistir na janela de salvar não exporta nem inicia tarefa', async () => {
    const nunca = (): never => { throw new Error('não deveria chamar'); };
    const { t } = await abrir({
      scene: cenaDoProjeto(() => 'lv'),
      fs: { pick: async () => null, saveBegin: async () => null, saveChunk: nunca, saveEnd: nunca, saveAbort: nunca },
    });
    const r = (await t.call('exportarPelaJanela', {})) as Aviso;
    expect(r.message.pt).toContain('Exportação cancelada');
    expect(t.jobs).toHaveLength(0);
  });

  it('sem a permissão de gravar arquivos explica o que falta', async () => {
    const { t } = await abrir({ scene: cenaDoProjeto(() => 'lv'), grants: ['model.read', 'scene.read', 'jobs.run'] });
    expect(((await t.call('exportarPelaJanela', {})) as Aviso).message.pt).toContain('Faltam permissões');
  });
});
