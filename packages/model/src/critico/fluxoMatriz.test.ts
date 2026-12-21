import { describe, expect, it } from 'vitest';
import {
  analisarFluxo,
  caminhoValido,
  descreverViolacaoFluxo,
  mensagemProgramaImpossivel,
  nivelLigacao,
  podeLigar,
  proporLigacoes,
  type GrafoFluxo,
} from './fluxoMatriz.ts';

const grafo = (ambientes: GrafoFluxo['ambientes'], conexoes: GrafoFluxo['conexoes']): GrafoFluxo => ({
  ambientes: ambientes ?? [],
  conexoes: conexoes ?? [],
});

describe('fluxoMatriz: matriz de usos', () => {
  it('classifica os três níveis por par (livre, terminal/ligação interna, proibido)', () => {
    expect(nivelLigacao('sala', 'jantar')).toBe('livre');
    expect(nivelLigacao('circulacao', 'quarto')).toBe('livre');
    expect(nivelLigacao('quarto', 'closet')).toBe('terminal');
    expect(nivelLigacao('quarto', 'banho')).toBe('terminal');
    expect(nivelLigacao('banho', 'closet')).toBe('terminal');
    expect(nivelLigacao('circulacao', 'lavabo')).toBe('terminal');
    expect(nivelLigacao('cozinha', 'servico')).toBe('terminal');
    expect(nivelLigacao('lavabo', 'quarto')).toBe('proibido');
    expect(nivelLigacao('closet', 'circulacao')).toBe('proibido');
    expect(nivelLigacao('banho', 'quarto', { banhoDeSuite: true })).toBe('terminal');
    expect(nivelLigacao('banho', 'circulacao', { banhoDeSuite: true })).toBe('proibido');
    expect(nivelLigacao('banho_suite', 'circulacao')).toBe('proibido');
  });

  it('podeLigar aceita livre e terminal e recusa proibido', () => {
    expect(podeLigar('quarto', 'circulacao')).toBe(true);
    expect(podeLigar('quarto', 'closet')).toBe(true);
    expect(podeLigar('quarto', 'lavabo')).toBe(false);
    expect(podeLigar('banho', 'circulacao')).toBe(true);
    expect(podeLigar('banho', 'circulacao', { banhoDeSuite: true })).toBe(false);
    expect(podeLigar('servico', 'cozinha')).toBe(true);
    expect(podeLigar('servico', 'quarto')).toBe(false);
  });
});

