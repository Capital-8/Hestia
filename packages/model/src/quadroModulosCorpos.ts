import type { Corpo, FormaCorpo, Ponto3 } from './familia/tiposCorpo.ts';
import type { DisposicaoModuloQuadro } from './quadroModulos.ts';

/*
 * Corpos 3D dos módulos DIN da montagem profissional do quadro (ficha elet-quadro-montagem): perfil, alavanca,
 * janela de identificação, botão de teste do DR, janela do DPS, tomada DIN, reserva e bornes de parafuso.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const EL = 'mat_eletro';
const CZ = 'mat_cinza_quadro';
const PR = 'mat_preto';
const FACE: Ponto3 = ['-90', '0', '0'];

function corpo(id: string, nome: string, papel: Corpo['papel'], forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, vazio = false): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(vazio ? { vazio: true } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

/** Arredonda para 0,01 mm e imprime sem sufixo; as fórmulas do corpo do módulo recebem literais já resolvidos. */
const mmTexto = (v: number): string => String(Math.round(v * 100) / 100);
/** Fator numérico positivo do formato de texto (para não perder precisão em arquivos). */
const mmLitro = (v: number): string => String(Math.round(v * 1e6) / 1e6);

/**
 * Um corpo por módulo DIN da instância (o motor expande e compartilha a malha pela resolução): perfil lateral extrudado
 * pela largura total (polos × 18 mm), com degrau da alavanca na frente e blocos dos bornes no topo e na base. Altura e
 * profundidade vêm da referência (83/90/100 × 70 mm). A porta aberta e o parâmetro `mostrarInterior` são do quadro.
 */
