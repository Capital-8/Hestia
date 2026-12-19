import { FAMILIA_ARMARIO, criarFamiliaCaixaria, preencherVao } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import * as avisoPeca from './familiaPecaAviso.ts';
import { excluirPecaDoEditor } from './familiaExclusao.ts';
import { useFamilia } from './familiaStore.ts';

beforeEach(() => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().selecionarPeca('latE');
  useAvisoDesfazer.getState().fechar();
});

describe('excluir peça no editor, direto e com Ctrl+Z', () => {
  it('apaga a primeira peça no mesmo passo, sem confirmação', () => {
    expect(excluirPecaDoEditor('latE')).toBeNull();
    const f = useFamilia.getState();
    expect(f.familia().pecas.length).toBe(9);
    expect(f.familia().pecas.some((p) => p.id === 'latE')).toBe(false);
    expect(f.historico.podeDesfazer).toBe(true);
  });

  it('desfazer restaura as 10 peças', () => {
    excluirPecaDoEditor('latE');
    useFamilia.getState().desfazer();
    expect(useFamilia.getState().familia().pecas.length).toBe(10);
    expect(useFamilia.getState().familia().pecas[0]?.id).toBe('latE');
  });

  it('a faixa de desfazer cita a exclusão e o Ctrl+Z', () => {
    excluirPecaDoEditor('latE');
    const texto = useAvisoDesfazer.getState().texto ?? '';
    expect(texto).toContain('excluída');
    expect(texto).toContain('Ctrl+Z');
    expect(texto).toContain('Lateral esquerda');
    expect(useAvisoDesfazer.getState().desfazer).not.toBeNull();
  });

  it('id inexistente devolve erro e não muda nada', () => {
    const motivo = excluirPecaDoEditor('nao_existe');
    expect(motivo).toContain('não existe');
    expect(useFamilia.getState().familia().pecas.length).toBe(10);
    expect(useFamilia.getState().historico.podeDesfazer).toBe(false);
    expect(useAvisoDesfazer.getState().texto).toBeNull();
  });

  it('o módulo de aviso de peça não exporta mais a confirmação', () => {
    expect('pedirExclusao' in avisoPeca).toBe(false);
    expect('cancelarExclusao' in avisoPeca).toBe(false);
  });
});

describe('excluir peça gerada pela caixaria', () => {
  it('remove a porta de vez (não volta) e o desfazer traz as 2 folhas de volta', () => {
    const base = criarFamiliaCaixaria();
    expect(preencherVao(base, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
    useFamilia.getState().novaFamilia(base);
    useFamilia.getState().selecionarPeca('cx_porta_raiz_1');
    const portas = () => useFamilia.getState().familia().pecas.filter((p) => p.id.startsWith('cx_porta'));
    expect(portas()).toHaveLength(2); // giro_2 = 2 folhas
    expect(excluirPecaDoEditor('cx_porta_raiz_1')).toBeNull();
    expect(portas()).toHaveLength(0);
    expect(useFamilia.getState().familia().caixaria?.raiz.preenchimento).toBeUndefined();
    useFamilia.getState().desfazer();
    expect(portas()).toHaveLength(2);
  });

  it('estrutura do módulo é recusada com a mensagem', () => {
    useFamilia.getState().novaFamilia(criarFamiliaCaixaria());
    expect(excluirPecaDoEditor('cx_latE')).toBe('é a estrutura do módulo: não dá para apagar; altere as medidas do móvel');
  });
});