describe('fluxoMatriz: caminhoValido', () => {
  it('aceita quarto direto na circulação com closet e banho de suíte só pela suíte', () => {
    const g = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'q', uso: 'quarto', nome: 'Suíte', suite: true },
        { id: 'c', uso: 'closet', nome: 'Closet' },
        { id: 'b', uso: 'banho', nome: 'Banheiro Suíte', suite: true },
      ],
      [
        { a: 'h', b: 'q' },
        { a: 'q', b: 'c' },
        { a: 'c', b: 'b' },
      ],
    );
    expect(caminhoValido(g)).toBe(true);
    expect(analisarFluxo(g)).toEqual([]);
  });

  it('recusa quarto alcançado apenas por closet ou banho', () => {
    const porCloset = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'c', uso: 'closet', nome: 'Closet' },
        { id: 'q', uso: 'quarto', nome: 'Quarto' },
      ],
      [
        { a: 'h', b: 'c' },
        { a: 'c', b: 'q' },
      ],
    );
    expect(caminhoValido(porCloset)).toBe(false);
    const v = analisarFluxo(porCloset);
    expect(v.map((x) => x.tipo)).toContain('quartoSoPorPrivado');
    expect(v.find((x) => x.tipo === 'quartoSoPorPrivado')?.nivel).toBe('grave');
    expect(v.find((x) => x.tipo === 'quartoSoPorPrivado')?.ambienteIds).toEqual(['q', 'c']);

    const porBanho = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'b', uso: 'banho', nome: 'Banheiro' },
        { id: 'q', uso: 'quarto', nome: 'Quarto' },
      ],
      [
        { a: 'h', b: 'b' },
        { a: 'b', b: 'q' },
      ],
    );
    expect(caminhoValido(porBanho)).toBe(false);
    expect(analisarFluxo(porBanho).map((x) => x.tipo)).toContain('quartoSoPorPrivado');
  });

  it('recusa banho, lavabo e serviço como passagem e aceita terminais', () => {
    const banhoPassagem = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'b', uso: 'banho', nome: 'Banheiro' },
        { id: 's', uso: 'sala', nome: 'Sala' },
      ],
      [
        { a: 'h', b: 'b' },
        { a: 'b', b: 's' },
      ],
    );
    expect(analisarFluxo(banhoPassagem).some((x) => x.tipo === 'banhoPassagem')).toBe(true);

    const lavaboPassagem = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'l', uso: 'lavabo', nome: 'Lavabo' },
        { id: 'q', uso: 'quarto', nome: 'Quarto' },
      ],
      [
        { a: 'h', b: 'l' },
        { a: 'l', b: 'q' },
      ],
    );
    expect(analisarFluxo(lavaboPassagem).some((x) => x.tipo === 'lavaboPassagem')).toBe(true);

    const servicoPassagem = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'v', uso: 'servico', nome: 'Área de Serviço' },
        { id: 'q', uso: 'quarto', nome: 'Quarto' },
      ],
      [
        { a: 'h', b: 'v' },
        { a: 'v', b: 'q' },
      ],
    );
    expect(analisarFluxo(servicoPassagem).some((x) => x.tipo === 'servicoPassagem')).toBe(true);

    const terminais = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'b', uso: 'banho', nome: 'Banheiro' },
        { id: 'l', uso: 'lavabo', nome: 'Lavabo' },
        { id: 'coz', uso: 'cozinha', nome: 'Cozinha' },
        { id: 'v', uso: 'servico', nome: 'Área de Serviço' },
      ],
      [
        { a: 'h', b: 'b' },
        { a: 'h', b: 'l' },
        { a: 'h', b: 'coz' },
        { a: 'coz', b: 'v' },
      ],
    );
    expect(caminhoValido(terminais)).toBe(true);
  });

  it('recusa serviço alcançado só atravessando a zona social sem saída externa', () => {
    const ruim = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 's', uso: 'sala', nome: 'Sala' },
        { id: 'v', uso: 'servico', nome: 'Área de Serviço' },
      ],
      [
        { a: 'h', b: 's' },
        { a: 's', b: 'v' },
      ],
    );
    expect(analisarFluxo(ruim).some((x) => x.tipo === 'servicoSoSocial')).toBe(true);

    const comSaida = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 's', uso: 'sala', nome: 'Sala' },
        { id: 'v', uso: 'servico', nome: 'Área de Serviço' },
      ],
      [
        { a: 'h', b: 's' },
        { a: 's', b: 'v' },
        { a: 'v', b: 'exterior' },
      ],
    );
    expect(caminhoValido(comSaida)).toBe(true);
  });

  it('recusa banho de suíte aberto direto à circulação', () => {
    const ruim = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'q', uso: 'quarto', nome: 'Suíte', suite: true },
        { id: 'b', uso: 'banho', nome: 'Banheiro Suíte', suite: true },
      ],
      [
        { a: 'h', b: 'q' },
        { a: 'q', b: 'b' },
        { a: 'h', b: 'b' },
      ],
    );
    const v = analisarFluxo(ruim);
    expect(v.some((x) => x.tipo === 'banhoSuiteCirc')).toBe(true);
    expect(caminhoValido(ruim)).toBe(false);
  });

  it('recusa ambiente sem acesso e ligação proibida isolada', () => {
    const semAcesso = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'q', uso: 'quarto', nome: 'Quarto' },
      ],
      [],
    );
    expect(caminhoValido(semAcesso)).toBe(false);
    expect(analisarFluxo(semAcesso, { exigirAlcance: true }).map((x) => x.tipo)).toContain('ambienteSemAcesso');

    const proibida = grafo(
      [
        { id: 'h', uso: 'circulacao', nome: 'Circulação' },
        { id: 'c', uso: 'closet', nome: 'Closet' },
      ],
      [{ a: 'h', b: 'c' }],
    );
    expect(analisarFluxo(proibida).map((x) => x.tipo)).toContain('ligacaoProibida');
  });
});

