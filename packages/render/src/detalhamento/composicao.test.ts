import { describe, expect, it } from 'vitest';
import { detalharBloco, detalharEstaca, detalharLaje, detalharPilar, detalharSapata } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { tamanhoDoDesenhoMm } from './compor.ts';
import type { DetalheElemento } from './tipos.ts';

const E = projetoEstrutural();
const EN = { lang: 'en' as const };

const todos: [string, DetalheElemento][] = [
  ...E.pilares.map((i): [string, DetalheElemento] => [`pilar ${i}`, detalharPilar(E.project, i, EN)]),
  ...E.sapatas.map((i): [string, DetalheElemento] => [`sapata ${i}`, detalharSapata(E.project, i, EN)]),
  ...E.blocos.map((i): [string, DetalheElemento] => [`bloco ${i}`, detalharBloco(E.project, i, EN)]),
  ...E.estacas.map((i): [string, DetalheElemento] => [`estaca ${i}`, detalharEstaca(E.project, i, EN)]),
  ...E.lajes.map((i): [string, DetalheElemento] => [`laje ${i}`, detalharLaje(E.project, i, EN)]),
];

describe('composição contínua do detalhamento: todo tipo de peça', () => {
  it.each(todos)('%s: todos os desenhos têm posição, cabem na composição e não se sobrepõem', (_n, d) => {
    expect(d.desenhos.length).toBeGreaterThan(0);
    expect(d.composicao).toBeDefined();
    const c = d.composicao!;
    const caixas = d.desenhos.map((x) => {
      expect(x.posicao, x.id).toBeDefined();
      const { w, h } = tamanhoDoDesenhoMm(x);
      return { id: x.id, x0: x.posicao!.x, y0: x.posicao!.y, x1: x.posicao!.x + w, y1: x.posicao!.y + h };
    });
    for (const b of caixas) {
      expect(b.x0, b.id).toBeGreaterThanOrEqual(-0.01);
      expect(b.y0, b.id).toBeGreaterThanOrEqual(-0.01);
      expect(b.x1, b.id).toBeLessThanOrEqual(c.larguraMm + 0.01);
      expect(b.y1, b.id).toBeLessThanOrEqual(c.alturaMm + 0.01);
    }
    // O pilar usa blocos livres (seção ao lado do lance, caixas de cotas se encostam); nos demais as caixas não se cruzam.
    if (!_n.startsWith('pilar')) for (let i = 0; i < caixas.length; i++) for (let j = i + 1; j < caixas.length; j++) {
      const a = caixas[i]!;
      const b = caixas[j]!;
      const sobre = a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5;
      expect(sobre, `${a.id} × ${b.id}`).toBe(false);
    }
  });

  it.each(todos)('%s: cada posição distinta tem um detalhe de dobramento próprio', (_n, d) => {
    const formas = d.desenhos.filter((x) => x.id.startsWith('forma-N'));
    const ids = formas.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of formas) {
      // A legenda fecha a conta: C = a + b + … = total (anel: C = ø × π + sobra = total, com a soma entre parênteses).
      const textos = f.lista.labels.map((l) => l.text);
      const anel = textos.map((t) => /^C = ø[\d.]+ × π (?:\+ [\d.]+ \+ [\d.]+|[+-] \d+) = (\d+) cm {2}\((\d+) \+ (\d+)\)/.exec(t)).find((m) => m);
      if (anel) {
        expect(Number(anel[2]) + Number(anel[3]), f.id).toBe(Number(anel[1]));
        continue;
      }
      // Barra reta: um trecho só, sem soma a mostrar.
      if (textos.some((t) => /^C = \d+ cm$/.test(t))) continue;
      // Trecho com meio centímetro (lados iguais dividindo 1 cm) sai com a vírgula do idioma: 34,5.
      const re = /^C = (\d+(?:[.,]5)?(?: \+ \d+(?:[.,]5)?)*) = (\d+) cm/;
      const soma = textos.find((t) => re.test(t));
      expect(soma, f.id).toBeDefined();
      const m = re.exec(soma!)!;
      const parcelas = m[1]!.split(' + ').map((v) => Number(v.replace(',', '.')));
      expect(parcelas.reduce((s, q) => s + q, 0), f.id).toBe(Number(m[2]));
    }
  });
});
