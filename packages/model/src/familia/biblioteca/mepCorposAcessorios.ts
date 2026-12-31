import type { Corpo } from '../tiposCorpo.ts';
import { corpo, CR, EL, PR, VI } from './mepCorposComum.ts';

/** Torneira de jardim metálica com canopla, pescoço curvo e registro superior. */
export function corposTorneiraJardim(): Corpo[] {
  return [
    corpo('canopla', 'Canopla', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '44', segmentos: '16' },
      comprimento: '8',
    }, ['L / 2', 'P', 'hInst + L / 4'], CR, ['-90', '0', '0']),
    corpo('bico', 'Bico curvo', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '18', segmentos: '12' },
      caminho: {
        pontos: [['L / 2', 'P', 'hInst + L / 4'], ['L / 2', '18', 'hInst + L / 4'], ['L / 2', '12', 'hInst - 12']],
        raios: ['18'],
        segmentosPorCurva: '6',
      },
    }, ['0', '0', '0'], CR),
    corpo('volante', 'Cruzeta', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '42', altura: '14', raioCanto: '4' },
      comprimento: '12',
    }, ['L / 2', 'P * 0.45', 'hInst + L / 4 + 14'], CR),
  ];
}

/** Máquina de lavar roupa: gabinete chanfrado, painel frontal de controle, dial e porta visor circular. */
export function corposMaquinaLavar(): Corpo[] {
  return [
    corpo('gabinete', 'Gabinete', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '18' },
      comprimento: 'A',
      arredondarArestas: '6',
    }, ['L / 2', 'P / 2', '0'], EL),
    corpo('painelTopo', 'Painel de comando', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - 20', altura: '8', raioCanto: '4' },
      comprimento: '110',
    }, ['L / 2', '2', 'A - 125'], CR, ['-90', '0', '0']),
    corpo('dial', 'Seletor', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '44', segmentos: '16' },
      comprimento: '18',
    }, ['L / 2', '-10', 'A - 70'], PR, ['-90', '0', '0']),
    // Aro 1 mm à frente do gabinete: as duas faces no mesmo plano piscavam no 3D.
    corpo('aroPorta', 'Aro da porta', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'anel', diametroExterno: 'dP', diametroInterno: 'dP * 0.72', segmentos: '24' },
      comprimento: '22',
    }, ['L / 2', '-1', 'A * 0.42'], CR, ['-90', '0', '0']),
    corpo('visorPorta', 'Visor da porta', 'visor', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'dP * 0.72', segmentos: '24' },
      comprimento: '14',
    }, ['L / 2', '-2', 'A * 0.42'], VI, ['-90', '0', '0']),
  ];
}
