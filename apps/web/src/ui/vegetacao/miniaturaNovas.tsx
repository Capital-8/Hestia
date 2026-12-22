import type { ReactElement, ReactNode } from 'react';

/** Miniaturas do terceiro grupo de espécies: cada uma com o porte e as cores da própria planta. */

const tronco = (x = 18.5, y = 20, l = 3, cor = '#7a5a3a'): ReactElement => <rect x={x} y={y} width={l} height={36 - y} rx="1" fill={cor} />;

function copa(folha: string, claro: string, blocos: ReadonlyArray<readonly [number, number, number, number]>): ReactNode {
  return blocos.map(([cx, cy, rx, ry], i) => <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} fill={i % 2 ? claro : folha} />);
}

function pontos(cor: string, p: ReadonlyArray<readonly [number, number]>, r = 1.9): ReactNode {
  return p.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={r} fill={cor} />);
}

const REDONDA: ReadonlyArray<readonly [number, number, number, number]> = [[20, 14, 12, 10], [13, 18, 8, 7], [27, 18, 8, 7], [20, 9, 8, 6]];
const ALTOS: ReadonlyArray<readonly [number, number]> = [[14, 11], [20, 7], [26, 11], [11, 17], [29, 17], [20, 15]];

const SILHUETAS: Readonly<Record<string, () => ReactNode>> = {
  araucaria: () => (
    <>
      {tronco(18.8, 12, 2.4)}
      <path d="M20 17 Q8 18 4 8 M20 17 Q32 18 36 8 M20 13 Q11 13 9 5 M20 13 Q29 13 31 5 M20 9 L20 4" fill="none" stroke="#6b4c34" strokeWidth="1.4" />
      {pontos('#2f5d3a', [[4, 8], [36, 8], [9, 5], [31, 5], [20, 4], [14, 8], [26, 8]], 3.2)}
    </>
  ),
  flamboyant: () => (
    <>
      {tronco(18, 18, 4)}
      {copa('#4f8a2c', '#6aa236', [[20, 17, 18, 6], [13, 14, 9, 4], [27, 14, 9, 4]])}
      {pontos('#d5481f', [[6, 15], [12, 11], [19, 12], [26, 10], [33, 15], [22, 16]], 2.4)}
    </>
  ),
  sibipiruna: () => <>{tronco()}{copa('#43782c', '#5c9234', REDONDA)}{pontos('#f0c21c', ALTOS)}</>,
  jacaranda_mimoso: () => <>{tronco()}{copa('#6f9a48', '#86b05a', [[12, 14, 9, 7], [28, 14, 9, 7], [20, 9, 9, 6]])}{pontos('#8f7ad8', ALTOS, 2.6)}</>,
  carvalho: () => <>{tronco(17, 22, 6, '#5e4730')}{copa('#3f6e24', '#5a882e', [[20, 16, 17, 11], [10, 19, 8, 7], [30, 18, 8, 8], [19, 8, 10, 6]])}</>,
  eucalipto: () => <>{tronco(18.8, 10, 2.4, '#cdbfa8')}{copa('#5f8a6c', '#7ca384', [[20, 9, 8, 7], [15, 17, 5, 5], [26, 16, 6, 6], [20, 23, 4, 4]])}</>,
  mangueira: () => <>{tronco(17.5, 24, 5)}{copa('#234f1c', '#35692a', [[20, 18, 17, 13], [11, 22, 8, 7], [29, 22, 8, 7], [20, 9, 9, 6]])}{pontos('#d8892c', [[13, 27], [27, 26]])}</>,
  salgueiro_chorao: () => (
    <>
      {tronco(18, 16, 4)}
      <ellipse cx="20" cy="13" rx="14" ry="8" fill="#7f9c3c" />
      <path d="M8 13 Q6 22 7 31 M12 15 L11 29 M16 16 L15 26 M24 16 L25 26 M28 15 L29 29 M32 13 Q34 22 33 31" fill="none" stroke="#8fab47" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  oliveira: () => (
    <>
      <path d="M18 36 Q21 28 15 21 M22 36 Q19 27 26 20" fill="none" stroke="#8d857a" strokeWidth="3" strokeLinecap="round" />
      {copa('#6f8266', '#93a488', [[13, 16, 9, 7], [27, 15, 9, 8], [20, 10, 8, 6]])}
    </>
  ),
  manaca_da_serra: () => <>{tronco()}{copa('#2f6a2a', '#47822f', REDONDA)}{pontos('#a4489c', ALTOS, 2.4)}{pontos('#f6e8f2', [[16, 13], [25, 15], [22, 21]], 1.8)}</>,
  reseda: () => (
    <>
      <path d="M20 36 Q17 28 12 19 M20 36 L20 18 M20 36 Q23 28 28 19" fill="none" stroke="#a08870" strokeWidth="1.8" />
      {copa('#4f8030', '#659438', [[12, 17, 8, 6], [28, 17, 8, 6], [20, 13, 8, 6]])}
      {pontos('#e0569a', [[10, 13], [20, 8], [30, 13], [15, 11], [25, 11]], 3)}
    </>
  ),
  jasmim_manga: () => (
    <>
      <path d="M20 36 L20 26 M20 26 Q14 24 10 17 M20 26 L20 14 M20 26 Q26 24 30 17" fill="none" stroke="#9a9082" strokeWidth="3" strokeLinecap="round" />
      {copa('#3f7a2c', '#55923a', [[9, 14, 7, 5], [31, 14, 7, 5], [20, 11, 8, 5]])}
      {pontos('#f8f2df', [[9, 11], [20, 7], [31, 11]], 2.8)}
      {pontos('#e8b93c', [[9, 11], [20, 7], [31, 11]], 1.1)}
    </>
  ),
  pitangueira: () => <>{tronco(19, 26, 2)}{copa('#3f7426', '#5d9232', [[20, 21, 13, 10], [13, 24, 7, 7], [27, 24, 7, 7]])}{pontos('#c62320', [[13, 19], [22, 16], [27, 23], [17, 26]])}</>,
  pau_brasil: () => <>{tronco(18.8, 18, 2.6)}{copa('#2c6428', '#3f7c34', [[20, 14, 10, 8], [14, 18, 6, 5], [26, 17, 6, 5]])}{pontos('#f2c81e', [[16, 10], [23, 9], [27, 15]])}{pontos('#1f1a14', [[19, 26], [21, 31]], 0.9)}</>,
  cipreste_colunar: () => <>{tronco(19, 31, 2)}<path d="M20 2 Q27 14 25.5 27 Q24 33 20 33 Q16 33 14.5 27 Q13 14 20 2 Z" fill="#2e5034" /></>,
  pinheiro_conico: () => <>{tronco(18.8, 28, 2.4)}<path d="M20 3 L26 13 L23 13 L30 22 L26 22 L33 31 L7 31 L14 22 L10 22 L17 13 L14 13 Z" fill="#2f6042" /></>,
  bordo_vermelho: () => <>{tronco()}{copa('#9c2420', '#c0422a', [[20, 15, 14, 7], [12, 20, 9, 5], [28, 19, 9, 5], [21, 9, 9, 5]])}</>,
  coqueiro: () => (
    <>
      <path d="M24 36 Q24 24 19 12" fill="none" stroke="#9a8a6c" strokeWidth="2.6" />
      <path d="M19 11 Q12 4 3 14 M19 11 Q10 10 7 21 M19 11 Q18 3 10 3 M19 11 Q24 2 33 6 M19 11 Q29 8 35 18 M19 11 Q26 13 28 22" fill="none" stroke="#5c8a2e" strokeWidth="2.4" strokeLinecap="round" />
      {pontos('#7d8f30', [[17, 13], [21, 13]], 2)}
    </>
  ),
};

export function silhuetaPropria(id: string): ReactNode {
  return SILHUETAS[id]?.() ?? null;
}
