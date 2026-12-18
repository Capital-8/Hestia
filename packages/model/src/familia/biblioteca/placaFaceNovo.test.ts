import { describe, expect, it } from 'vitest';
import {
  CORES_PLACA,
  TAMANHOS_PADRAO_PLACA,
  avisoIdiomaTextoPlaca,
  facePlaca,
  facePlacaPartes,
  textoPadraoPlaca,
  type ConteudoPlaca,
  type TecnologiaFace,
} from './placaFace.ts';
import { ESPESSURA_FONTE, formasDoTexto, larguraTextoPlaca } from './placaFaceFonte.ts';
import { caixaDasFormas } from './placaFaceGeom.ts';
import { PESSOA_SAIDA, figuraDoConteudo, painelDaSaida, pessoaCorrendo, pessoasReunidas } from './placaFaceFiguras.ts';
import type { FormaFace } from './placaFaceTipos.ts';

const tinta = { cor: CORES_PLACA.claroFotoluminescente, fundo: CORES_PLACA.verde, proibicao: CORES_PLACA.vermelho };

function caixa(formas: readonly FormaFace[]): { x0: number; y0: number; x1: number; y1: number } {
  const c = caixaDasFormas([...formas]);
  if (!c) throw new Error('formas vazias');
  return c;
}

function dentro(face: ReturnType<typeof facePlaca>): boolean {
  return face.formas.every((f) =>
    [f.pontos, ...(f.furos ?? [])].every((anel) => anel.every(([x, y]) => x >= -1e-6 && x <= face.largura + 1e-6 && y >= -1e-6 && y <= face.altura + 1e-6)));
}

