import { describe, expect, it } from 'vitest';
import { LANGS, type Lang } from '../../i18n.ts';
import {
  RAIO_CHAMADA_PLACA_MM,
  ambientePlaca,
  dadosPlacaDesenho,
  desenharPlacaPlanta,
  type Component,
  type DadosPlacaDesenho,
} from '../../index.ts';
import { familiaDaBiblioteca } from './index.ts';
import { CONTEUDOS_PLACA, corFundoPlaca, facePlaca, facePlacaCacheStats, facePlacaPartes, limparCacheFacePlaca, textoPadraoPlaca, type ConteudoPlaca, type ModoFace } from './placaFace.ts';
import { caixaDasFormas } from './placaFaceGeom.ts';
import type { FormaFace } from './placaFaceTipos.ts';

/*
 * Texto da placa na planta (papel de ~7,5 mm): as LETRAS aparecem como polígonos legíveis (maiúsculas, sem espelhar, na altura que cabe),
 * giradas com a placa para leitura; só a versão afastada (`simplificada`) vira o retângulo na cor da placa.
 */

const familia = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
const dados = (values: Record<string, never | string | number> = {}): DadosPlacaDesenho =>
  dadosPlacaDesenho(familia, ambientePlaca(familia, 'p300', values as Record<string, never>), 'pt')!;

function placa(rot: number, extra: Partial<Component> = {}): Component {
  return { id: 'p', kind: 'component', familyId: familia.id, typeId: 'p300', levelId: 'lv_0', order: 0, x: 5, y: 5, z: 0, rotation: rot, mirrored: false, mark: '', ...extra };
}

