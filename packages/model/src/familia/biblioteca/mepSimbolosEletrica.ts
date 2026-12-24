import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';

/*
 * Símbolos 2D convencionais de projeto elétrico para planta baixa (substituiGeometria: true).
 * Convenção dos dispositivos de parede: a face traseira junto à parede fica em `y = P` e a projeção para o ambiente
 * avança em `-Y`; o centro horizontal fica em `L / 2`.
 */

function mascaraCirculo(cx: string, cy: string, rxExpr: string, ryExpr: string, borda: boolean): Primitivo2D {
  const pts: [string, string][] = [];
  for (let i = 0; i < 16; i++) {
    const a = (2 * Math.PI * i) / 16;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    pts.push([`(${cx}) + (${rxExpr}) * ${c}`, `(${cy}) + (${ryExpr}) * ${s}`]);
  }
  return { tipo: 'mascara', pontos: pts, borda };
}

function simboloEletricoPlanta(nome: string, primitivos: Primitivo2D[]): Simbolo2D {
  return {
    id: 'planta',
    nome,
    vistas: ['planta'],
    plano: 'xy',
    substituiGeometria: true,
    primitivos,
  };
}

/** Barra de encosto na parede (`y = P`) e haste entrando no ambiente até `y = P - haste`, dentro da placa. */
function encostoParede(cx: string, larguraBarra: number, haste: number): Primitivo2D[] {
  const meia = `min(${larguraBarra} / 2, L * 0.35)`;
  const h = `min(${haste}, P * 0.35)`;
  return [
    { tipo: 'linha', de: [`(${cx}) - (${meia})`, 'P'], ate: [`(${cx}) + (${meia})`, 'P'] },
    { tipo: 'linha', de: [cx, 'P'], ate: [cx, `P - (${h})`] },
  ];
}

/** Triângulo esquemático dentro da placa: base em `yBase`, ponta em `yPonta`, largura limitada a `larguraMax`. */
function trianguloTomada(
  cx: string,
  yBase: string,
  larguraMax: number,
  yPonta: string,
  hachurado: boolean,
): Primitivo2D[] {
  const w = `min(${larguraMax}, L * 0.8)`;
  const hw = `(${w}) / 2`;
  const pts: [string, string][] = [
    [`(${cx}) - (${hw})`, yBase],
    [`(${cx}) + (${hw})`, yBase],
    [cx, yPonta],
  ];
  const out: Primitivo2D[] = [{ tipo: 'mascara', pontos: pts, borda: true }];
  if (hachurado) {
    for (let k = 1; k <= 6; k++) {
      const t = k / 7;
      const y = `(${yBase}) + ((${yPonta}) - (${yBase})) * ${t}`;
      const half = `(${w}) / 2 * ${1 - t}`;
      out.push({ tipo: 'linha', de: [`(${cx}) - (${half})`, y], ate: [`(${cx}) + (${half})`, y] });
    }
  }
  return out;
}

/** Símbolo esquemático de tomada simples (triângulo aberto) ou de uso específico (triângulo hachurado). */
export function simboloTomadaEsquematico(modo: 'simples' | 'especifica' = 'simples'): Simbolo2D {
  const nome = modo === 'especifica' ? 'Tomada de uso específico (planta)' : 'Tomada (planta)';
  const cx = 'L / 2';
  const yBase = 'P - min(45, P * 0.35)';
  const yPonta = 'P * 0.06';
  return simboloEletricoPlanta(nome, [
    ...encostoParede(cx, 70, 45),
    ...trianguloTomada(cx, yBase, 140, yPonta, modo === 'especifica'),
  ]);
}

