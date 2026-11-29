/**
 * Varredura `forma do vão × geometria da parede` com o Rust REAL (ficha EV-1). Não corrige produto: registra a TABELA de
 * veredito como golden de regressão (`tests/golden/varredura-formas.json`) e fixa o contrato documentado: reta, curva e
 * inclinada RETA furam a forma; só a curva inclinada ignora com o aviso `forma-vao-ignorada-na-parede` nesta entrega
 * (docs/esquadrias/FURO-INCLINADO §6). Roda só em `npm run test:wasm`; sem o binário com as exportações a suíte é pulada.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { definirClienteFuroContorno, instalarClienteFuroReal } from '../packages/engine/src/index.ts';
import { carregarFuroQuant } from '../packages/geom/src/index.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';
import {
  FORMAS_VARREDURA, PAREDES_VARREDURA, avaliarCelula, compararComGolden, type CelulaVarredura,
} from './helpers/varreduraFuro.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
const temExportacoes = ((): boolean => {
  if (!bytes) return false;
  try {
    const n = WebAssembly.Module.exports(new WebAssembly.Module(new Uint8Array(bytes))).map((e) => e.name);
    return ['furo_prisma_furar', 'furo_retorno_vao', 'furo_quant_vao', 'furo_quant_parede'].every((x) => n.includes(x));
  } catch {
    return false;
  }
})();

const chave = (c: CelulaVarredura): string => `${c.forma} + ${c.parede}`;

describe.skipIf(!temExportacoes)(`varredura das formas do vão x geometrias de parede (pulado sem as exportações; wasm: ${caminho})`, () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    const r = await instalarClienteFuroReal(bytes as Uint8Array);
    expect(r).toMatchObject({ instalado: true, prisma: true, retorno: true });
    await carregarFuroQuant(bytes as Uint8Array);
  });
  afterAll(() => definirClienteFuroContorno(null));

  it('avalia todas as combinações e compara com o golden da tabela (forma x parede)', () => {
    const celulas: CelulaVarredura[] = [];
    for (const parede of PAREDES_VARREDURA) {
      for (const forma of FORMAS_VARREDURA) celulas.push(avaliarCelula(forma, parede));
    }
    expect(celulas).toHaveLength(FORMAS_VARREDURA.length * PAREDES_VARREDURA.length);
    compararComGolden('varredura-formas.json', celulas);

    const da = (forma: string, parede: string): CelulaVarredura => celulas.find((c) => c.forma === forma && c.parede === parede)!;

    // Contrato 1: parede reta fura a meia-lua e o arco abatido por contorno, com o volume certo.
    for (const forma of ['meia-lua', 'arco abatido']) expect(da(forma, 'reta').veredito, `${forma} + reta`).toBe('OK');
    // Contrato 2: parede curva (flecha +1 e -1) também fura as duas formas por contorno.
    for (const parede of ['curva +1', 'curva -1']) {
      for (const forma of ['meia-lua', 'arco abatido']) expect(da(forma, parede).veredito, `${forma} + ${parede}`).toBe('OK');
    }

    // Contrato 3: a curva INCLINADA (sag e tilt) ignora a forma COM o aviso; listar as violações pelo nome faz o defeito aparecer.
    const forcadas: Record<string, { tilt?: number; sag?: number }> = Object.fromEntries(PAREDES_VARREDURA.map((p) => [p.nome, p.extra]));
    const curvaInclinada = (nome: string): boolean => (forcadas[nome]!.tilt ?? 0) !== 0 && (forcadas[nome]!.sag ?? 0) !== 0;
    const violam = celulas.filter((c) => {
      const ehRect = FORMAS_VARREDURA.find((f) => f.nome === c.forma)!.shape.kind === 'rect';
      return curvaInclinada(c.parede) && !ehRect && !c.cortou && c.veredito !== 'PAREDE_INVALIDA' && !c.avisos.includes('forma-vao-ignorada-na-parede');
    }).map(chave);
    expect(violam, 'células curva+inclinada que ignoraram a forma sem o aviso forma-vao-ignorada-na-parede').toEqual([]);

    // Contrato 3b: a inclinada RETA (sem curva) fura a forma, sem o aviso.
    const retaInclinada = celulas.filter((c) => {
      const ehRect = FORMAS_VARREDURA.find((f) => f.nome === c.forma)!.shape.kind === 'rect';
      return (forcadas[c.parede]!.tilt ?? 0) !== 0 && (forcadas[c.parede]!.sag ?? 0) === 0 && !ehRect && c.veredito !== 'PAREDE_INVALIDA';
    });
    expect(retaInclinada.map((c) => `${chave(c)}:${c.veredito}`)).toEqual(retaInclinada.map((c) => `${chave(c)}:OK`));
    expect(retaInclinada.filter((c) => c.avisos.includes('forma-vao-ignorada-na-parede')).map(chave)).toEqual([]);

    // Contrato 4: nenhuma célula cai em exceção.
    expect(celulas.filter((c) => c.veredito === 'ERRO').map(chave)).toEqual([]);
  });
});
