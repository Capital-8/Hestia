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
import { PESSOA_NA_SAIDA, PESSOA_SAIDA, figuraDoConteudo, pessoaCorrendo, portaAberta } from './placaFaceFiguras.ts';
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
  it('fonte negrito de sinalização: traço ≈ 1/6 da altura da maiúscula, I com largura e altura fechadas', () => {
    expect(ESPESSURA_FONTE).toBeCloseTo(1 / 6, 6);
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

  it('saída em pessoa correndo: tronco inclinado, passada larga, braços opostos, pessoa fora da porta e da seta', () => {
    const pessoa = pessoaCorrendo(CORES_PLACA.claroFotoluminescente);
    const cp = caixa(pessoa);
    expect(cp.x1 - cp.x0).toBeGreaterThan(35);
    expect(cp.y1 - cp.y0).toBeGreaterThan(60);
    // Braço/antecedente e pernas em oposição: há formas à direita e à esquerda do tronco em alturas diferentes.
    expect(cp.x0).toBeLessThan(5);
    expect(cp.x1).toBeGreaterThan(40);
    const porta = portaAberta(CORES_PLACA.claroFotoluminescente);
    const cd = caixa(porta);
    expect(cd.x1).toBeLessThan(25);
    expect(PESSOA_NA_SAIDA.x0).toBeGreaterThan(cd.x1);
    expect(cd.x1).toBeLessThan(PESSOA_NA_SAIDA.x0 - 2);
    expect(PESSOA_NA_SAIDA.x1).toBeLessThan(74);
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
  });

  it('acionador de alarme: botão com mão/dedo apertando, não um alvo concêntrico', () => {
    const formas = figuraDoConteudo('acionador_alarme', tinta);
    const c = caixa(formas);
    expect(c.x0).toBeLessThan(12);
    expect(c.x1).toBeGreaterThan(88);
    // A mão chega pelo canto inferior direito e avança até o centro do botão.
    const temMao = formas.some((f) => {
      const cf = caixa([f]);
      return cf.x1 > 80 && cf.y0 < 25;
    });
    expect(temMao).toBe(true);
    const temDedoNoCentro = formas.some((f) => {
      const cf = caixa([f]);
      return cf.x0 < 55 && cf.x1 > 45 && cf.y0 < 60 && cf.y1 > 45;
    });
    expect(temDedoNoCentro).toBe(true);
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

  it('abrigo de hidrante: carretel de mangueira separado do registro', () => {
    const formas = figuraDoConteudo('abrigo_hidrante', tinta);
    const semMoldura = formas.filter((f) => {
      const cf = caixa([f]);
      return cf.x1 - cf.x0 < 70 || cf.y1 - cf.y0 < 70;
    });
    const esquerdas = semMoldura.filter((f) => caixa([f]).x1 < 55);
    const direitas = semMoldura.filter((f) => caixa([f]).x0 > 55);
    expect(esquerdas.length).toBeGreaterThanOrEqual(3);
    expect(direitas.length).toBeGreaterThanOrEqual(3);
    const fimCarretel = Math.max(...esquerdas.map((f) => caixa([f]).x1));
    const inicioRegistro = Math.min(...direitas.map((f) => caixa([f]).x0));
    expect(inicioRegistro - fimCarretel).toBeGreaterThan(10);
  });

  it('mangotinho: carretel de frente (aros com furo, raios e cubo) sobre apoio baixo, com a mangueira saindo pelo lado', () => {
    const formas = figuraDoConteudo('mangotinho', tinta);
    const aros = formas.filter((f) => (f.furos?.length ?? 0) > 0);
    expect(aros.length).toBeGreaterThanOrEqual(2);
    const maior = aros.map((f) => caixa([f])).sort((x, y) => (y.x1 - y.x0) - (x.x1 - x.x0))[0]!;
    expect(maior.x1 - maior.x0).toBeGreaterThan(55);
    // Raios do carretel: faixas longas e finas cruzando o centro.
    expect(formas.filter((f) => f.pontos.length === 4 && Math.max(caixa([f]).x1 - caixa([f]).x0, caixa([f]).y1 - caixa([f]).y0) > 40).length).toBeGreaterThanOrEqual(2);
    // Apoio baixo sob o carretel e mangueira à direita dele.
    expect(formas.some((f) => caixa([f]).y1 < 28 && caixa([f]).x1 - caixa([f]).x0 > 30)).toBe(true);
    expect(Math.max(...formas.map((f) => caixa([f]).x1))).toBeGreaterThan(maior.x1 + 4);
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
