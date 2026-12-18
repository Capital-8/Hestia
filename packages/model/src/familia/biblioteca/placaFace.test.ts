import { describe, expect, it } from 'vitest';
import { LANGS, type Lang } from '../../i18n.ts';
import {
  CONTEUDOS_PLACA,
  CORES_PLACA,
  TEXTOS_PADRAO_PLACA,
  faceParaSvg,
  facePlaca,
  facePlacaPartes,
  temGlifoPlaca,
  textoPadraoPlaca,
  type ConteudoPlaca,
  type ModoFace,
} from './placaFace.ts';
import { caixaDasFormas } from './placaFaceGeom.ts';
import type { FacePlaca, FormaFace } from './placaFaceTipos.ts';

const MODOS: readonly ModoFace[] = ['figura', 'texto', 'figura_texto'];

const alturaDasFormas = (formas: FormaFace[]): number => {
  const caixa = caixaDasFormas(formas);
  if (!caixa) return 0;
  return caixa.y1 - caixa.y0;
};

const violacoesDentroDaPlaca = (face: FacePlaca): string[] => {
  const erros: string[] = [];
  for (const forma of face.formas) {
    if (forma.pontos.length < 3) erros.push('polígono com menos de 3 pontos');
    for (const ponto of forma.pontos) {
      if (ponto[0] < -1e-6 || ponto[0] > face.largura + 1e-6 || ponto[1] < -1e-6 || ponto[1] > face.altura + 1e-6) {
        erros.push(`ponto fora: ${ponto[0]},${ponto[1]}`);
      }
    }
    for (const furo of forma.furos ?? []) {
      if (furo.length < 3) erros.push('furo com menos de 3 pontos');
      for (const ponto of furo) {
        if (ponto[0] < -1e-6 || ponto[0] > face.largura + 1e-6 || ponto[1] < -1e-6 || ponto[1] > face.altura + 1e-6) {
          erros.push(`furo fora: ${ponto[0]},${ponto[1]}`);
        }
      }
    }
  }
  return erros;
};

