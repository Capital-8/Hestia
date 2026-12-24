import { describe, expect, it } from 'vitest';
import { TETO_RESULTADO_ANTIGO, encurtarResultadosAntigos } from './historico.ts';
import type { WireMessage } from './wire.ts';

const rodada = (id: string, tamanho: number): WireMessage[] => [
  { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'hestia_query', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: id, content: 'x'.repeat(tamanho) },
];

describe('encurtarResultadosAntigos', () => {
  it('encurta só os resultados grandes anteriores às duas últimas rodadas, sem mudar o que já foi encurtado', () => {
    const conversa: WireMessage[] = [{ role: 'user', content: 'casa' }, ...rodada('a', 4000), ...rodada('b', 100), ...rodada('c', 4000), ...rodada('d', 4000)];
    const curta = encurtarResultadosAntigos(conversa);
    const tamanhos = curta.filter((m) => m.role === 'tool').map((m) => (m.content as string).length);
    expect(tamanhos).toEqual([TETO_RESULTADO_ANTIGO, 100, 4000, 4000]);
    expect(encurtarResultadosAntigos(curta)).toEqual(curta);
  });

  it('não mexe em conversa curta', () => {
    const conversa: WireMessage[] = [{ role: 'user', content: 'casa' }, ...rodada('a', 4000), ...rodada('b', 4000)];
    expect(encurtarResultadosAntigos(conversa)).toEqual(conversa);
  });
});
