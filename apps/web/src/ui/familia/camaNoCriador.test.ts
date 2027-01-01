import { ARQUIVO_MAX_CARACTERES, editarCorpo, exportarFamilias, familiaDaBiblioteca, lerArquivo, serializar, type Corpo } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { executarCorpo, selecionarCorpo } from './familiaCorpo.ts';
import { PRESETS_ESTOFADO, criarEstofadoNoEditor } from './familiaEstofado.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/* O edredom e o virado da cama saem das ferramentas do criador: dá para refazer, editar, salvar e abrir de novo. */

const corpo = (id: string): Corpo => {
  const c = useFamilia.getState().familia().corpos?.find((x) => x.id === id);
  if (c === undefined) throw new Error(id);
  return c;
};

beforeEach(() => {
  const cama = familiaDaBiblioteca('fam_cama');
  if (cama === undefined) throw new Error('fam_cama');
  useFamilia.getState().novaFamilia(structuredClone(cama));
  selecionarCorpo(null);
});

describe('roupa de cama no criador', () => {
  it('a predefinição "Colcha lisa" do gerador de estofado refaz a mesma malha do edredom', () => {
    const lisa = PRESETS_ESTOFADO.find((p) => p.id === 'colchaLisa');
    if (lisa === undefined) throw new Error('colchaLisa');
    const antes = new Set(useFamilia.getState().familia().corpos?.map((c) => c.id));
    const medidas = { larguraMm: 1346, profundidadeMm: 1348, alturaColchaoMm: 250, quedaCm: 20, semente: 5, limiteTriangulos: 2000 };
    expect(criarEstofadoNoEditor({ ...lisa.parametros, ...medidas }, 'Edredom novo', 'acabColcha')).toBeNull();
    const novo = useFamilia.getState().familia().corpos?.find((c) => !antes.has(c.id));
    const feito = corpo('colcha').forma;
    if (novo?.forma.tipo !== 'malhaEditavel' || feito.tipo !== 'malhaEditavel') throw new Error('esperava malha editável');
    expect(novo.forma.faces).toEqual(feito.faces);
    expect(novo.forma.vertices).toEqual(feito.vertices);
  });

  it('muda a faixa do virado, salva em arquivo que abre de novo e não perde nada', () => {
    const forma = corpo('virado').forma;
    if (forma.tipo !== 'varredura' || forma.perfil.tipo !== 'retangulo') throw new Error('esperava varredura de retângulo');
    const perfil = { ...forma.perfil, altura: '320' };
    expect(executarCorpo('Editar perfil', (f) => editarCorpo(f, 'virado', { forma: { ...forma, perfil } }))).toBeNull();
    expect(resolucaoCorrente()).not.toBeNull();
    const texto = serializar(exportarFamilias([useFamilia.getState().familia()]));
    expect(texto.length).toBeLessThan(ARQUIVO_MAX_CARACTERES / 4);
    expect(lerArquivo(texto).familias[0]).toEqual(useFamilia.getState().familia());
  });
});
