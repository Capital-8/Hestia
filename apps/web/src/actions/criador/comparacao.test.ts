import { describe, expect, it } from 'vitest';
import { bancada } from './apoioTeste.ts';
import { analisarFundoEContorno, compararContornos, rasterizarContornoPoligono } from './contorno.ts';
import { codificarPngNode } from './comparacaoImagem.ts';
import { chaveVistaMovel } from './foto.ts';

function rgbaComRetangulo(w: number, h: number, bg: [number, number, number], fg: [number, number, number]): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dentro = x >= Math.floor(w * 0.2) && x <= Math.floor(w * 0.8) && y >= Math.floor(h * 0.25) && y <= Math.floor(h * 0.75);
      const i = (y * w + x) * 4;
      const c = dentro ? fg : bg;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  return data;
}

describe('criador.comparar e contorno', () => {
  it('mede contorno quando o fundo e separavel e declara nao medido quando o fundo e complexo', () => {
    const limpa = rgbaComRetangulo(64, 48, [255, 255, 255], [40, 40, 60]);
    const fundoLimpo = analisarFundoEContorno(limpa, 64, 48);
    expect(fundoLimpo.fundoSeparavel).toBe(true);
    const cmp = compararContornos(fundoLimpo, fundoLimpo, 64, 48);
    expect(cmp.medido).toBe(true);
    expect(cmp.iouPct).toBe(100);

    const ruido = new Uint8Array(64 * 48 * 4);
    for (let i = 0; i < ruido.length; i += 4) {
      ruido[i] = (i * 37) & 255;
      ruido[i + 1] = (i * 91) & 255;
      ruido[i + 2] = (i * 151) & 255;
      ruido[i + 3] = 255;
    }
    const fundoRuido = analisarFundoEContorno(ruido, 64, 48);
    expect(fundoRuido.fundoSeparavel).toBe(false);
    const cmpNao = compararContornos(fundoRuido, fundoLimpo, 64, 48);
    expect(cmpNao.medido).toBe(false);
    expect(cmpNao.motivo).toContain('não foi medido');
  });

  it('rasteriza poligono de contorno informado sem extrair automaticamente da foto', () => {
    const pol = rasterizarContornoPoligono([[10, 10], [50, 10], [50, 40], [10, 40]], 64, 48);
    expect(pol).not.toBeNull();
    expect(pol!.fundoSeparavel).toBe(true);
    expect(pol!.caixa).toEqual({ minX: 10, minY: 10, maxX: 50, maxY: 39 });
    expect(rasterizarContornoPoligono([[10, 10], [20, 20]], 64, 48)).toBeNull();
  });

  it('sem camera informa posicao aproximada e sem contorno nao mede contorno', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Alfa', largura: 800, altura: 900, profundidade: 750 });
    await b.chamar('criador.corpo', { id: 'base', forma: { tipo: 'caixa', tamanho: [800, 750, 420] }, material: 'comp_carvalho', posicao: [0, 0, 0] });
    await b.chamar('criador.corpo', { id: 'encosto', forma: { tipo: 'caixa', tamanho: [800, 120, 480] }, material: 'comp_carvalho', posicao: [0, 630, 420] });

    const refPngB64 = await codificarPngNode({ width: 120, height: 90, data: rgbaComRetangulo(120, 90, [255, 255, 255], [70, 70, 80]) });
    const res = await b.chamar<{
      width: number;
      posicaoAproximada: boolean;
      avisoCamera?: string;
      medidas: { nome: string; diferencaMm: number }[];
      posicoesChave: { nome: string; modeloMm: number }[];
      contorno: { medido: boolean; motivo?: string };
      imagemBase64: string;
    }>('criador.comparar', {
      vista: 'lado',
      largura: 160,
      altura: 120,
      referenciaBase64: refPngB64,
      fichaMm: { largura: 800, profundidade: 750, altura: 900 },
      posicoesChave: [{ nome: 'altura_assento', parteId: 'base', eixo: 'z', referencia: 'max', fichaMm: 420 }],
    });

    expect(res.width).toBe(320); // 2 paineis lado a lado quando não há contorno informado
    expect(res.posicaoAproximada).toBe(true);
    expect(res.avisoCamera).toContain('aproximada');
    expect(res.medidas.every((m) => m.diferencaMm === 0)).toBe(true);
    expect(res.posicoesChave[0]?.modeloMm).toBe(420);
    expect(res.contorno.medido).toBe(false);
    expect(res.contorno.motivo).toContain('não informado');
    expect(res.imagemBase64.startsWith('iVBOR')).toBe(true);
  });

  it('com camera explicita (olho/alvo/fov) e contornoReferencia gera 3 paineis e mede contorno', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Beta', largura: 800, altura: 900, profundidade: 750 });
    await b.chamar('criador.corpo', { id: 'base', forma: { tipo: 'caixa', tamanho: [800, 750, 420] }, material: 'comp_carvalho', posicao: [0, 0, 0] });
    await b.chamar('criador.corpo', { id: 'encosto', forma: { tipo: 'caixa', tamanho: [800, 120, 480] }, material: 'comp_carvalho', posicao: [0, 630, 420] });

    const refPngB64 = await codificarPngNode({ width: 120, height: 90, data: rgbaComRetangulo(120, 90, [255, 255, 255], [70, 70, 80]) });
    const res = await b.chamar<{
      width: number;
      posicaoAproximada: boolean;
      camera: { olho?: number[]; alvo?: number[]; fov: number };
      contorno: { medido: boolean; iouPct?: number; erroMedioPct?: number };
      imagemBase64: string;
    }>('criador.comparar', {
      vista: 'lado',
      camera: { olho: [4.2, 0.375, 0.45], alvo: [0.4, 0.375, 0.45], fov: 18 },
      largura: 160,
      altura: 120,
      referenciaBase64: refPngB64,
      contornoReferencia: [[24, 22], [96, 22], [96, 68], [24, 68]],
    });

    expect(res.width).toBe(480); // 3 paineis com contorno sobreposto
    expect(res.posicaoAproximada).toBe(false);
    expect(res.camera.olho).toEqual([4.2, 0.375, 0.45]);
    expect(res.camera.fov).toBe(18);
    expect(res.contorno.medido).toBe(true);
    expect(typeof res.contorno.iouPct).toBe('number');
    expect(res.imagemBase64.startsWith('iVBOR')).toBe(true);
  });

  it('chaveVistaMovel permanece estavel para a mesma vista e invalida quando um corpo muda', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Mesa Cache', largura: 1200, altura: 750, profundidade: 700 });
    await b.chamar('criador.corpo', { id: 'tampo', forma: { tipo: 'caixa', tamanho: [1200, 700, 40] }, material: 'comp_carvalho', posicao: [0, 0, 710] });
    const f1 = Object.values(b.projeto.componentFamilies ?? {})[0]!;
    const k1a = chaveVistaMovel(f1, { azimute: 90, elevacao: 0, fov: 12 }, 400, 300);
    const k1b = chaveVistaMovel(f1, { azimute: 90, elevacao: 0, fov: 12 }, 400, 300);
    const kOutravista = chaveVistaMovel(f1, { azimute: 0, elevacao: 0, fov: 12 }, 400, 300);
    expect(k1a).toBe(k1b);
    expect(k1a).not.toBe(kOutravista);

    await b.chamar('criador.corpo', { id: 'pe', forma: { tipo: 'caixa', tamanho: [60, 60, 710] }, material: 'comp_carvalho', posicao: [20, 20, 0] });
    const f2 = Object.values(b.projeto.componentFamilies ?? {})[0]!;
    expect(chaveVistaMovel(f2, { azimute: 90, elevacao: 0, fov: 12 }, 400, 300)).not.toBe(k1a);
  });
});