export function corposDosModulosDoQuadro(disposicao: readonly DisposicaoModuloQuadro[]): Corpo[] {
  const saida: Corpo[] = [];
  for (const d of disposicao) {
    const { larguraMm: W, alturaMm: H, profundidadeMm: D, moduloId, tipo, polos, ligado, curva, fase, rotulo } = d;
    const t = 5;
    const termF = 20;
    const termB = 55;
    const casaF = 8;
    const alavanca0 = H * 0.58;
    const alavanca1 = H * 0.72;
    const ponto = (zRel: number, v: number): [string, string] => [mmTexto(-zRel), mmTexto(v)];
    const pontos: [string, string][] = [
      ponto(0, termF), ponto(0, termB), ponto(t, termB), ponto(t, D), ponto(H - t, D),
      ponto(H - t, termB), ponto(H, termB), ponto(H, termF), ponto(H - t, termF), ponto(H - t, casaF),
      ponto(alavanca1, casaF), ponto(alavanca1, 0), ponto(alavanca0, 0), ponto(alavanca0, casaF),
      ponto(t, casaF), ponto(t, termF),
    ];
    const materialCorpo = d.tipo === 'DR2P' || d.tipo === 'DR4P' || d.tipo === 'DPS' || d.tipo === 'SECCIONADOR' || d.tipo === 'CONTATOR'
      ? CZ
      : d.tipo === 'GERAL' ? PR
        : EL;
    const zBase = d.zCentroMm - H / 2;
    const yFrontal = d.yFrontalMm;
    const xIni = d.xInicioMm;
    const xC = d.xCentroMm;
    const yDet = Math.max(0, yFrontal - 2);
    saida.push(corpo(`modulo_${moduloId}`, `Módulo DIN ${moduloId} (${tipo})`, 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'poligono', pontos },
      comprimento: mmLitro(W),
    }, [mmLitro(xIni), mmLitro(yFrontal), mmLitro(zBase)], materialCorpo, ['0', '90', '0']));

    if (tipo === 'CEGO') {
      // Bloco cego/reserva: frente lisa, sem alavanca nem bornes, com uma faixa discreta de reserva.
      saida.push(corpo(`qmx_reserva_${moduloId}`, `Faixa de reserva ${moduloId}`, 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: mmLitro(Math.max(4, W - 6)), altura: mmLitro(Math.max(5, H * 0.12)), raioCanto: '1' },
        comprimento: '1.5',
      }, [mmLitro(xC), mmLitro(yDet - 1.5), mmLitro(zBase + H * 0.5)], CZ, FACE));
      continue;
    }

    // Alavanca colorida: vermelha quando ligada, escura quando desligada (curva B/C/D e estado ficam no painel/etiqueta).
    if (tipo === '1P' || tipo === '2P' || tipo === '3P' || tipo === 'DR2P' || tipo === 'DR4P' || tipo === 'GERAL' || tipo === 'SECCIONADOR' || tipo === 'CONTATOR' || tipo === 'RELE_IMPULSO') {
      const largAlav = Math.max(4, W - 8);
      const zAlav = zBase + H * 0.64;
      saida.push(corpo(`qmx_alavanca_${moduloId}`, `Alavanca ${moduloId}`, 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: mmLitro(largAlav), altura: mmLitro(Math.max(5, H * 0.14)), raioCanto: '1.5' },
        comprimento: '6',
      }, [mmLitro(xC), mmLitro(yDet - 4), mmLitro(zAlav)], ligado ? 'mat_vermelho_incendio' : PR, FACE));
    }
    // Janela de identificação (etiqueta legível do circuito no 2D; no 3D fica a plaqueta branca).
    const largEtq = Math.max(4, W - 6);
    saida.push(corpo(`qmx_etiqueta_${moduloId}`, `Janela de identificação ${moduloId}${rotulo ? ` (${rotulo})` : ''}`, 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: mmLitro(largEtq), altura: mmLitro(Math.max(7, H * 0.16)), raioCanto: '1' },
      comprimento: '1.5',
    }, [mmLitro(xC), mmLitro(yDet - 1.5), mmLitro(zBase + H * 0.34)], EL, FACE));

    if (tipo === 'DR2P' || tipo === 'DR4P') {
      saida.push(corpo(`qmx_teste_${moduloId}`, `Botão de teste do DR ${moduloId}`, 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'circulo', diametro: '4.5', segmentos: '10' },
        comprimento: '3',
      }, [mmLitro(xIni + Math.max(4, W - 6)), mmLitro(yDet - 3), mmLitro(zBase + H * 0.82)], 'mat_pvc_azul', FACE));
    }
    if (tipo === 'DPS') {
      saida.push(corpo(`qmx_janela_${moduloId}`, `Janela indicadora do DPS ${moduloId}`, 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: mmLitro(Math.max(4, W * 0.55)), altura: mmLitro(Math.max(8, H * 0.18)), raioCanto: '1' },
        comprimento: '2',
      }, [mmLitro(xC), mmLitro(yDet - 2), mmLitro(zBase + H * 0.76)], PR, FACE));
    }
    if (tipo === 'TOMADA_DIN') {
      saida.push({
        ...corpo(`qmx_tomada_${moduloId}`, `Tomada DIN ${moduloId}`, 'generico', {
          tipo: 'extrusao',
          perfil: { tipo: 'circulo', diametro: '5', segmentos: '10' },
          comprimento: '2',
        }, [mmLitro(xC), mmLitro(yDet - 1), mmLitro(zBase + H * 0.68)], PR, FACE, true),
        vazio: true,
      });
      saida.push(corpo(`qmx_tomada_aro_${moduloId}`, `Aro da tomada DIN ${moduloId}`, 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'anel', diametroExterno: '9', diametroInterno: '5', segmentos: '12' },
        comprimento: '2',
      }, [mmLitro(xC), mmLitro(yDet - 1), mmLitro(zBase + H * 0.68)], EL, FACE));
    }

    // Terminais de parafuso visíveis em cima e embaixo (um por polo).
    const passo = W / Math.max(1, polos);
    for (const [sufixo, zRel, nome] of [[`sup`, H - 9, 'superiores'], [`inf`, 9, 'inferiores']] as const) {
      saida.push({
        ...corpo(`qmx_borne_${sufixo}_${moduloId}`, `Bornes ${nome} ${moduloId}`, 'generico', {
          tipo: 'extrusao',
          perfil: { tipo: 'circulo', diametro: '4', segmentos: '8' },
          comprimento: '3',
        }, [`${mmLitro(xIni)} + (i - 0.5) * ${mmLitro(passo)}`, mmLitro(yDet - 3), mmLitro(zBase + zRel)], 'mat_cromado', FACE),
        repetir: String(Math.max(1, polos)),
      });
    }
    void curva; void fase; void D;
  }
  return saida;
}
