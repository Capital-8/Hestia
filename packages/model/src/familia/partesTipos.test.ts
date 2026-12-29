import { describe, expect, it } from 'vitest';
import { GERADORES_MOVEIS, modelosDePartida, type Familia } from './index.ts';
import { separarItem, reunirItem } from './partes.ts';

const gerador = (id: string): Familia => structuredClone(GERADORES_MOVEIS.find((f) => f.id === id)!);

describe('editar só este e voltar ao grupo nos quatro tipos', () => {
  it.each([
    ['cama (cabeceira)', gerador('fam_gerador_cama'), 'corpo', 'cabeceiraEstofada'],
    ['sofá (braço)', gerador('fam_gerador_sofa'), 'corpo', 'bracoE'],
    ['mesa (tampo)', gerador('fam_gerador_mesa'), 'corpo', 'tampoRetCorpo'],
    ['armário (porta)', modelosDePartida().find((m) => m.id === 'fam_partida_aereo')!, 'peca', 'cx_porta_raiz_1'],
  ] as const)('%s separa e reúne devolvendo a família igual', (_nome, f, tipo, id) => {
    const antes = structuredClone(f);
    expect(separarItem(f, tipo, id)).toBeNull();
    expect(f.parametros.some((p) => p.grupo === `solo:${id}`)).toBe(true);
    expect(reunirItem(f, tipo, id)).toBeNull();
    expect(f).toEqual(antes);
  });

  it('a porta do armário volta para o grupo original da caixaria', () => {
    const f = modelosDePartida().find((m) => m.id === 'fam_partida_aereo')!;
    expect(separarItem(f, 'peca', 'cx_porta_raiz_1')).toBeNull();
    const porta = f.pecas.find((p) => p.id === 'cx_porta_raiz_1')!;
    expect(porta.grupo).toBe('solo:cx_porta_raiz_1');
    expect(reunirItem(f, 'peca', 'cx_porta_raiz_1')).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_porta_raiz_1')!.grupo).toBe('raiz');
  });
});
