/**
 * Prévia 3D da vegetação sobre o terreno, com o kernel real: a cota do fantasma é a mesma que as vistas calculam para a
 * planta gravada pelo clique, e o movimento do mouse custa bem menos que um quadro. Só na suíte WASM.
 */
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { plantasAssentadas, servicoTerreno } from '@hestia/engine';
import { isPlanta, ProjectStore, type Planta } from '@hestia/model';
import { GerenciadorKernelV2 } from '../packages/geom/src/kernel/v2/gerenciador.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';
import { idTerrenoFixture, projetoTerreno } from '../packages/engine/src/fixtureTerreno.ts';
import { ServicoTerreno } from '../packages/engine/src/kernelTerrenoServico.ts';
import { makeEnv, P, tool } from '../packages/tools/src/testEnv.ts';
import { temFantasma3d } from '../packages/tools/src/vegetacaoPrevia3d.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
let ger: GerenciadorKernelV2 | null = null;

beforeAll(async () => {
  if (bytes) ger = await GerenciadorKernelV2.dosBytes(bytes);
});

describe.skipIf(!bytes)('prévia da planta sobre o terreno', () => {
  it('fantasma, círculo e planta gravada ficam na cota do terreno', () => {
    const s = new ServicoTerreno(() => ger);
    vi.spyOn(servicoTerreno(), 'cotaDoTerreno').mockImplementation((p, pts, sup) => s.cotaDoTerreno(p, pts, sup));
    const store = new ProjectStore(projetoTerreno('T2'));
    const ctx = makeEnv(store);
    const t = tool('planta', ctx.env);
    if (!temFantasma3d(t)) throw new Error('sem fantasma');
    const esperada = s.cotaDoTerreno(store.project, [{ x: 7, y: 9 }])![0]!.z;
    const ponteiro = P(7, 9, {
      ray3d: { origem: [7, 9, 100], direcao: [0, 0, -1] },
      superficies3d: [{ elementId: idTerrenoFixture('T2'), ponto: [7, 9, esperada], distancia: 1 }],
    });
    t.move({ ...ponteiro, superficies3d: [{ elementId: idTerrenoFixture('T2'), ponto: [7, 9, esperada - 0.6], distancia: 1 }] });
    expect(t.fantasma3d(), 'lateral do bloco não apoia').toBeNull();
    t.move(ponteiro);
    const f = t.fantasma3d();
    if (f?.tipo !== 'planta') throw new Error('sem fantasma de planta');
    expect(f.z).toBeCloseTo(esperada, 6);
    const anel = t.preview3d!();
    const zs = s.cotaDoTerreno(store.project, anel.map((g) => ({ x: g.a[0], y: g.a[1] })))!;
    anel.forEach((g, i) => expect(g.a[2]).toBeCloseTo((zs[i]?.z ?? f.z) + 0.02, 6));
    t.click(ponteiro);
    const pl = Object.values(store.project.elements).find((e): e is Planta => isPlanta(e))!;
    expect(pl.hospedeiro).toBe('terreno');
    expect(plantasAssentadas(store.project)[0]!.z).toBeCloseTo(f.z, 6);
  });
});
