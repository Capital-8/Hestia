import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gerarEspecie, TODAS } from '../tools/vegetacao2d/gerador.mts';
import { medirDesenho } from '../tools/vegetacao2d/medida.mts';

const salvo = (id: string): string => readFileSync(join(import.meta.dirname, '../packages/render/src/vegetacao/desenho2d/dados', `${id}.json`), 'utf8');

/** O catálogo inteiro passa de 60 s de cálculo síncrono: devolver o controle entre espécies deixa o vitest responder. */
const ceder = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('gerador do desenho 2D da vegetação', () => {
  it('gerar de novo dá exatamente os arquivos do repositório, do catálogo inteiro', async () => {
    for (const id of TODAS) {
      expect(gerarEspecie(id).texto, id).toBe(salvo(id));
      await ceder();
    }
  }, 600_000);
});

/** Limites gerais; as exceções são espécies de folhagem rala ou de traço já aprovado, com o limite próprio de cada uma. */
const SOBREPOSICAO_MINIMA = 0.5;
const FORA_MAXIMO = 0.15;
const PISOS: Readonly<Record<string, number>> = { tamareira_fenix: 0.27, barba_de_serpente: 0.38 };
const TETOS: Readonly<Record<string, number>> = { flamboyant: 0.21, salgueiro_chorao: 0.22 };

describe('desenho 2D contra a silhueta do modelo 3D, de todo o catálogo', () => {
  it('sobrepõe a silhueta, não solta traço para fora nem folha desligada, na fachada e na planta', async () => {
    const falhas: string[] = [];
    for (const id of TODAS) {
      await ceder();
      for (const [vista, m] of Object.entries(medirDesenho(id, salvo(id)))) {
        if (m.sobreposicao < (PISOS[id] ?? SOBREPOSICAO_MINIMA)) falhas.push(`${id} ${vista}: sobreposição ${m.sobreposicao.toFixed(2)}`);
        if (m.fora > (TETOS[id] ?? FORA_MAXIMO)) falhas.push(`${id} ${vista}: fora ${m.fora.toFixed(3)}`);
        if (m.solta > 0.01) falhas.push(`${id} ${vista}: solta ${m.solta.toFixed(3)}`);
      }
    }
    expect(falhas).toEqual([]);
  }, 600_000);
});