describe('face das placas: correções visuais', () => {
  it('fonte negrito de sinalização: traço ≈ 0,19 da altura da maiúscula, I com largura e altura fechadas', () => {
    expect(ESPESSURA_FONTE).toBeCloseTo(0.19, 6);
    const i = formasDoTexto('I', CORES_PLACA.preto);
    const c = caixa(i);
    expect(c.x1 - c.x0).toBeCloseTo(ESPESSURA_FONTE, 2);
    expect(c.y1 - c.y0).toBeCloseTo(1, 3);
    const e = formasDoTexto('E', CORES_PLACA.preto);
    const ce = caixa(e);
    expect(ce.y0).toBeCloseTo(0, 2);
    expect(ce.y1).toBeCloseTo(1, 2);
    expect(ce.x0).toBeCloseTo(0, 2);
  });

  it('espaçamento óptico regular: I tem folga maior e USCITA não fica mais estreita que as letras somadas', () => {
    const i = larguraTextoPlaca('I');
    const ii = larguraTextoPlaca('II');
    expect(ii - i).toBeGreaterThan(i + 0.08);
    const uscita = larguraTextoPlaca('USCITA');
    const soma = ['U', 'S', 'C', 'I', 'T', 'A'].reduce((s, c) => s + larguraTextoPlaca(c), 0);
    expect(uscita).toBeGreaterThan(soma);
  });

  it('sob a figura, palavra longa não é partida: condensa a letra e fica dentro da placa; entre palavras há espaço maior que entre letras', () => {
    const partes = facePlacaPartes({ conteudo: 'ponto_encontro', modo: 'figura_texto', lang: 'de', largura: 600, altura: 850, tecnologia: 'fotoluminescente' });
    expect(partes.linhasTexto).toEqual(['SAMMELPLATZ']);
    const linha = caixa(partes.texto);
    expect((linha.x1 - linha.x0) / (linha.y1 - linha.y0)).toBeLessThan(larguraTextoPlaca('SAMMELPLATZ'));
    expect(dentro(partes.face)).toBe(true);
    const espacoEntreLetras = larguraTextoPlaca('HH') - 2 * larguraTextoPlaca('H');
    const espacoEntrePalavras = larguraTextoPlaca('H H') - 2 * larguraTextoPlaca('H');
    expect(espacoEntrePalavras).toBeGreaterThan(espacoEntreLetras * 3);
  });

  it('texto longo quebra em 2 ou 3 linhas centradas e garante maiúscula >= 8% da altura', () => {
    const conteudos: ConteudoPlaca[] = ['proibido_elevador_incendio', 'abrigo_hidrante', 'acionador_alarme', 'telefone_emergencia'];
    for (const conteudo of conteudos) {
      for (const [largura, altura] of [[300, 180], [320, 180], [200, 200]] as const) {
        const partes = facePlacaPartes({ conteudo, modo: 'figura_texto', lang: 'pt', largura, altura, tecnologia: 'fotoluminescente' });
        expect(partes.linhasTexto?.length, `${conteudo} ${largura}x${altura}`).toBeGreaterThanOrEqual(2);
        expect(partes.linhasTexto?.length).toBeLessThanOrEqual(3);
        expect(partes.escalaTexto ?? 0, `${conteudo} ${largura}x${altura}`).toBeGreaterThanOrEqual(0.08 * altura - 1e-6);
        expect(dentro(partes.face)).toBe(true);
      }
    }
  });

  it('saída em pessoa correndo: tronco inclinado, passada larga e braços opostos, vazada num painel claro', () => {
    const pessoa = pessoaCorrendo(CORES_PLACA.claroFotoluminescente);
    const cp = caixa(pessoa);
    expect(cp.x1 - cp.x0).toBeGreaterThan(35);
    expect(cp.y1 - cp.y0).toBeGreaterThan(60);
    // Braço/antecedente e pernas em oposição: há formas à direita e à esquerda do tronco em alturas diferentes.
    expect(cp.x0).toBeLessThan(5);
    expect(cp.x1).toBeGreaterThan(40);
    // Composição das referências: painel claro (a porta) com a pessoa na cor do fundo, sem sair dele à direita nem em cima.
    const [painel, ...vazados] = painelDaSaida(tinta.cor, tinta.fundo);
    expect(painel!.cor).toBe(tinta.cor);
    expect(vazados.length).toBeGreaterThanOrEqual(2);
    expect(vazados.every((f) => f.cor === tinta.fundo)).toBe(true);
    const cd = caixa([painel!]);
    const cv = caixa(vazados);
    expect(cv.x0).toBeGreaterThanOrEqual(cd.x0);
    expect(cv.x1).toBeLessThanOrEqual(cd.x1 + 1e-6);
    expect(cv.y1).toBeLessThan(cd.y1);
  });

  it('escadas: pé afastado do degrau (pessoa termina antes do primeiro degrau)', () => {
    expect(PESSOA_SAIDA.x1).toBeLessThan(50);
    for (const conteudo of ['saida_escada_subindo', 'saida_escada_descendo'] as const) {
      const formas = figuraDoConteudo(conteudo, tinta);
      const c = caixa(formas);
      expect(c.x1 - c.x0).toBeGreaterThan(50);
      // Nenhuma forma atravessa o vão entre a pessoa e os degraus.
      for (const f of formas) {
        const cf = caixa([f]);
        expect(cf.x1 <= 48 || cf.x0 >= 53, `${conteudo}: forma no vão (${cf.x0}..${cf.x1})`).toBe(true);
      }
    }
    // Para a esquerda é o espelho: degraus de um lado e a pessoa do outro.
    for (const conteudo of ['saida_escada_subindo_esq', 'saida_escada_descendo_esq'] as const) {
      for (const f of figuraDoConteudo(conteudo, tinta)) {
        const cf = caixa([f]);
        expect(cf.x0 >= 52 || cf.x1 <= 47, `${conteudo}: forma no vão (${cf.x0}..${cf.x1})`).toBe(true);
      }
    }
  });

  it('acionador de alarme: quadro claro com o botão em anel no centro, como nas referências', () => {
    const [quadro, botao] = figuraDoConteudo('acionador_alarme', tinta);
    expect(quadro!.cor).toBe(tinta.cor);
    expect(botao!.cor).toBe(tinta.fundo);
    expect(botao!.furos?.length).toBe(1);
    const cq = caixa([quadro!]);
    const cb = caixa([botao!]);
    expect((cb.x0 + cb.x1) / 2).toBeCloseTo((cq.x0 + cq.x1) / 2, 6);
    expect((cb.y0 + cb.y1) / 2).toBeCloseTo((cq.y0 + cq.y1) / 2, 6);
    expect((cb.x1 - cb.x0) / (cq.x1 - cq.x0)).toBeGreaterThan(0.7);
    // Placa nova em pé: o botão fica em cima e as palavras no quadro claro de baixo.
    const partes = facePlacaPartes({ conteudo: 'acionador_alarme', modo: 'figura_texto', lang: 'pt', largura: 200, altura: 280, tecnologia: 'fotoluminescente' });
    expect(partes.linhasTexto?.join(' ')).toBe('ALARME DE INCÊNDIO');
    expect(caixa(partes.figura).y0).toBeGreaterThan(caixa(partes.texto).y1);
    expect(partes.texto.every((f) => f.cor === CORES_PLACA.vermelho)).toBe(true);
  });

  it('telefone de emergência: fone em diagonal, ouvido em cima à esquerda, bocal embaixo à direita e cabo curvo (não um arco de fone de ouvido)', () => {
    const formas = figuraDoConteudo('telefone_emergencia', tinta);
    const c = caixa(formas);
    // Ocupa o quadro (diagonal), com a mesma largura e altura aproximadas.
    expect(Math.abs((c.x1 - c.x0) - (c.y1 - c.y0))).toBeLessThan(30);
    const cabo = formas.find((f) => f.pontos.length > 30);
    expect(cabo).toBeDefined();
    const meioX = (c.x0 + c.x1) / 2;
    const meioY = (c.y0 + c.y1) / 2;
    const conchas = formas.filter((f) => f.pontos.length <= 8);
    // Uma concha no canto superior esquerdo e outra no inferior direito.
    expect(conchas.some((f) => { const cf = caixa([f]); return cf.x1 < meioX + 12 && cf.y0 > meioY - 12; })).toBe(true);
    expect(conchas.some((f) => { const cf = caixa([f]); return cf.x0 > meioX - 12 && cf.y1 < meioY + 12; })).toBe(true);
    // Nada de duas pernas simétricas penduradas (a leitura de fone de ouvido).
    expect(conchas.some((f) => { const cf = caixa([f]); return cf.x0 < c.x0 + 6 && cf.y1 < c.y0 + 40; })).toBe(false);
  });

  it('proibido usar elevador: labareda com pontas curvas (não um castelo)', () => {
    const formas = figuraDoConteudo('proibido_elevador_incendio', tinta);
    expect(formas.length).toBeGreaterThanOrEqual(7);
    const c = caixa(formas);
    expect(c.x1 - c.x0).toBeGreaterThan(35);
    expect(c.y1 - c.y0).toBeGreaterThan(35);
    // A labareda tem um contorno sinuoso (muitos vértices) e ponta acima da cabine.
    const sinuosa = formas.some((f) => f.pontos.length > 28);
    expect(sinuosa).toBe(true);
  });

  it('abrigo de hidrante: mangueira enrolada em espiral com o esguicho no alto', () => {
    const [espiral, ...esguicho] = figuraDoConteudo('abrigo_hidrante', tinta);
    expect(espiral!.pontos.length).toBeGreaterThan(150);
    const c = caixa([espiral!]);
    expect(c.x1 - c.x0).toBeGreaterThan(55);
    expect(c.y1 - c.y0).toBeGreaterThan(55);
    expect(esguicho.length).toBeGreaterThanOrEqual(2);
    expect(esguicho.every((f) => caixa([f]).y0 > (c.y0 + c.y1) / 2)).toBe(true);
    expect(Math.max(...esguicho.map((f) => caixa([f]).x1))).toBeGreaterThan(c.x1);
  });

  it('mangotinho: carretel de lado com as voltas entre as flanges, volante à direita e a ponta pendurada', () => {
    const formas = figuraDoConteudo('mangotinho', tinta);
    // Voltas da mangueira: barras em pé, lado a lado.
    const voltas = formas.filter((f) => { const cf = caixa([f]); return cf.y1 - cf.y0 > 40 && cf.x1 - cf.x0 < 8; });
    expect(voltas.length).toBeGreaterThanOrEqual(6);
    const volante = formas.find((f) => (f.furos?.length ?? 0) > 0)!;
    expect(caixa([volante]).x0).toBeGreaterThan(Math.max(...voltas.map((f) => caixa([f]).x1)));
    // Esguicho solto abaixo do carretel.
    expect(formas.some((f) => caixa([f]).y1 < 25)).toBe(true);
  });

  it('ponto de encontro: quatro setas dos cantos para o centro e o grupo de pessoas no meio', () => {
    const formas = pessoasReunidas(tinta.cor);
    const setas = formas.filter((f) => { const cf = caixa([f]); return (cf.x1 < 40 || cf.x0 > 60) && (cf.y1 < 40 || cf.y0 > 60); });
    expect(setas).toHaveLength(4);
    const pessoas = formas.filter((f) => !setas.includes(f));
    const c = caixa(pessoas);
    expect((c.x0 + c.x1) / 2).toBeCloseTo(50, 6);
    expect(pessoas.length).toBeGreaterThanOrEqual(5);
  });
});

