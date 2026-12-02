import type { QuadroDeCargas } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import {
  CABECALHO_QUADRO_DE_CARGAS,
  csvQuadroDeCargas,
  descricaoDoCircuito,
  resumoDoQuadroDeCargas,
  textoComprimentoDoCircuito,
  textoPosicoesLivres,
} from './quadroDeCargasTexto.ts';

/** Quadro montado à mão (o engine é testado à parte): dois circuitos, 6 posições e 4 livres. */
const quadro: QuadroDeCargas = {
  quadroId: 'qd',
  nome: 'QD 1A',
  posicoes: 6,
  linhas: [
    {
      circuitoId: 'cir_2',
      nome: 'C1',
      tipo: 'Iluminação',
      notas: '',
      tensao: 220,
      pontos: { tomadas: 0, interruptores: 0, luminarias: 1, outros: 0 },
      potenciaVA: 30,
      comprimentoM: 3.5,
      semCaminho: 0,
      cor: '#1c7ed6',
      alertas: [],
    },
    {
      circuitoId: 'cir_1',
      nome: 'C2',
      tipo: 'Tomadas de uso geral',
      notas: 'cozinha; bancada',
      tensao: 127,
      pontos: { tomadas: 1, interruptores: 1, luminarias: 0, outros: 0 },
      potenciaVA: 700,
      comprimentoM: 5,
      semCaminho: 0,
      cor: '#d9480f',
      alertas: ['1 ponto(s) com 0 VA', '2 ponto(s) órfão(s)'],
    },
  ],
  totalVA: 730,
  circuitos: 2,
  posicoesLivres: 4,
};

const linhas = (csv: string): string[] => csv.split('\n');

describe('CSV do quadro de cargas', () => {
  it('começa pelo cabeçalho de colunas, na ordem fixa', () => {
    expect(linhas(csvQuadroDeCargas(quadro))[0]).toBe('Circuito;Descrição;Tensão (V);Tomadas;Interruptores;Luminárias;Outros pontos;Potência (VA);Comprimento (m);Cor;Alertas');
    expect(CABECALHO_QUADRO_DE_CARGAS).toHaveLength(11);
  });

  it('tem uma linha por circuito, com tipo, pontos, VA, comprimento e cor', () => {
    const [, c1, c2] = linhas(csvQuadroDeCargas(quadro));
    expect(c1).toBe('C1;Iluminação;220;0;0;1;0;30;3,5;#1c7ed6;');
    expect(c2).toBe('C2;"Tomadas de uso geral: cozinha; bancada";127;1;1;0;0;700;5;#d9480f;"1 ponto(s) com 0 VA; 2 ponto(s) órfão(s)"');
  });

  it('usa vírgula decimal no comprimento (padrão dos CSV existentes)', () => {
    expect(linhas(csvQuadroDeCargas(quadro))[1]).toContain(';3,5;');
    expect(csvQuadroDeCargas(quadro)).not.toMatch(/\d\.\d/);
  });

  it('rodapé com total de VA, circuitos, posições e posições livres', () => {
    const rodape = linhas(csvQuadroDeCargas(quadro)).slice(-5);
    expect(rodape).toEqual(['Quadro;QD 1A', 'Total (VA);730 VA', 'Circuitos;2', 'Posições do quadro;6', 'Posições livres;4']);
  });

  it('circuito sem caminho aparece como "sem caminho" e o quadro virtual sem posições como "não se aplica"', () => {
    const semQuadro: QuadroDeCargas = {
      quadroId: null,
      nome: 'Sem quadro',
      posicoes: null,
      linhas: [{ ...quadro.linhas[0]!, nome: 'SQ', comprimentoM: null, semCaminho: 1 }],
      totalVA: 30,
      circuitos: 1,
      posicoesLivres: null,
    };
    const csv = csvQuadroDeCargas(semQuadro);
    expect(linhas(csv)[1]).toContain(';sem caminho;');
    expect(csv).toContain('Quadro;Sem quadro');
    expect(csv).toContain('Posições do quadro;não se aplica');
    expect(csv).toContain('Posições livres;não se aplica');
  });

  it('campo com ";" vai entre aspas e aspas internas são duplicadas', () => {
    const q: QuadroDeCargas = { ...quadro, linhas: [{ ...quadro.linhas[1]!, notas: 'a "b"; c' }] };
    expect(linhas(csvQuadroDeCargas(q))[1]).toMatch(/^C2;"Tomadas de uso geral: a ""b""; c";/);
  });

  it('posições livres negativas aparecem com o sinal', () => {
    expect(csvQuadroDeCargas({ ...quadro, posicoesLivres: -2 })).toContain('Posições livres;-2');
    expect(textoPosicoesLivres({ posicoesLivres: -2 })).toBe('-2');
  });

  it('não tem coluna nem texto de corrente, seção, disjuntor, queda de tensão ou demanda', () => {
    const proibidos = /corrente|seç|secao|disjuntor|queda|demanda|current|breaker|section|fator de demanda/i;
    const csv = csvQuadroDeCargas(quadro);
    expect(csv).not.toMatch(proibidos);
    expect(CABECALHO_QUADRO_DE_CARGAS.join(' ')).not.toMatch(proibidos);
    expect(resumoDoQuadroDeCargas(quadro).flat().join(' ')).not.toMatch(proibidos);
  });
});

describe('textos do quadro de cargas', () => {
  it('descrição combina o tipo com as notas do usuário, ou só o tipo quando não há notas', () => {
    expect(descricaoDoCircuito({ tipo: 'Iluminação', notas: '' })).toBe('Iluminação');
    expect(descricaoDoCircuito({ tipo: 'Iluminação', notas: '  sala  ' })).toBe('Iluminação: sala');
  });

  it('comprimento sem caminho mostra "sem caminho"; com traçado, metros com até 3 casas (zeros à direita somem, como nos CSV existentes) e vírgula', () => {
    expect(textoComprimentoDoCircuito({ comprimentoM: null })).toBe('sem caminho');
    expect(textoComprimentoDoCircuito({ comprimentoM: 5 })).toBe('5 m');
  });

  it('resumo do rodapé tem total, circuitos, posições e posições livres, nesta ordem', () => {
    expect(resumoDoQuadroDeCargas(quadro)).toEqual([
      ['Total (VA)', '730 VA'],
      ['Circuitos', '2'],
      ['Posições do quadro', '6'],
      ['Posições livres', '4'],
    ]);
  });

  it('quadro sem circuitos: o CSV traz só o cabeçalho e o rodapé', () => {
    const vazio: QuadroDeCargas = { quadroId: 'qd', nome: 'QD 1A', posicoes: 6, linhas: [], totalVA: 0, circuitos: 0, posicoesLivres: 6 };
    const l = linhas(csvQuadroDeCargas(vazio));
    expect(l).toHaveLength(1 + 5);
    expect(l[0]).toBe(CABECALHO_QUADRO_DE_CARGAS.join(';'));
    expect(l).toContain('Posições livres;6');
  });
});
