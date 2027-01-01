import { writeFileSync } from 'node:fs';
import { malhaEdredom } from './roupaDeCama.mts';
const W: Array<[string, number]> = [['S', 0.88], ['C', 1.38], ['K', 1.76]];
const f4 = (v: number[]) => v.map((x) => Number(x.toFixed(4)));
const junta = (g: (w: number) => any) => { const ms = W.map(([s, w]) => [s, g(w)] as const); return { faces: ms[0]![1].faces, vertices: Object.fromEntries(ms.map(([s, m]) => [s, f4(m.vertices)])) }; };
// colchao a 24 mm da borda do quadro; edredom rente ao quadro, dobra 12 mm
const dados = {
  edredom: junta((w) => malhaEdredom({ largura: w, comprimento: 1.40, queda: 0.212, espessura: 0.009, raio: 0.055, dobra: 0.012, caiNoPe: true })),
  virado: junta((w) => malhaEdredom({ largura: w + 0.01, comprimento: 0.262, queda: 0.18, espessura: 0.004, raio: 0.06, dobra: 0.012, caiNoPe: false, inicio: 1.15 })),
};
const s = JSON.stringify(dados); writeFileSync('/tmp/oficina/obra/packages/model/src/familia/biblioteca/malhas/roupaDeCama.json', s + '\n');
console.log(s.length, dados.edredom.faces.length, dados.virado.faces.length, dados.edredom.vertices.C.length / 3);
