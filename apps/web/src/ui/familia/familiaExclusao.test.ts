import { FAMILIA_ARMARIO } from '@hestia/model';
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