type P = [number, number];
const areaComSinal = (a: P[]): number => a.reduce((s, p, i) => { const q = a[(i + 1) % a.length]!; return s + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
const ROTACOES = [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -Math.PI / 6, 2.4];

/** Componentes conexos das projeções dos polígonos no eixo de leitura (cada letra é um intervalo). */
function letrasNoEixo(formas: FormaFace[], tol = 1e-6): number {
  const intervalos = formas.map((f) => { const xs = f.pontos.map((p) => p[0]); return [Math.min(...xs), Math.max(...xs)] as const; }).sort((a, b) => a[0] - b[0]);
  let n = 0;
  let fim = -Infinity;
  for (const [a, b] of intervalos) { if (a > fim + tol) n++; fim = Math.max(fim, b); }
  return n;
}

describe('texto da placa na planta: letras legíveis', () => {
  it('a face rebatida não sai espelhada em nenhuma rotação (nem na placa espelhada nem na bandeira)', () => {
    for (const montagem of ['parede', 'bandeira']) {
      for (const mirrored of [false, true]) {
        for (const rot of ROTACOES) {
          const d = desenharPlacaPlanta(placa(rot, { mirrored }), dados({ montagem } as never), { escala: 100, numero: 1 });
          // fundo = (0,0), (L,0), (L,A), (0,A) da face: sentido anti-horário no mundo (y para cima) = leitura sem espelhar.
          expect(areaComSinal(d.fills[0]!.anel), `${montagem} espelhada=${mirrored} rot=${rot}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('em papel de 7,5 mm o texto sai como polígonos de letras (contorno por letra), não como uma barra', () => {
    const d = desenharPlacaPlanta(placa(0), dados({ modo: 'texto', conteudo: 'saida_cima' } as never), { escala: 100, numero: 1 });
    const face = facePlacaPartes({ conteudo: 'saida_cima', modo: 'texto', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente', prioridadeTexto: true });
    // S, A, I, acento, D, A: um contorno por letra, com os miolos das letras A, D e A vazados
    expect(face.texto.length).toBeGreaterThanOrEqual(6);
    expect(face.texto.filter((f) => (f.furos?.length ?? 0) > 0).length).toBeGreaterThanOrEqual(3);
    // a planta leva fundo + todas as formas da face + fixações + chamada; as letras estão entre elas
    expect(d.fills.length).toBeGreaterThanOrEqual(1 + face.face.formas.length);
    const letras = letrasNoEixo(face.texto);
    expect(letras).toBe(5);
    // a maiúscula tem pelo menos 1 mm de papel de altura (3,75 mm de placa, 40 % da altura da face é bem mais que isso)
    const altura = alturaMm(face.texto);
    expect((altura / 300) * 7.5).toBeGreaterThanOrEqual(1);
    // e não ocupa a placa inteira (não é uma barra): sobra fundo da cor da placa acima e abaixo das letras
    expect(altura).toBeLessThan(150 * 0.7);
  });

  it('as letras são de largura própria (não viram um retângulo só): cada letra ocupa menos de 40 % da linha', () => {
    const p = facePlacaPartes({ conteudo: 'saida_cima', modo: 'texto', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente', prioridadeTexto: true });
    const c = caixaDasFormas(p.texto)!;
    const larguraLinha = c.x1 - c.x0;
    for (const forma of p.texto) {
      const xs = forma.pontos.map((q) => q[0]);
      expect((Math.max(...xs) - Math.min(...xs)) / larguraLinha).toBeLessThan(0.4);
    }
  });

  it('o texto gira com a placa: a linha de letras acompanha a direção de leitura em qualquer rotação e nunca de cabeça para baixo', () => {
    for (const rot of ROTACOES) {
      const d = desenharPlacaPlanta(placa(rot), dados({ modo: 'texto', conteudo: 'saida_cima' } as never), { escala: 100, numero: 1 });
      const fundo = d.fills[0]!.anel;
      const ux = fundo[1]![0] - fundo[0]![0];
      const uy = fundo[1]![1] - fundo[0]![1];
      expect(ux > 1e-9 || (Math.abs(ux) <= 1e-9 && uy > 0), `rot ${rot}`).toBe(true);
    }
  });

  it('com prioridade ao texto a maiúscula nunca fica menor que no layout de placa real, em todos os conteúdos, idiomas e modos', () => {
    const erros: string[] = [];
    for (const conteudo of CONTEUDOS_PLACA as readonly ConteudoPlaca[]) {
      for (const lang of LANGS as readonly Lang[]) {
        for (const modo of ['texto', 'figura_texto'] as readonly ModoFace[]) {
          for (const [largura, altura] of [[300, 150], [250, 160], [180, 220]] as const) {
            const base = { conteudo, modo, lang, largura, altura, tecnologia: 'fotoluminescente' as const };
            const real = facePlacaPartes(base);
            const plan = facePlacaPartes({ ...base, prioridadeTexto: true });
            // A placa real às vezes parte uma palavra única longa em duas linhas para atingir o mínimo; na planta a palavra fica inteira.
            const partiuPalavra = !textoPadraoPlaca(conteudo, lang).includes(' ') && (real.linhasTexto?.length ?? 0) > 1;
            if (!partiuPalavra && (plan.escalaTexto ?? 0) < (real.escalaTexto ?? 0) * 0.999) erros.push(`${conteudo}/${lang}/${modo}/${largura}x${altura}: ${plan.escalaTexto} < ${real.escalaTexto}`);
            if (plan.texto.length === 0) erros.push(`${conteudo}/${lang}/${modo}: sem texto`);
          }
        }
      }
    }
    expect(erros).toEqual([]);
  });

  it('texto longo: quebra nas palavras (nunca no meio da palavra) e cresce em relação a uma linha só', () => {
    const base = { conteudo: 'abrigo_hidrante' as const, modo: 'figura_texto' as const, lang: 'pt' as const, largura: 300, altura: 150, tecnologia: 'fotoluminescente' as const };
    const real = facePlacaPartes(base);
    const plan = facePlacaPartes({ ...base, prioridadeTexto: true });
    expect(plan.escalaTexto!).toBeGreaterThan(real.escalaTexto! * 1.2);
    for (const linha of plan.linhasTexto!) expect(['ABRIGO DE HIDRANTE', 'ABRIGO DE', 'HIDRANTE', 'ABRIGO', 'DE HIDRANTE', 'DE', ]).toContain(linha);
    // palavra única nunca é partida
    const saida = facePlacaPartes({ ...base, conteudo: 'saida_direita', prioridadeTexto: true });
    expect(saida.linhasTexto).toEqual(['SAÍDA']);
  });

  it('figura_texto com prioridade ao texto: a figura encolhe antes do texto e as duas partes não se sobrepõem', () => {
    const erros: string[] = [];
    for (const conteudo of CONTEUDOS_PLACA as readonly ConteudoPlaca[]) {
      for (const lang of LANGS as readonly Lang[]) {
        for (const [largura, altura] of [[320, 180], [180, 220], [300, 150]] as const) {
          const p = facePlacaPartes({ conteudo, modo: 'figura_texto', lang, largura, altura, tecnologia: 'fotoluminescente', prioridadeTexto: true });
          const cf = caixaDasFormas(p.figura);
          const ct = caixaDasFormas(p.texto);
          if (!cf || !ct) { erros.push(`${conteudo}/${lang}: caixa vazia`); continue; }
          const separadas = cf.x1 <= ct.x0 + 1e-6 || ct.x1 <= cf.x0 + 1e-6 || cf.y1 <= ct.y0 + 1e-6 || ct.y1 <= cf.y0 + 1e-6;
          if (!separadas) erros.push(`${conteudo}/${lang}/${largura}x${altura}: se sobrepõem`);
          for (const f of p.face.formas) for (const q of f.pontos) if (q[0] < -1e-6 || q[0] > largura + 1e-6 || q[1] < -1e-6 || q[1] > altura + 1e-6) erros.push(`${conteudo}/${lang}: fora da placa`);
        }
      }
    }
    expect(erros).toEqual([]);
  });

  it('a segunda linha também fica legível: presente na planta e não menor que no layout de placa real', () => {
    const base = { conteudo: 'saida_direita' as const, modo: 'figura_texto' as const, lang: 'pt' as const, texto2: 'EXIT', largura: 300, altura: 150, tecnologia: 'fotoluminescente' as const };
    const p = facePlacaPartes({ ...base, prioridadeTexto: true });
    expect(p.texto2.length).toBeGreaterThan(0);
    const h2 = alturaMm(p.texto2);
    const real = facePlacaPartes(base);
    expect(h2).toBeGreaterThan(alturaMm(real.texto2) * 0.999);
  });

  it('as fixações ficam na margem, fora do texto', () => {
    const d = desenharPlacaPlanta(placa(0), dados({ modo: 'texto', texto: 'ABRIGO DE HIDRANTE', conteudo: 'abrigo_hidrante' } as never), { escala: 100, numero: 1 });
    expect(d.fixacoes).toHaveLength(2);
    const fundo = d.fills[0]!.anel;
    const xs = fundo.map((q) => q[0]);
    for (const [fx] of d.fixacoes) expect(fx).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-9);
  });
});

describe('texto da placa na planta: versão simplificada só afastada', () => {
  it('simplificada = só o retângulo na cor da placa (sem letras, sem barra no meio); completa mantém todas as letras', () => {
    const c = placa(0);
    const dd = dados({ modo: 'texto', conteudo: 'saida_cima' } as never);
    const completa = desenharPlacaPlanta(c, dd, { escala: 100, numero: 1 });
    const longe = desenharPlacaPlanta(c, dd, { escala: 100, numero: 1, simplificada: true });
    expect(longe.fills).toHaveLength(1);
    expect(longe.fills[0]!.cor).toBe(corFundoPlaca('saida_cima', 'fotoluminescente', 'texto'));
    expect(longe.fills[0]!.anel).toEqual(longe.caixa);
    expect(longe.texts).toHaveLength(0);
    // fundo + os contornos das cinco letras e do acento (mais moldura e seta)
    expect(completa.fills.length).toBeGreaterThanOrEqual(1 + 6);
    expect(RAIO_CHAMADA_PLACA_MM).toBeGreaterThan(0);
  });

  it('o desenho da planta fica em cache: a mesma placa/opções devolve o mesmo objeto e não recalcula a face', () => {
    limparCacheFacePlaca();
    const c = placa(0.3);
    const dd = dados({ modo: 'figura_texto', texto2: 'EXIT' } as never);
    const a = desenharPlacaPlanta(c, dd, { escala: 100, numero: 1 });
    const calculos = facePlacaCacheStats().calculos;
    expect(calculos).toBe(1);
    expect(desenharPlacaPlanta(c, dd, { escala: 100, numero: 1 })).toBe(a);
    // outra instância com os mesmos parâmetros (outro lugar/giro) reaproveita a face
    desenharPlacaPlanta(placa(1.1, { id: 'q', x: 9 }), dd, { escala: 100, numero: 2 });
    expect(facePlacaCacheStats().calculos).toBe(calculos);
    // a face de placa real (3D/corte) é outra entrada de cache, calculada uma vez
    facePlaca({ conteudo: 'saida_direita', modo: 'figura_texto', texto2: 'EXIT', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    facePlaca({ conteudo: 'saida_direita', modo: 'figura_texto', texto2: 'EXIT', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    expect(facePlacaCacheStats().calculos).toBe(calculos + 1);
  });
});

function alturaMm(formas: FormaFace[]): number {
  const c = caixaDasFormas(formas);
  return c ? c.y1 - c.y0 : 0;
}
