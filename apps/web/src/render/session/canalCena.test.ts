/**
 * Canal de cena (F1.12; `FLUXO §3.8`/`§4.4`): fila de pendências e cache de caixas (R2).
 */

import { describe, expect, it } from 'vitest';
import { CanalCena } from './canalCena.ts';
import { cenaDeTeste } from './testkit.ts';
import type { RenderSessionState } from './types.ts';

function canalEm(estado: RenderSessionState) {
  const enviados: Record<string, unknown>[] = [];
  let estadoAtual = estado;
  const canal = new CanalCena({
    estado: () => estadoAtual,
    enviar: (mensagem) => enviados.push(mensagem),
    notificar: () => undefined,
  });
  return {
    canal,
    enviados,
    definirEstado: (proximo: RenderSessionState) => {
      estadoAtual = proximo;
    },
  };
}

describe('CanalCena — snapshot pendente (R2)', () => {
  it('reaproveita o CacheCaixas ao aplicar o snapshot enfileirado', () => {
    const { canal, enviados } = canalEm('preparing');
    canal.substituir(cenaDeTeste(3));
    expect(canal.estatisticasCaixas()).toEqual({ acertos: 0, faltas: 1 });

    canal.definir(cenaDeTeste(4));
    expect(enviados).toHaveLength(0);
    expect(canal.temPendentes()).toBe(true);

    canal.aplicarPendentes();
    expect(canal.estatisticasCaixas()).toEqual({ acertos: 1, faltas: 1 });
    expect(canal.cenaAtual()!.revision).toBe(4);
    expect(enviados.filter((m) => m.t === 'scene.snapshot')).toHaveLength(1);
  });

  it('malha nova no snapshot pendente é a única varrida', () => {
    const { canal } = canalEm('done');
    const cena = cenaDeTeste(3);
    canal.substituir(cena);

    const nova = cenaDeTeste(4);
    nova.entities = [
      ...nova.entities,
      {
        ...cena.entities[0]!,
        id: 'parede-2',
        mesh: { ...cena.entities[0]!.mesh!, hash: `blake3:${'b'.repeat(64)}` },
      },
    ];
    canal.definir(nova);
    canal.aplicarPendentes();

    expect(canal.estatisticasCaixas()).toEqual({ acertos: 1, faltas: 2 });
    const caixa = canal.caixaAtual()!;
    expect(caixa.max.x).toBe(10);
  });
});
