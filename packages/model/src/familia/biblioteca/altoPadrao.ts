import type { Familia } from '../tipos.ts';
import {
  criarAltoPadrao,
  FAMILIA_AEREO_VIDRO,
  FAMILIA_BALCAO_CAVA,
  FAMILIA_CRISTALEIRA_VIDRO,
  FAMILIA_ILHA_GOURMET,
} from './altoPadraoCozinha.ts';
import { FAMILIA_PAINEL_RIPADO_RACK } from './marcenariaPaineis.ts';
import { FAMILIA_ROUPEIRO_CORRER } from './marcenariaRoupeiro.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento, derivado, FITA } from './cozinhaComum.ts';

/*
 * Linha Alto Padrão (dormitório, living e banho) + registro consolidado `ALTO_PADRAO`.
 * Medidas em milímetros; validação completa via `validarFamilia` e `biblioteca.test.ts`.
 */

export {
  FAMILIA_AEREO_VIDRO,
  FAMILIA_BALCAO_CAVA,
  FAMILIA_CRISTALEIRA_VIDRO,
  FAMILIA_ILHA_GOURMET,
  FAMILIA_PAINEL_RIPADO_RACK,
  FAMILIA_ROUPEIRO_CORRER,
};

// ───────────────────────── 7. Bancada Banho Cuba Esculpida ─────────────────────────