describe('face das placas de sinalização de emergência', () => {
  it('lista os 23 conteúdos, com a saída sem seta, as 8 direções, as 4 escadas e os demais', () => {
    expect(CONTEUDOS_PLACA.length).toBe(23);
    expect(CONTEUDOS_PLACA).toContain('saida_sem_seta');
    expect(CONTEUDOS_PLACA).toContain('saida_escada_subindo_esq');
    expect(CONTEUDOS_PLACA).toContain('saida_escada_descendo_esq');
    expect(CONTEUDOS_PLACA).toContain('hidrante');
    expect(CONTEUDOS_PLACA).toContain('saida_direita');
    expect(CONTEUDOS_PLACA).toContain('saida_diag_sup_dir');
    expect(CONTEUDOS_PLACA).toContain('saida_cima');
    expect(CONTEUDOS_PLACA).toContain('saida_diag_sup_esq');
    expect(CONTEUDOS_PLACA).toContain('saida_esquerda');
    expect(CONTEUDOS_PLACA).toContain('saida_diag_inf_esq');
    expect(CONTEUDOS_PLACA).toContain('saida_baixo');
    expect(CONTEUDOS_PLACA).toContain('saida_diag_inf_dir');
    expect(CONTEUDOS_PLACA).toContain('saida_escada_subindo');
    expect(CONTEUDOS_PLACA).toContain('saida_escada_descendo');
    expect(CONTEUDOS_PLACA).toContain('extintor');
    expect(CONTEUDOS_PLACA).toContain('mangotinho');
    expect(CONTEUDOS_PLACA).toContain('abrigo_hidrante');
    expect(CONTEUDOS_PLACA).toContain('alarme_sonoro');
    expect(CONTEUDOS_PLACA).toContain('acionador_alarme');
    expect(CONTEUDOS_PLACA).toContain('telefone_emergencia');
    expect(CONTEUDOS_PLACA).toContain('proibido_fumar');
    expect(CONTEUDOS_PLACA).toContain('proibido_elevador_incendio');
    expect(CONTEUDOS_PLACA).toContain('risco_choque_eletrico');
  });

  it('usa as cores literais em constantes únicas e o fundo de cada família de sinal', () => {
    expect(CORES_PLACA.verde).toBe('#0b6b3c');
    expect(CORES_PLACA.vermelho).toBe('#c62a24');
    expect(CORES_PLACA.branco).toBe('#f7f4ea');
    expect(CORES_PLACA.amarelo).toBe('#f2c200');
    expect(CORES_PLACA.preto).toBe('#171717');
    expect(CORES_PLACA.claroFotoluminescente).toBe('#ebe6b4');
    expect(CORES_PLACA.claroIluminada).toBe('#ffffff');

    const opcoesBase = { modo: 'figura' as const, lang: 'pt' as const, largura: 200, altura: 200, tecnologia: 'fotoluminescente' as const };
    expect(facePlaca({ ...opcoesBase, conteudo: 'saida_direita' }).corFundo).toBe('#0b6b3c');
    expect(facePlaca({ ...opcoesBase, conteudo: 'extintor' }).corFundo).toBe('#c62a24');
    expect(facePlaca({ ...opcoesBase, conteudo: 'proibido_fumar' }).corFundo).toBe('#f7f4ea');
    expect(facePlaca({ ...opcoesBase, conteudo: 'risco_choque_eletrico' }).corFundo).toBe('#f2c200');
  });

  it('todo conteúdo nos 7 idiomas e nos 3 modos gera formas dentro da placa, só com cores da paleta', () => {
    const paleta = new Set<string>(Object.values(CORES_PLACA));
    const erros: string[] = [];
    for (const conteudo of CONTEUDOS_PLACA) {
      for (const lang of LANGS as readonly Lang[]) {
        for (const modo of MODOS) {
          const face = facePlaca({ conteudo, modo, lang, largura: 300, altura: 180, tecnologia: 'fotoluminescente' });
          if (face.largura !== 300 || face.altura !== 180) erros.push(`${conteudo}/${lang}/${modo}: dimensões`);
          if (face.formas.length === 0) erros.push(`${conteudo}/${lang}/${modo}: sem formas`);
          for (const forma of face.formas) {
            if (!paleta.has(forma.cor)) erros.push(`${conteudo}/${lang}/${modo}: cor fora da paleta ${forma.cor}`);
          }
          for (const v of violacoesDentroDaPlaca(face)) erros.push(`${conteudo}/${lang}/${modo}: ${v}`);
        }
      }
    }
    expect(erros).toEqual([]);
  });

  it('texto longo encolhe para caber sem sair da placa', () => {
    const base = {
      conteudo: 'saida_direita' as const,
      modo: 'texto' as const,
      lang: 'pt' as const,
      largura: 400,
      altura: 120,
      tecnologia: 'iluminada' as const,
    };
    // O modo texto de saída agora leva a seta abaixo do texto; a altura que encolhe é a do texto principal.
    const curto = facePlacaPartes({ ...base, texto: 'SAIDA' });
    const longo = facePlacaPartes({ ...base, texto: 'SAIDA'.repeat(15) });
    const hCurto = alturaDasFormas(curto.texto);
    const hLongo = alturaDasFormas(longo.texto);
    expect(hCurto).toBeGreaterThan(0);
    expect(hLongo).toBeGreaterThan(0);
    expect(hLongo).toBeLessThan(hCurto * 0.6);
    expect(violacoesDentroDaPlaca(longo.face)).toEqual([]);
  });

  it('texto informado pelo usuário substitui o padrão', () => {
    const base = {
      conteudo: 'extintor' as const,
      modo: 'texto' as const,
      lang: 'pt' as const,
      largura: 300,
      altura: 150,
      tecnologia: 'fotoluminescente' as const,
    };
    const padrao = facePlaca(base);
    const custom = facePlaca({ ...base, texto: 'ABC' });
    expect(custom.formas.length).toBeGreaterThan(0);
    expect(custom.formas.length).not.toBe(padrao.formas.length);
  });

  it('nenhum caractere dos textos padrão fica sem desenho, inclusive os acentos dos 7 idiomas', () => {
    const erros: string[] = [];
    for (const lang of LANGS) {
      for (const conteudo of CONTEUDOS_PLACA) {
        const texto = textoPadraoPlaca(conteudo, lang);
        expect(texto).toBe(TEXTOS_PADRAO_PLACA[lang][conteudo]);
        if (texto.length === 0) erros.push(`${conteudo}/${lang}: texto vazio`);
        for (const caractere of texto) {
          if (caractere === ' ') continue;
          if (!temGlifoPlaca(caractere)) erros.push(`${conteudo}/${lang}: sem glifo para ${caractere}`);
        }
      }
    }
    for (const caractere of 'ŚŻŁĘÜÑÉÇÃÍ') {
      if (!temGlifoPlaca(caractere)) erros.push(`acento sem glifo: ${caractere}`);
    }
    expect(erros).toEqual([]);
    expect(textoPadraoPlaca('saida_direita', 'pt')).toBe('SAÍDA');
    expect(textoPadraoPlaca('saida_direita', 'en')).toBe('EXIT');
    expect(textoPadraoPlaca('saida_direita', 'es')).toBe('SALIDA');
    expect(textoPadraoPlaca('saida_direita', 'de')).toBe('AUSGANG');
    expect(textoPadraoPlaca('saida_direita', 'fr')).toBe('SORTIE');
    expect(textoPadraoPlaca('saida_direita', 'it')).toBe('USCITA');
    expect(textoPadraoPlaca('saida_direita', 'pl')).toBe('WYJŚCIE');
  });

  it('texto e figura não se sobrepõem em nenhum conteúdo, idioma ou proporção', () => {
    const erros: string[] = [];
    const tamanhos: readonly [number, number][] = [
      [320, 180],
      [180, 220],
    ];
    for (const conteudo of CONTEUDOS_PLACA) {
      for (const lang of LANGS as readonly Lang[]) {
        for (const [largura, altura] of tamanhos) {
          const partes = facePlacaPartes({
            conteudo: conteudo as ConteudoPlaca,
            modo: 'figura_texto',
            lang,
            largura,
            altura,
            tecnologia: 'fotoluminescente',
          });
          if (partes.figura.length === 0) erros.push(`${conteudo}/${lang}/${largura}x${altura}: sem figura`);
          if (partes.texto.length === 0) erros.push(`${conteudo}/${lang}/${largura}x${altura}: sem texto`);
          const cf = caixaDasFormas(partes.figura);
          const ct = caixaDasFormas(partes.texto);
          if (!cf || !ct) {
            erros.push(`${conteudo}/${lang}/${largura}x${altura}: caixa vazia`);
            continue;
          }
          const separadas =
            cf.x1 <= ct.x0 + 1e-6 || ct.x1 <= cf.x0 + 1e-6 || cf.y1 <= ct.y0 + 1e-6 || ct.y1 <= cf.y0 + 1e-6;
          if (!separadas) erros.push(`${conteudo}/${lang}/${largura}x${altura}: figura e texto se sobrepõem`);
          if (partes.face.formas.length !== partes.moldura.length + partes.figura.length + partes.texto.length) {
            erros.push(`${conteudo}/${lang}/${largura}x${altura}: contagem de formas`);
          }
        }
      }
    }
    expect(erros).toEqual([]);
  });

  it('faceParaSvg desenha fundo e um caminho por forma, com furos em par-ímpar', () => {
    const face = facePlaca({
      conteudo: 'abrigo_hidrante',
      modo: 'figura_texto',
      lang: 'pt',
      largura: 300,
      altura: 160,
      tecnologia: 'fotoluminescente',
    });
    const svg = faceParaSvg(face);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('viewBox="0 0 300 160"');
    expect(svg).toContain('<rect x="0" y="0" width="300" height="160" fill="#c62a24"/>');
    expect(svg.split('<path ').length - 1).toBe(face.formas.length);
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg.endsWith('</svg>')).toBe(true);
  });
});
