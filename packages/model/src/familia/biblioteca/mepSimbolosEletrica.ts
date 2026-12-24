import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';

/*
 * Símbolos 2D convencionais de projeto elétrico para planta baixa (substituiGeometria: true).
 * Convenção dos dispositivos de parede: a face traseira junto à parede fica em `y = P` e a projeção para o ambiente
 * avança em `-Y`; o centro horizontal fica em `L / 2`.
 */

function mascaraCirculo(cx: string, cy: string, rExpr: string, borda: boolean): Primitivo2D {
  const pts: [string, string][] = [];
  for (let i = 0; i < 16; i++) {
    const a = (2 * Math.PI * i) / 16;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    pts.push([`(${cx}) + (${rExpr}) * ${c}`, `(${cy}) + (${rExpr}) * ${s}`]);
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

/** Barra de encosto na parede (`y = P`) e haste entrando no ambiente até `y = P - haste`. */
function encostoParede(cx: string, larguraBarra: number, haste: number): Primitivo2D[] {
  const meia = Math.round(larguraBarra / 2);
  return [
    { tipo: 'linha', de: [`${cx} - ${meia}`, 'P'], ate: [`${cx} + ${meia}`, 'P'] },
    { tipo: 'linha', de: [cx, 'P'], ate: [cx, `P - ${haste}`] },
  ];
}

/** Triângulo esquemático de tomada na ponta da haste, opcionalmente hachurado por dentro (uso específico). */
function trianguloTomada(cx: string, yBase: number, largura: number, altura: number, hachurado: boolean): Primitivo2D[] {
  const meia = Math.round(largura / 2);
  const yPonta = yBase - altura;
  const pts: [string, string][] = [
    [`${cx} - ${meia}`, `P - ${Math.abs(yBase)}`],
    [`${cx} + ${meia}`, `P - ${Math.abs(yBase)}`],
    [cx, `P - ${Math.abs(yPonta)}`],
  ];
  const out: Primitivo2D[] = [{ tipo: 'mascara', pontos: pts, borda: true }];
  if (hachurado) {
    for (let k = 1; k <= 6; k++) {
      const t = k / 7;
      const dy = Math.round(Math.abs(yBase) + altura * t);
      const hw = Math.round(meia * (1 - t));
      if (hw < 4) continue;
      out.push({ tipo: 'linha', de: [`${cx} - ${hw}`, `P - ${dy}`], ate: [`${cx} + ${hw}`, `P - ${dy}`] });
    }
  }
  return out;
}

/** Símbolo esquemático de tomada simples (triângulo aberto) ou de uso específico (triângulo hachurado). */
export function simboloTomadaEsquematico(modo: 'simples' | 'especifica' = 'simples'): Simbolo2D {
  const nome = modo === 'especifica' ? 'Tomada de uso específico (planta)' : 'Tomada (planta)';
  return simboloEletricoPlanta(nome, [
    ...encostoParede('L / 2', 70, 45),
    ...trianguloTomada('L / 2', -45, 140, 125, modo === 'especifica'),
  ]);
}

/** Símbolo esquemático de tomada dupla: dois triângulos adjacentes ligados ao ponto na parede. */
export function simboloTomadaDuplaEsquematico(): Simbolo2D {
  return simboloEletricoPlanta('Tomada dupla (planta)', [
    { tipo: 'linha', de: ['L / 2 - 110', 'P'], ate: ['L / 2 + 110', 'P'] },
    { tipo: 'linha', de: ['L / 2 - 58', 'P'], ate: ['L / 2 - 58', 'P - 40'] },
    { tipo: 'linha', de: ['L / 2 + 58', 'P'], ate: ['L / 2 + 58', 'P - 40'] },
    ...trianguloTomada('(L / 2 - 58)', -40, 100, 115, false),
    ...trianguloTomada('(L / 2 + 58)', -40, 100, 115, false),
  ]);
}

/** Símbolo esquemático de interruptor simples ou paralelo (meio-círculo hachurado + duplo traço na alavanca). */
export function simboloInterruptorEsquematico(modo: 'simples' | 'paralelo' = 'simples'): Simbolo2D {
  const cy = 'P - 90';
  const r = 52;
  const primitivos: Primitivo2D[] = [
    ...encostoParede('L / 2', 66, 38),
    mascaraCirculo('L / 2', cy, String(r), false),
    { tipo: 'circulo', centro: ['L / 2', cy], raio: String(r) },
  ];
  if (modo === 'paralelo') {
    for (const dx of [-42, -32, -22, -12, -4]) {
      const chord = Math.round(Math.sqrt(Math.max(0, r * r - dx * dx)) * 0.94);
      primitivos.push({
        tipo: 'linha',
        de: [`L / 2 + (${dx})`, `${cy} - ${chord}`],
        ate: [`L / 2 + (${dx})`, `${cy} + ${chord}`],
      });
    }
  }
  // Haste diagonal de acionamento saindo a 45 graus para a sala com palheta na extremidade
  const bx = Math.round(r * Math.SQRT1_2);
  const tip = 104;
  primitivos.push(
    { tipo: 'linha', de: [`L / 2 + ${bx}`, `${cy} - ${bx}`], ate: [`L / 2 + ${tip}`, `${cy} - ${tip}`] },
    { tipo: 'linha', de: [`L / 2 + ${tip - 14}`, `${cy} - ${tip + 14}`], ate: [`L / 2 + ${tip + 14}`, `${cy} - ${tip - 14}`] },
  );
  if (modo === 'paralelo') {
    primitivos.push({
      tipo: 'linha',
      de: [`L / 2 + ${tip - 30}`, `${cy} - ${tip - 2}`],
      ate: [`L / 2 + ${tip - 2}`, `${cy} - ${tip - 30}`],
    });
  }
  return simboloEletricoPlanta(modo === 'paralelo' ? 'Interruptor paralelo (planta)' : 'Interruptor simples (planta)', primitivos);
}

/** Pontos esquemáticos de TV, dados, telefone e sensor de presença na parede (grafismo puro, sem texto pequeno). */
export function simboloPontoComunicacaoEsquematico(tipo: 'tv' | 'dados' | 'telefone' | 'sensor'): Simbolo2D {
  if (tipo === 'tv') {
    return simboloEletricoPlanta('Ponto de TV (planta)', [
      ...encostoParede('L / 2', 70, 35),
      {
        tipo: 'mascara',
        pontos: [['L / 2 - 66', 'P - 35'], ['L / 2 + 66', 'P - 35'], ['L / 2 + 66', 'P - 135'], ['L / 2 - 66', 'P - 135']],
        borda: true,
      },
      { tipo: 'polilinha', pontos: [['L / 2 - 44', 'P - 52'], ['L / 2 + 44', 'P - 52'], ['L / 2 + 44', 'P - 118'], ['L / 2 - 44', 'P - 118']], fechada: true },
      { tipo: 'linha', de: ['L / 2 - 32', 'P - 135'], ate: ['L / 2 - 58', 'P - 175'] },
      { tipo: 'linha', de: ['L / 2 + 32', 'P - 135'], ate: ['L / 2 + 58', 'P - 175'] },
    ]);
  }
  if (tipo === 'dados') {
    const meiaBase = 68;
    const alt = 122;
    const hatch: Primitivo2D[] = [];
    for (let k = 1; k <= 4; k++) {
      const dx = Math.round((k / 5) * meiaBase);
      const yLim = Math.round(40 + alt * (1 - k / 5));
      hatch.push({ tipo: 'linha', de: [`L / 2 + ${dx}`, 'P - 40'], ate: [`L / 2 + ${dx}`, `P - ${yLim}`] });
    }
    return simboloEletricoPlanta('Ponto de dados (planta)', [
      ...encostoParede('L / 2', 70, 40),
      ...trianguloTomada('L / 2', -40, meiaBase * 2, alt, false),
      { tipo: 'linha', de: ['L / 2', 'P - 40'], ate: ['L / 2', `P - ${40 + alt}`] },
      ...hatch,
    ]);
  }
  if (tipo === 'telefone') {
    return simboloEletricoPlanta('Ponto de telefone (planta)', [
      ...encostoParede('L / 2', 70, 40),
      {
        tipo: 'mascara',
        pontos: [['L / 2', 'P - 40'], ['L / 2 + 70', 'P - 160'], ['L / 2 - 70', 'P - 160']],
        borda: true,
      },
      { tipo: 'linha', de: ['L / 2 - 48', 'P - 122'], ate: ['L / 2 + 48', 'P - 122'] },
      { tipo: 'circulo', centro: ['L / 2', 'P - 94'], raio: '14' },
    ]);
  }
  // Sensor de presença de parede: semicírculo com núcleo central e dois arcos concêntricos de detecção
  return simboloEletricoPlanta('Sensor de presença (planta)', [
    ...encostoParede('L / 2', 90, 0),
    {
      tipo: 'mascara',
      pontos: [['L / 2 - 58', 'P'], ['L / 2 + 58', 'P'], ['L / 2 + 48', 'P - 46'], ['L / 2', 'P - 66'], ['L / 2 - 48', 'P - 46']],
      borda: true,
    },
    { tipo: 'circulo', centro: ['L / 2', 'P - 26'], raio: '14' },
    { tipo: 'arco', centro: ['L / 2', 'P'], raio: '95', deGraus: '205', ateGraus: '335', tracejado: true },
    { tipo: 'arco', centro: ['L / 2', 'P'], raio: '132', deGraus: '210', ateGraus: '330', tracejado: true },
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
    // Octógono inscrito na caixa L × P (largura × profundidade), como as demais caixas em planta; o recorte das quinas
    // acompanha a profundidade P (antes o círculo usava L nos dois eixos e estourava a caixa quando P era menor que L).
    const corte = 'min(L, P) * 0.15';
    const pts: [string, string][] = [
      [corte, '0'], ['L - ' + corte, '0'], ['L', corte], ['L', 'P - ' + corte],
      ['L - ' + corte, 'P'], [corte, 'P'], ['0', 'P - ' + corte], ['0', corte],
    ];
    const r = 'min(L, P) * 0.28';
    return simboloEletricoPlanta('Caixa octogonal (planta)', [
      { tipo: 'mascara', pontos: pts, borda: true },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: r },
      { tipo: 'linha', de: [`L / 2 - ${r}`, `P / 2 - ${r}`], ate: [`L / 2 + ${r}`, `P / 2 + ${r}`] },
      { tipo: 'linha', de: [`L / 2 - ${r}`, `P / 2 + ${r}`], ate: [`L / 2 + ${r}`, `P / 2 - ${r}`] },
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
    mascaraCirculo(cx, cy, r, false),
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