describe('face das placas: segunda linha, modo texto, cores e tamanhos', () => {
  it('texto2 é opcional, menor que a principal e fica abaixo sem sobrepor a figura', () => {
    const base = { conteudo: 'saida_direita' as const, modo: 'figura_texto' as const, lang: 'pt' as const, largura: 320, altura: 180, tecnologia: 'fotoluminescente' as const };
    const sem = facePlacaPartes(base);
    const com = facePlacaPartes({ ...base, texto2: 'EXIT' });
    expect(sem.texto2).toEqual([]);
    expect(com.texto2.length).toBeGreaterThan(0);
    const h1 = caixa(com.texto).y1 - caixa(com.texto).y0;
    const h2 = caixa(com.texto2).y1 - caixa(com.texto2).y0;
    expect(h2).toBeLessThan(h1);
    expect(caixa(com.texto2).y1).toBeLessThanOrEqual(caixa(com.texto).y0 + 1e-6);
    const cf = caixa(com.figura);
    const ct2 = caixa(com.texto2);
    const separadas = cf.x1 <= ct2.x0 + 1e-6 || ct2.x1 <= cf.x0 + 1e-6 || cf.y1 <= ct2.y0 + 1e-6 || ct2.y1 <= cf.y0 + 1e-6;
    expect(separadas).toBe(true);
    expect(dentro(com.face)).toBe(true);
  });

  it('modo texto de saída: só palavra e seta abaixo, sem pessoa nem porta', () => {
    const partes = facePlacaPartes({ conteudo: 'saida_direita', modo: 'texto', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    expect(partes.texto.length).toBeGreaterThan(0);
    expect(partes.figura.length).toBeGreaterThan(0);
    const cf = caixa(partes.figura);
    const ct = caixa(partes.texto);
    expect(cf.y1).toBeLessThanOrEqual(ct.y0 + 1e-6);
    const figMode = facePlacaPartes({ conteudo: 'saida_direita', modo: 'figura', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    expect(partes.figura.length).toBeLessThan(figMode.figura.length);
    const direita = caixa(partes.figura);
    const cima = caixa(facePlacaPartes({ conteudo: 'saida_cima', modo: 'texto', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' }).figura);
    expect(direita.x1 - direita.x0).toBeGreaterThan(direita.y1 - direita.y0);
    expect(cima.y1 - cima.y0).toBeGreaterThan(cima.x1 - cima.x0);
    expect(partes.figura.every((f) => f.cor === CORES_PLACA.claroFotoluminescente)).toBe(true);
  });

  it('modo texto não tem seta nos conteúdos que não são de saída', () => {
    const partes = facePlacaPartes({ conteudo: 'extintor', modo: 'texto', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    expect(partes.figura).toEqual([]);
    expect(partes.texto.length).toBeGreaterThan(0);
  });

  it('tecnologia iluminada no modo texto: letras e seta vermelhas sobre fundo branco; fotoluminescente clara sobre verde', () => {
    for (const tecnologia of ['iluminada', 'fotoluminescente'] as TecnologiaFace[]) {
      const face = facePlaca({ conteudo: 'saida_direita', modo: 'texto', texto2: 'EXIT', lang: 'pt', largura: 300, altura: 150, tecnologia });
      if (tecnologia === 'iluminada') {
        expect(face.corFundo).toBe(CORES_PLACA.branco);
        expect(face.formas.length).toBeGreaterThan(0);
        expect(face.formas.every((f) => f.cor === CORES_PLACA.vermelho)).toBe(true);
      } else {
        expect(face.corFundo).toBe(CORES_PLACA.verde);
        expect(face.formas.length).toBeGreaterThan(0);
        expect(face.formas.every((f) => f.cor === CORES_PLACA.claroFotoluminescente)).toBe(true);
      }
    }
  });

  it('exporta os nove tamanhos padrão na ordem pedida', () => {
    expect(TAMANHOS_PADRAO_PLACA.map((x) => [x.largura, x.altura])).toEqual([
      [250, 160], [500, 320], [200, 100], [240, 120], [300, 150], [400, 200], [600, 300], [700, 350], [1000, 500],
    ]);
  });

  it('aviso de idioma: projeto em português com saída em outra língua sugere a segunda linha', () => {
    expect(avisoIdiomaTextoPlaca('saida_direita', 'EXIT', 'pt')).toBe(true);
    expect(avisoIdiomaTextoPlaca('saida_direita', 'SAÍDA DE EMERGÊNCIA', 'pt')).toBe(false);
    expect(avisoIdiomaTextoPlaca('saida_direita', 'EXIT', 'en')).toBe(false);
    expect(avisoIdiomaTextoPlaca('extintor', 'FIRE EXTINGUISHER', 'pt')).toBe(false);
    expect(avisoIdiomaTextoPlaca('saida_direita', textoPadraoPlaca('saida_direita', 'pt'), 'pt')).toBe(false);
  });
});
