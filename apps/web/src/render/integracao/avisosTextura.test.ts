/** B3.1: um aviso por (código, textura, material) por sessão; a saída nunca derruba a preparação. */
import { beforeEach, describe, expect, it } from 'vitest';
import { avisarUmaVez, chaveDoAviso, esquecerAvisosDeTextura, type AvisoTextura } from './avisosTextura.ts';

const AVISO: AvisoTextura = { codigo: 'acima_do_limite', textureId: 'bloco-ab12', materialId: 'fm1', detalhe: 'x' };

beforeEach(() => esquecerAvisosDeTextura());

describe('avisosTextura', () => {
  it('chave = codigo|textureId|materialId (a de avisoDeTexturaDeBloco hoje)', () => {
    expect(chaveDoAviso(AVISO)).toBe('acima_do_limite|bloco-ab12|fm1');
    expect(chaveDoAviso({ codigo: 'uri_invalida', detalhe: 'x' })).toBe('uri_invalida||');
  });

  it('emite uma vez por chave e de novo quando muda código, textura ou material', () => {
    const saida: string[] = [];
    avisarUmaVez(AVISO, (a) => saida.push(a.codigo));
    avisarUmaVez(AVISO, (a) => saida.push(a.codigo));
    avisarUmaVez({ ...AVISO, codigo: 'orcamento_excedido' }, (a) => saida.push(a.codigo));
    avisarUmaVez({ ...AVISO, textureId: 'outro' }, (a) => saida.push(a.codigo));
    avisarUmaVez({ ...AVISO, materialId: 'outro' }, (a) => saida.push(a.codigo));
    expect(saida).toEqual(['acima_do_limite', 'orcamento_excedido', 'acima_do_limite', 'acima_do_limite']);
  });

  it('uma saída que lança não derruba a sessão e a chave continua marcada', () => {
    expect(() => avisarUmaVez(AVISO, () => {
      throw new Error('UI quebrou');
    })).not.toThrow();
    const saida: string[] = [];
    avisarUmaVez(AVISO, () => saida.push('de novo'));
    expect(saida).toEqual([]);
  });

  it('esquecerAvisosDeTextura libera as chaves', () => {
    const saida: string[] = [];
    avisarUmaVez(AVISO, () => saida.push('1'));
    esquecerAvisosDeTextura();
    avisarUmaVez(AVISO, () => saida.push('2'));
    expect(saida).toEqual(['1', '2']);
  });
});
