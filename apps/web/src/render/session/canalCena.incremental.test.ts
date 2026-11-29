import { describe, expect, it } from 'vitest';
import { decodeBlobHeader } from '@hestia/plugin-api';
import { CanalCena } from './canalCena.ts';
import { cenaDeTeste } from './testkit.ts';
import type { RenderSessionState } from './types.ts';

function criarCanalControlado(estadoInicial: RenderSessionState = 'preview') {
  let estadoAtual = estadoInicial;
  let seqCounter = 10;
  const mensagens: Record<string, unknown>[] = [];
  const frames: Uint8Array[] = [];
  const avisos: string[] = [];
  let falharBinario = false;

  const canal = new CanalCena({
    estado: () => estadoAtual,
    enviar: (msg) => {
      seqCounter += 1;
      mensagens.push({ ...msg, seq: seqCounter });
      return seqCounter;
    },
    enviarBinario: (dados) => {
      if (falharBinario) return false;
      frames.push(dados);
      return true;
    },
    aoAviso: (msg) => avisos.push(msg),
    notificar: () => undefined,
  });

  return {
    canal,
    mensagens,
    frames,
    avisos,
    setEstado: (e: RenderSessionState) => {
      estadoAtual = e;
    },
    setFalharBinario: (v: boolean) => {
      falharBinario = v;
    },
  };
}

describe('CanalCena incremental e binário', () => {
  it('envia delta binário incremental com HSR1 para edição de 1 entidade e deduplica malha repetida', () => {
    const h = criarCanalControlado('preview');
    const c1 = cenaDeTeste(1);
    h.canal.substituir(c1);
    h.canal.configurarBinario(true, [c1.entities[0]!.mesh!.hash]);

    // Adiciona uma segunda entidade com outro hash: 1/2 entidades = <= 32, vai como delta binário.
    const c2 = cenaDeTeste(2);
    c2.entities.push({
      ...c1.entities[0]!,
      id: 'parede-2',
      mesh: {
        ...c1.entities[0]!.mesh!,
        positions: [1, 0, 0, 2, 0, 0, 1, 2, 0],
        hash: `blake3:${'b'.repeat(64)}`,
      },
    });
    h.canal.definir(c2);

    expect(h.mensagens).toHaveLength(1);
    expect(h.mensagens[0]!.t).toBe('scene.delta');
    expect(h.mensagens[0]!.blobs).toBeDefined();
    expect(h.frames.length).toBeGreaterThan(0);
    expect(decodeBlobHeader(h.frames[0]!).header.seq).toBe(h.mensagens[0]!.seq);

    // Edição rápida antes do ack coalesca e é despachada logo após `ack`.
    const c3 = { ...c2, revision: 3, entities: [...c2.entities, { ...c1.entities[0]!, id: 'parede-3' }] };
    h.canal.definir(c3);
    expect(h.mensagens).toHaveLength(1);

    h.canal.aoAck({ t: 'ack', re: h.mensagens[0]!.seq });
    expect(h.mensagens).toHaveLength(2);
    expect(h.mensagens[1]!.t).toBe('scene.delta');
    // `parede-3` reusa hash conhecida -> zero blobs/frames!
    expect(h.mensagens[1]!.blobs).toBeUndefined();
    expect(h.frames).toHaveLength(1);
  });

  it('omite envio quando nenhum dado mudou (noop) mesmo com revisão incrementada', () => {
    const h = criarCanalControlado('preview');
    const c1 = cenaDeTeste(1);
    h.canal.substituir(c1);
    h.canal.configurarBinario(true, [c1.entities[0]!.mesh!.hash]);

    h.canal.definir(cenaDeTeste(2));
    expect(h.mensagens).toHaveLength(0);
  });

  it('recua automaticamente para JSON inline após resync blob_hash ou bad_blob', () => {
    const h = criarCanalControlado('preview');
    const c1 = cenaDeTeste(1);
    h.canal.substituir(c1);
    h.canal.configurarBinario(true, []);
    expect(h.canal.binarioHabilitado()).toBe(true);

    h.canal.aoResync({ t: 'scene.resync', reason: 'blob_hash' });
    expect(h.canal.binarioHabilitado()).toBe(false);
    expect(h.avisos.length).toBeGreaterThan(0);
    const ultima = h.mensagens.at(-1)!;
    expect(ultima.t).toBe('scene.snapshot');
    expect(ultima.blobs).toBeUndefined();
  });

  it('mantém fallback JSON quando envio binário falha no transporte', () => {
    const h = criarCanalControlado('preview');
    const c1 = cenaDeTeste(1);
    h.canal.substituir(c1);
    h.canal.configurarBinario(true, []);
    h.setFalharBinario(true);

    const c2 = cenaDeTeste(2);
    c2.entities[0] = {
      ...c2.entities[0]!,
      mesh: { ...c2.entities[0]!.mesh!, hash: `blake3:${'d'.repeat(64)}` },
    };
    h.canal.definir(c2);
    expect(h.canal.binarioHabilitado()).toBe(false);
    expect(h.avisos.length).toBeGreaterThan(0);

    h.canal.recusarBinario('blob_timeout');
    const snap = h.mensagens.at(-1)!;
    expect(snap.t).toBe('scene.snapshot');
    expect(snap.blobs).toBeUndefined();
  });
});