/** Símbolo esquemático de tomada dupla: dois triângulos adjacentes ligados ao ponto na parede. */
export function simboloTomadaDuplaEsquematico(): Simbolo2D {
  const cx = 'L / 2';
  const off = 'min(58, L * 0.22)';
  const yBase = 'P - min(40, P * 0.35)';
  const yPonta = 'P * 0.06';
  return simboloEletricoPlanta('Tomada dupla (planta)', [
    { tipo: 'linha', de: [`(${cx}) - min(110, L * 0.35)`, 'P'], ate: [`(${cx}) + min(110, L * 0.35)`, 'P'] },
    { tipo: 'linha', de: [`(${cx}) - (${off})`, 'P'], ate: [`(${cx}) - (${off})`, yBase] },
    { tipo: 'linha', de: [`(${cx}) + (${off})`, 'P'], ate: [`(${cx}) + (${off})`, yBase] },
    ...trianguloTomada(`(${cx}) - (${off})`, yBase, 100, yPonta, false),
    ...trianguloTomada(`(${cx}) + (${off})`, yBase, 100, yPonta, false),
  ]);
}

/** Símbolo esquemático de interruptor simples ou paralelo (meio-círculo hachurado + duplo traço na alavanca). */
export function simboloInterruptorEsquematico(modo: 'simples' | 'paralelo' = 'simples'): Simbolo2D {
  const cx = 'L / 2';
  const cy = 'P / 2';
  const r = 'min(52, L * 0.32, P * 0.35)';
  const meia = 'min(66 / 2, L * 0.28)';
  const primitivos: Primitivo2D[] = [
    { tipo: 'linha', de: [`(${cx}) - (${meia})`, 'P'], ate: [`(${cx}) + (${meia})`, 'P'] },
    { tipo: 'linha', de: [cx, 'P'], ate: [cx, `(${cy}) + (${r})`] },
    mascaraCirculo(cx, cy, r, r, false),
    { tipo: 'circulo', centro: [cx, cy], raio: r },
  ];
  if (modo === 'paralelo') {
    for (const f of [-0.6, -0.35, -0.1, 0.15]) {
      const chord = Math.sqrt(Math.max(0, 1 - f * f)).toFixed(4);
      primitivos.push({
        tipo: 'linha',
        de: [`(${cx}) + (${r}) * ${f}`, `(${cy}) - (${r}) * ${chord}`],
        ate: [`(${cx}) + (${r}) * ${f}`, `(${cy}) + (${r}) * ${chord}`],
      });
    }
  }
  const d = `min((${r}) * 1.4, L * 0.35, P * 0.35)`;
  const e = `min(20, L * 0.12, P * 0.12)`;
  primitivos.push(
    { tipo: 'linha', de: [`(${cx}) + (${r}) * 0.7071`, `(${cy}) - (${r}) * 0.7071`], ate: [`(${cx}) + (${d})`, `(${cy}) - (${d})`] },
    { tipo: 'linha', de: [`(${cx}) + (${d})`, `(${cy}) - (${d}) + (${e})`], ate: [`(${cx}) + (${d})`, `(${cy}) - (${d}) - (${e})`] },
  );
  if (modo === 'paralelo') {
    primitivos.push({
      tipo: 'linha',
      de: [`(${cx}) + (${d}) - (${e})`, `(${cy}) - (${d})`],
      ate: [`(${cx}) + (${d}) + (${e})`, `(${cy}) - (${d})`],
    });
  }
  return simboloEletricoPlanta(modo === 'paralelo' ? 'Interruptor paralelo (planta)' : 'Interruptor simples (planta)', primitivos);
}

