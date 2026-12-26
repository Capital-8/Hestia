import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { iniciarDespachoKernel } from '@hestia/engine';
import { medicaoOperacoes } from '@hestia/geom';
import { fuseBands } from '../packages/engine/src/bandFuse.ts';
import { CASO_DO_PISO } from './bandFuse.casos.ts';
import { descreverFusaoDeFaixas } from './bandFuse.corpo.ts';

beforeAll(async () => {
  const b = readFileSync(new URL('../packages/geom/assets/geom_wasm.wasm', import.meta.url));
  await iniciarDespachoKernel({ fatiaA: true, fatiaB: true, sombra: false }, async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
});

it('usa o kernel do programa', () => {
  fuseBands(CASO_DO_PISO);
  expect(medicaoOperacoes().origem).toBe('rust');
});

descreverFusaoDeFaixas();