export const FAMILIA_BANCADA_CUBA: Familia = criarAltoPadrao({
  id: 'fam_bancada_cuba',
  nome: 'Bancada Banho Cuba Esculpida',
  descricao: 'Bancada suspensa de banho com tampo em pedra clara, cuba esculpida rebaixada, torneira e puxadores em bronze/cobre e dois gavetões.',
  parametros: [
    comprimento('L', 'Largura', 1000, 600, 2400, 10),
    comprimento('A', 'Altura', 600, 400, 900, 10),
    comprimento('P', 'Profundidade', 500, 380, 750, 10),
    comprimento('zFixacao', 'Cota de fixação', 300, 150, 650, 10),
    comprimento('cubaL', 'Largura da cuba', 480, 300, 800, 10, 'tipo'),
    comprimento('cubaP', 'Profundidade da cuba', 340, 240, 480, 10, 'tipo'),
    chapaCorpo('mdf18'),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('zTop', 'Cota superior da bancada', 'zFixacao + A'),
    derivado('hGab', 'Altura do gabinete inferior', 'A - 125'),
    derivado('hFrente', 'Altura da frente de cada gavetão', '(hGab - esp - 6) / 2'),
    derivado('cubaLUsada', 'Largura útil da cuba', 'clamp(cubaL, 260, L - 120)'),
    derivado('cubaPUsada', 'Profundidade útil da cuba', 'clamp(cubaP, 200, P - 120)'),
    derivado('cubaX', 'Início X da cuba', '(L - cubaLUsada) / 2'),
    derivado('cubaY', 'Início Y da cuba', '(P - cubaPUsada) / 2 + 10'),
  ],
  pecas: [
    { id: 'saiaF', nome: 'Saia frontal da bancada', papel: 'tampo', eixo: 'y', origem: ['0', '-20', 'zTop - 120'], tamanho: ['L', '120'], espessura: '25', material: 'mat_tampo', fita: { n: FITA } },
    { id: 'saiaE', nome: 'Saia esquerda da bancada', papel: 'tampo', eixo: 'x', origem: ['0', '5', 'zTop - 120'], tamanho: ['P - 5', '95'], espessura: '25', material: 'mat_tampo' },
    { id: 'saiaD', nome: 'Saia direita da bancada', papel: 'tampo', eixo: 'x', origem: ['L - 25', '5', 'zTop - 120'], tamanho: ['P - 5', '95'], espessura: '25', material: 'mat_tampo' },
    { id: 'tampoEsq', nome: 'Tampo esquerdo', papel: 'tampo', eixo: 'z', origem: ['0', '5', 'zTop - 25'], tamanho: ['cubaX', 'P - 5'], espessura: '25', material: 'mat_tampo' },
    { id: 'tampoDir', nome: 'Tampo direito', papel: 'tampo', eixo: 'z', origem: ['cubaX + cubaLUsada', '5', 'zTop - 25'], tamanho: ['L - cubaX - cubaLUsada', 'P - 5'], espessura: '25', material: 'mat_tampo' },
    { id: 'tampoFrente', nome: 'Tampo frontal da cuba', papel: 'tampo', eixo: 'z', origem: ['cubaX', '5', 'zTop - 25'], tamanho: ['cubaLUsada', 'cubaY - 5'], espessura: '25', material: 'mat_tampo' },
    { id: 'tampoFundo', nome: 'Tampo traseiro da cuba', papel: 'tampo', eixo: 'z', origem: ['cubaX', 'cubaY + cubaPUsada', 'zTop - 25'], tamanho: ['cubaLUsada', 'P - cubaY - cubaPUsada'], espessura: '25', material: 'mat_tampo' },
    { id: 'cubaFundo', nome: 'Fundo da cuba esculpida', papel: 'tampo', eixo: 'z', origem: ['cubaX', 'cubaY', 'zTop - 115'], tamanho: ['cubaLUsada', 'cubaPUsada'], espessura: '20', material: 'mat_tampo' },
    { id: 'cubaParedeE', nome: 'Parede esquerda da cuba', papel: 'tampo', eixo: 'x', origem: ['cubaX', 'cubaY', 'zTop - 95'], tamanho: ['cubaPUsada', '70'], espessura: '15', material: 'mat_tampo' },
    { id: 'cubaParedeD', nome: 'Parede direita da cuba', papel: 'tampo', eixo: 'x', origem: ['cubaX + cubaLUsada - 15', 'cubaY', 'zTop - 95'], tamanho: ['cubaPUsada', '70'], espessura: '15', material: 'mat_tampo' },
    { id: 'cubaParedeF', nome: 'Parede frontal da cuba', papel: 'tampo', eixo: 'y', origem: ['cubaX + 15', 'cubaY', 'zTop - 95'], tamanho: ['cubaLUsada - 30', '70'], espessura: '15', material: 'mat_tampo' },
    { id: 'cubaParedeT', nome: 'Parede traseira da cuba', papel: 'tampo', eixo: 'y', origem: ['cubaX + 15', 'cubaY + cubaPUsada - 15', 'zTop - 95'], tamanho: ['cubaLUsada - 30', '70'], espessura: '15', material: 'mat_tampo' },
    { id: 'ralo', nome: 'Válvula ralo bronze', papel: 'generica', eixo: 'z', origem: ['L / 2 - 22', 'cubaY + cubaPUsada / 2 - 22', 'zTop - 95'], tamanho: ['44', '44'], espessura: '4', material: 'mat_cobre' },
    { id: 'torneiraBase', nome: 'Corpo da torneira bronze', papel: 'generica', eixo: 'z', origem: ['L / 2 - 15', 'cubaY + cubaPUsada + 15', 'zTop'], tamanho: ['30', '30'], espessura: '140', material: 'mat_cobre' },
    { id: 'torneiraBica', nome: 'Bica da torneira bronze', papel: 'generica', eixo: 'z', origem: ['L / 2 - 11', 'cubaY + cubaPUsada - 45', 'zTop + 140'], tamanho: ['22', '90'], espessura: '16', material: 'mat_cobre' },
    { id: 'base', nome: 'Base do gabinete', papel: 'base', eixo: 'z', origem: ['0', '0', 'zFixacao'], tamanho: ['L', 'P'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'latE', nome: 'Lateral esquerda', papel: 'lateral', eixo: 'x', origem: ['0', '0', 'zFixacao + esp'], tamanho: ['P', 'hGab - esp'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'latD', nome: 'Lateral direita', papel: 'lateral', eixo: 'x', origem: ['L - esp', '0', 'zFixacao + esp'], tamanho: ['P', 'hGab - esp'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'fundo', nome: 'Fundo do gabinete', papel: 'fundo', eixo: 'y', origem: ['esp', 'P - 6', 'zFixacao + esp'], tamanho: ['L - 2 * esp', 'hGab - esp'], espessura: '6', material: 'mat_fundo' },
    { id: 'frenteGav', nome: 'Frente de gavetão', papel: 'frente_gaveta', eixo: 'y', origem: ['2', '-18', 'zFixacao + esp + 2 + (i - 1) * (hFrente + 2)'], tamanho: ['L - 4', 'hFrente'], espessura: '18', material: 'mat_porta', fita: { n: FITA, s: FITA, l: FITA, o: FITA }, repetir: '2' },
    { id: 'puxadorGav', nome: 'Puxador bronze', papel: 'generica', eixo: 'y', origem: ['(L - min(L - 80, 280)) / 2', '-28', 'zFixacao + esp + 2 + (i - 1) * (hFrente + 2) + hFrente - 24'], tamanho: ['min(L - 80, 280)', '12'], espessura: '10', material: 'mat_cobre', repetir: '2' },
  ],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica', quantidade: '2' },
    { id: 'puxador', nome: 'Puxador bronze', quantidade: '2' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
  ],
  conectores: conectoresDe('base'),
  tipos: [
    { id: 'banho80', nome: 'Bancada Cuba Esculpida 80', valores: { L: 800 } },
    { id: 'banho100', nome: 'Bancada Cuba Esculpida 100', valores: { L: 1000 } },
    { id: 'banho120', nome: 'Bancada Cuba Esculpida 120', valores: { L: 1200 } },
  ],
  tipoPadrao: 'banho100',
});

export const ALTO_PADRAO: readonly Familia[] = [
  FAMILIA_ILHA_GOURMET,
  FAMILIA_CRISTALEIRA_VIDRO,
  FAMILIA_BALCAO_CAVA,
  FAMILIA_AEREO_VIDRO,
  FAMILIA_ROUPEIRO_CORRER,
  FAMILIA_PAINEL_RIPADO_RACK,
  FAMILIA_BANCADA_CUBA,
];