/** Pontos esquemáticos de TV, dados, telefone e sensor de presença na parede (grafismo puro, sem texto pequeno). */
export function simboloPontoComunicacaoEsquematico(tipo: 'tv' | 'dados' | 'telefone' | 'sensor'): Simbolo2D {
  const cx = 'L / 2';
  if (tipo === 'tv') {
    const w = 'min(132, L * 0.8)';
    const x0 = `(${cx}) - (${w}) / 2`;
    const x1 = `(${cx}) + (${w}) / 2`;
    const yTop = 'P * 0.78';
    const yBot = 'P * 0.06';
    return simboloEletricoPlanta('Ponto de TV (planta)', [
      ...encostoParede(cx, 70, 35),
      { tipo: 'mascara', pontos: [[x0, yTop], [x1, yTop], [x1, yBot], [x0, yBot]], borda: true },
      {
        tipo: 'polilinha',
        pontos: [
          [`(${x0}) + (${w}) * 0.18`, `(${yTop}) - (P * 0.14)`],
          [`(${x1}) - (${w}) * 0.18`, `(${yTop}) - (P * 0.14)`],
          [`(${x1}) - (${w}) * 0.18`, `(${yBot}) + (P * 0.14)`],
          [`(${x0}) + (${w}) * 0.18`, `(${yBot}) + (P * 0.14)`],
        ],
        fechada: true,
      },
      { tipo: 'linha', de: [`(${x0}) + (${w}) * 0.15`, yBot], ate: [`(${x0}) + (${w}) * 0.05`, '0'] },
      { tipo: 'linha', de: [`(${x1}) - (${w}) * 0.15`, yBot], ate: [`(${x1}) - (${w}) * 0.05`, '0'] },
    ]);
  }
  if (tipo === 'dados') {
    const yBase = 'P * 0.74';
    const yPonta = 'P * 0.06';
    return simboloEletricoPlanta('Ponto de dados (planta)', [
      ...encostoParede(cx, 70, 40),
      ...trianguloTomada(cx, yBase, 136, yPonta, false),
      { tipo: 'linha', de: [cx, yBase], ate: [cx, yPonta] },
    ]);
  }
  if (tipo === 'telefone') {
    const w = 'min(140, L * 0.8)';
    const r = 'min(14, L * 0.15, P * 0.15)';
    return simboloEletricoPlanta('Ponto de telefone (planta)', [
      ...encostoParede(cx, 70, 40),
      {
        tipo: 'mascara',
        pontos: [[cx, 'P * 0.76'], [`(${cx}) + (${w}) / 2`, 'P * 0.06'], [`(${cx}) - (${w}) / 2`, 'P * 0.06']],
        borda: true,
      },
      { tipo: 'linha', de: [`(${cx}) - (${w}) * 0.3`, 'P * 0.32'], ate: [`(${cx}) + (${w}) * 0.3`, 'P * 0.32'] },
      { tipo: 'circulo', centro: [cx, 'P * 0.52'], raio: r },
    ]);
  }
  // Sensor de presença de parede: semicírculo com núcleo central e dois arcos concêntricos de detecção
  const w = 'min(116, L * 0.8)';
  const rCirc = 'min(14, L * 0.12, P * 0.15)';
  return simboloEletricoPlanta('Sensor de presença (planta)', [
    ...encostoParede(cx, 90, 0),
    {
      tipo: 'mascara',
      pontos: [
        [`(${cx}) - (${w}) / 2`, 'P'],
        [`(${cx}) + (${w}) / 2`, 'P'],
        [`(${cx}) + (${w}) * 0.35`, 'P * 0.25'],
        [cx, 'P * 0.1'],
        [`(${cx}) - (${w}) * 0.35`, 'P * 0.25'],
      ],
      borda: true,
    },
    { tipo: 'circulo', centro: [cx, 'P * 0.65'], raio: rCirc },
    { tipo: 'arco', centro: [cx, 'P'], raio: 'min(95, L * 0.4, P * 0.75)', deGraus: '205', ateGraus: '335', tracejado: true },
    { tipo: 'arco', centro: [cx, 'P'], raio: 'min(132, L * 0.48, P * 0.9)', deGraus: '210', ateGraus: '330', tracejado: true },
  ]);
}

/** Quadro de distribuição esquemático: retângulo com diagonal e meia-área hachurada. */
export function simboloQuadroEsquematico(): Simbolo2D {
  const primitivos: Primitivo2D[] = [
    { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], borda: true },
    { tipo: 'linha', de: ['0', '0'], ate: ['L', 'P'] },
  ];
  for (let k = 1; k <= 9; k++) {
    const f = (k / 10).toFixed(2); // units-ok: expressão geométrica paramétrica
    primitivos.push({ tipo: 'linha', de: [`L * ${f}`, '0'], ate: [`L * ${f}`, `P * ${f}`] });
  }
  return simboloEletricoPlanta('Quadro de distribuição (planta)', primitivos);
}

