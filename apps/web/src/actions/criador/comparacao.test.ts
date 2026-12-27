import { describe, expect, it } from 'vitest';
import { bancada } from './apoioTeste.ts';
import { analisarFundoEContorno, compararMascarasPixel, rasterizarContornoPoligono } from './contorno.ts';
import { bytesParaBase64, codificarPngNode, decodificarPngNode } from './comparacaoImagem.ts';
import { chaveVistaMovel } from './foto.ts';

function rgbaComCirculo(w: number, h: number): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.floor(Math.min(w, h) * 0.3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dentro = Math.hypot(x - cx, y - cy) <= r;
      const i = (y * w + x) * 4;
      data[i] = dentro ? 40 : 255;
      data[i + 1] = dentro ? 60 : 255;
      data[i + 2] = dentro ? 90 : 255;
      data[i + 3] = 255;
    }
  }
  return data;
}

function medirCaixaEscura(data: Uint8Array, w: number, h: number, maxW: number): { dx: number; dy: number } {
  let minX = maxW; let maxX = -1; let minY = h; let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < maxW; x++) {
      const i = (y * w + x) * 4;
      if (data[i]! < 150) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  return { dx: maxX - minX, dy: maxY - minY };
}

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
    const cmp = compararMascarasPixel(fundoLimpo.mascara!, fundoLimpo.mascara!);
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
    expect(fundoRuido.motivo).toContain('não separável');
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

  it('aceita foto real de 5 MB (JPEG) sem RangeError e preserva circulo em retrato e paisagem', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Proporcao', largura: 800, altura: 900, profundidade: 750 });
    await b.chamar('criador.corpo', { id: 'assento', forma: { tipo: 'caixa', tamanho: [800, 750, 420] }, material: 'comp_carvalho', posicao: [0, 0, 0] });

    // Foto de 5 MB com cabeçalho JPEG válido (zero RangeError em conversão de blocos).
    const grande = new Uint8Array(5 * 1024 * 1024);
    grande[0] = 0xff; grande[1] = 0xd8; grande[2] = 0xff; grande[3] = 0xe0;
    const grandeB64 = bytesParaBase64(grande);
    const resGrande = await b.chamar<{ imagemBase64: string; contorno: { medido: boolean } }>('criador.comparar', {
      vista: 'lado', largura: 160, altura: 120, referenciaBase64: grandeB64,
    });
    expect(resGrande.imagemBase64.startsWith('iVBOR')).toBe(true);
    expect(resGrande.contorno.medido).toBe(false);

    // Círculo em retrato (120x240) e paisagem (240x120) continua círculo após encaixe no painel 160x120.
    for (const [rw, rh] of [[120, 240], [240, 120]] as const) {
      const refB64 = await codificarPngNode({ width: rw, height: rh, data: rgbaComCirculo(rw, rh) });
      const res = await b.chamar<{ width: number; height: number; imagemBase64: string }>('criador.comparar', {
        vista: 'lado', largura: 160, altura: 120, referenciaBase64: refB64,
      });
      const out = await decodificarPngNode(new Uint8Array(Buffer.from(res.imagemBase64, 'base64')));
      expect(out).not.toBeNull();
      const caixa = medirCaixaEscura(out!.data, out!.width, out!.height, 160);
      expect(Math.abs(caixa.dx - caixa.dy)).toBeLessThanOrEqual(2);
    }
  });

  it('quando nao consegue alinhar contorno (modelo vazio), omite contorno e nao devolve porcentagem', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Vazio', largura: 800, altura: 900, profundidade: 750 });
    const refB64 = await codificarPngNode({ width: 120, height: 90, data: rgbaComCirculo(120, 90) });
    const res = await b.chamar<{ width: number; contorno: { medido: boolean; iouPct?: number; motivo?: string } }>('criador.comparar', {
      vista: 'lado', largura: 160, altura: 120, referenciaBase64: refB64,
      contornoReferencia: [[20, 20], [100, 20], [100, 70], [20, 70]],
    });
    expect(res.width).toBe(320); // 2 painéis (não desenhou contorno)
    expect(res.contorno.medido).toBe(false);
    expect(res.contorno.iouPct).toBeUndefined();
    expect(res.contorno.motivo).toContain('alinhar');
  });

  it('foto de movel em retrato mantem o movel inteiro (com pes) sem corte e alinha contorno', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Retrato', largura: 820, altura: 780, profundidade: 760 });
    await b.chamar('criador.corpo', { id: 'assento', forma: { tipo: 'caixa', tamanho: [780, 720, 180] }, material: 'comp_sage', posicao: [20, 20, 260] });
    await b.chamar('criador.corpo', { id: 'encosto', forma: { tipo: 'caixa', tamanho: [780, 140, 340] }, material: 'comp_sage', posicao: [20, 600, 440] });
    for (const [i, x, y] of [[1, 60, 60], [2, 720, 60], [3, 60, 660], [4, 720, 660]] as const) {
      await b.chamar('criador.corpo', { id: `pe_${i}`, forma: { tipo: 'cilindro', diametro: 42, altura: 265 }, material: 'comp_carvalho', posicao: [x, y, 0] });
    }
    // Foto sintética em retrato (160x280) de uma poltrona lateral (encosto, assento e pés).
    const rw = 160; const rh = 280;
    const data = new Uint8Array(rw * rh * 4);
    for (let i = 0; i < rw * rh; i++) {
      data[i * 4] = 248; data[i * 4 + 1] = 249; data[i * 4 + 2] = 250; data[i * 4 + 3] = 255;
    }
    const pintar = (x0: number, y0: number, x1: number, y1: number, cor: [number, number, number]) => {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * rw + x) * 4;
          data[i] = cor[0]; data[i + 1] = cor[1]; data[i + 2] = cor[2]; data[i + 3] = 255;
        }
      }
    };
    pintar(104, 60, 132, 175, [90, 112, 96]); // encosto (lado direito, coerente com vista='lado')
    pintar(28, 140, 132, 175, [139, 104, 76]); // assento
    pintar(34, 175, 44, 232, [139, 104, 76]); // pé dianteiro
    pintar(116, 175, 126, 232, [139, 104, 76]); // pé traseiro
    const refB64 = await codificarPngNode({ width: rw, height: rh, data });
    const contorno: [number, number][] = [[104, 60], [132, 60], [132, 175], [126, 232], [116, 232], [116, 175], [44, 175], [44, 232], [34, 232], [34, 175], [28, 175], [28, 140], [104, 140]];

    const pw = 240; const ph = 180;
    const res = await b.chamar<{ width: number; height: number; imagemBase64: string; contorno: { medido: boolean; iouPct?: number } }>('criador.comparar', {
      vista: 'lado', largura: pw, altura: ph, referenciaBase64: refB64, contornoReferencia: contorno,
      fichaMm: { largura: 820, profundidade: 760, altura: 780 },
    });
    expect(res.width).toBe(pw * 3);
    expect(res.contorno.medido).toBe(true);
    expect(res.contorno.iouPct).toBeGreaterThan(30);

    // Verifica que o móvel inteiro cabe no painel do meio sem encostar nas bordas superior/inferior.
    const out = await decodificarPngNode(new Uint8Array(Buffer.from(res.imagemBase64, 'base64')));
    expect(out).not.toBeNull();
    let minY = ph; let maxY = -1;
    for (let y = 0; y < ph; y++) {
      for (let x = pw; x < pw * 2; x++) {
        const i = (y * out!.width + x) * 4;
        if (out!.data[i]! < 210 || out!.data[i + 1]! < 210 || out!.data[i + 2]! < 210) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    expect(minY).toBeGreaterThanOrEqual(4);
    expect(maxY).toBeLessThanOrEqual(ph - 5);
  });
});