describe('fluxoMatriz: proporLigacoes', () => {
  it('propõe quarto direto na circulação, closet/banho de suíte só na suíte e terminais', () => {
    const ligacoes = proporLigacoes([
      { id: 'sala', uso: 'sala', nome: 'Sala' },
      { id: 'coz', uso: 'cozinha', nome: 'Cozinha' },
      { id: 'circ', uso: 'circulacao', nome: 'Circulação' },
      { id: 'q1', uso: 'suite', nome: 'Suíte 1', suite: true },
      { id: 'c1', uso: 'closet', nome: 'Closet 1' },
      { id: 'b1', uso: 'banho', nome: 'Banheiro Suíte 1', suite: true, suiteDe: 'q1' },
      { id: 'lav', uso: 'lavabo', nome: 'Lavabo' },
      { id: 'srv', uso: 'servico', nome: 'Área de Serviço' },
      { id: 'q2', uso: 'quarto', nome: 'Quarto 2' },
      { id: 'b2', uso: 'banho', nome: 'Banheiro Social' },
    ]);

    const doQuarto1 = ligacoes.filter((l) => l.a === 'q1' || l.b === 'q1').map((l) => (l.a === 'q1' ? l.b : l.a));
    expect(doQuarto1).toContain('circ');
    expect(doQuarto1).toContain('c1');
    expect(doQuarto1).toContain('b1');

    const doCloset = ligacoes.filter((l) => l.a === 'c1' || l.b === 'c1').map((l) => (l.a === 'c1' ? l.b : l.a));
    expect(doCloset).toEqual(['q1']);

    const doLavabo = ligacoes.filter((l) => l.a === 'lav' || l.b === 'lav').map((l) => (l.a === 'lav' ? l.b : l.a));
    expect(doLavabo).toHaveLength(1);
    const doServico = ligacoes.filter((l) => l.a === 'srv' || l.b === 'srv').map((l) => (l.a === 'srv' ? l.b : l.a));
    expect(doServico).toHaveLength(1);
    expect(doServico[0]).toBe('coz');

    const doQ2 = ligacoes.filter((l) => l.a === 'q2' || l.b === 'q2').map((l) => (l.a === 'q2' ? l.b : l.a));
    expect(doQ2).toContain('circ');

    expect(
      caminhoValido(
        grafo(
          [
            { id: 'sala', uso: 'sala' },
            { id: 'coz', uso: 'cozinha' },
            { id: 'circ', uso: 'circulacao' },
            { id: 'q1', uso: 'quarto', suite: true },
            { id: 'c1', uso: 'closet' },
            { id: 'b1', uso: 'banho', suite: true },
            { id: 'lav', uso: 'lavabo' },
            { id: 'srv', uso: 'servico' },
            { id: 'q2', uso: 'quarto' },
            { id: 'b2', uso: 'banho' },
          ],
          ligacoes.map((l) => ({ a: l.a, b: l.b })),
        ),
      ),
    ).toBe(true);
  });

  it('aceita programa resumido por contagens e mantém todos os quartos ligados à circulação', () => {
    const ligacoes = proporLigacoes({ quartos: 3, suites: 2, banheiros: 3, cozinhaIntegrada: false, lavanderia: true });
    for (const q of ['quarto_1', 'quarto_2', 'quarto_3']) {
      const viz = ligacoes.filter((l) => l.a === q || l.b === q).map((l) => (l.a === q ? l.b : l.a));
      expect(viz).toContain('circulacao');
    }
    expect(ligacoes.every((l) => l.nivel !== 'proibido')).toBe(true);
  });
});

describe('fluxoMatriz: textos de erro nos sete idiomas', () => {
  const v = { tipo: 'quartoSoPorPrivado' as const, nivel: 'grave' as const, ambienteIds: ['q', 'c'] };
  it('descreve violação e mensagem de programa impossível em pt, en, es, de, fr, it e pl', () => {
    const nomes = new Map([['q', 'Quarto'], ['c', 'Closet']]);
    const descricoes = (['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const).map((lang) => descreverViolacaoFluxo(lang, v, nomes));
    expect(descricoes[0]).toBe('Quarto só é acessível passando por Closet');
    expect(descricoes[1]).toBe('Quarto can only be reached through Closet');
    expect(descricoes[2]).toBe('Quarto solo es accesible pasando por Closet');
    for (const d of descricoes) expect(d).toContain('Quarto');
    expect(new Set(descricoes).size).toBe(7);
    const mensagens = (['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const).map((lang) =>
      mensagemProgramaImpossivel(lang, descricoes[0]!, 'Circulação ↔ Quarto'),
    );
    expect(mensagens[0]).toContain('matriz de acesso');
    expect(mensagens[1]).toContain('access matrix');
    expect(mensagens[2]).toContain('matriz de acceso');
    expect(mensagens[3]).toContain('Erschließungsmatrix');
    expect(mensagens[4]).toContain('matrice d’accès');
    expect(mensagens[5]).toContain('matrice di accesso');
    expect(mensagens[6]).toContain('macierzy dostępu');
    for (const m of mensagens) expect(m).toContain('Circulação ↔ Quarto');
  });
});