/** Caixas de embutir e passagem em planta com grafismo técnico convencional. */
export function simboloCaixaEsquematico(tipo: '4x2' | '4x4' | 'octogonal' | 'passagem'): Simbolo2D {
  if (tipo === '4x2') {
    return simboloEletricoPlanta('Caixa 4x2 (planta)', [
      { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], borda: true },
      { tipo: 'linha', de: ['0', '0'], ate: ['L', 'P'] },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: '10' },
    ]);
  }
  if (tipo === '4x4') {
    return simboloEletricoPlanta('Caixa 4x4 (planta)', [
      { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], borda: true },
      { tipo: 'polilinha', pontos: [['8', '8'], ['L - 8', '8'], ['L - 8', 'P - 8'], ['8', 'P - 8']], fechada: true },
      { tipo: 'linha', de: ['0', '0'], ate: ['L', 'P'] },
      { tipo: 'linha', de: ['0', 'P'], ate: ['L', '0'] },
    ]);
  }
  if (tipo === 'octogonal') {
    const pts: [string, string][] = [];
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      pts.push([`L / 2 + (min(L, P) * 0.46) * ${Math.cos(a).toFixed(4)}`, `P / 2 + (min(L, P) * 0.46) * ${Math.sin(a).toFixed(4)}`]); // units-ok: expressão geométrica paramétrica
    }
    return simboloEletricoPlanta('Caixa octogonal (planta)', [
      { tipo: 'mascara', pontos: pts, borda: true },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.28' },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.28', 'P / 2 - min(L, P) * 0.28'], ate: ['L / 2 + min(L, P) * 0.28', 'P / 2 + min(L, P) * 0.28'] },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.28', 'P / 2 + min(L, P) * 0.28'], ate: ['L / 2 + min(L, P) * 0.28', 'P / 2 - min(L, P) * 0.28'] },
    ]);
  }
  return simboloEletricoPlanta('Caixa de passagem (planta)', [
    { tipo: 'mascara', pontos: [['0', '-P'], ['L', '-P'], ['L', '0'], ['0', '0']], borda: true },
    { tipo: 'polilinha', pontos: [['10', '-P + 10'], ['L - 10', '-P + 10'], ['L - 10', '-10'], ['10', '-10']], fechada: true },
    { tipo: 'linha', de: ['0', '-P'], ate: ['L', '0'] },
    { tipo: 'linha', de: ['0', '0'], ate: ['L', '-P'] },
    { tipo: 'circulo', centro: ['L / 2', '-P / 2'], raio: '12' },
  ]);
}

/** Ponto de luz de teto esquemático: máscara circular, círculo, cruz interna e 8 raios externos. */
export function simboloLuminariaTetoEsquematico(): Simbolo2D {
  const cx = 'L / 2';
  const cy = 'P / 2';
  const r = 'min(L, P) * 0.28';
  const d = 'min(L, P) * 0.20';
  const primitivos: Primitivo2D[] = [
    mascaraCirculo(cx, cy, r, r, false),
    { tipo: 'circulo', centro: [cx, cy], raio: r },
    { tipo: 'linha', de: [`${cx} - ${d}`, `${cy} - ${d}`], ate: [`${cx} + ${d}`, `${cy} + ${d}`] },
    { tipo: 'linha', de: [`${cx} - ${d}`, `${cy} + ${d}`], ate: [`${cx} + ${d}`, `${cy} - ${d}`] },
  ];
  for (let k = 0; k < 8; k++) {
    const a = (Math.PI / 4) * k;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    primitivos.push({
      tipo: 'linha',
      de: [`${cx} + (min(L, P) * 0.33) * ${c}`, `${cy} + (min(L, P) * 0.33) * ${s}`],
      ate: [`${cx} + (min(L, P) * 0.48) * ${c}`, `${cy} + (min(L, P) * 0.48) * ${s}`],
    });
  }
  return simboloEletricoPlanta('Ponto de luz no teto (planta)', primitivos);
}
