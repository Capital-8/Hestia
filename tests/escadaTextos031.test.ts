/** Nos cortes e na planta da escada: nenhum texto sobre texto ou barra e nenhuma chamada cruzando texto ou chamada. */
import { describe, expect, it } from 'vitest';
import { detalharEscada } from '../packages/render/src/detalhamento/escada.ts';
import { CASOS_05_A_11, CASOS_14_E_15 } from './escada/casos.ts';
import { apoios, escadaPelaFerramenta, retaComPatamar, salvarEReabrir, type Obra } from './escada/projetos.ts';
import { problemasDeTexto } from './escada/textos.ts';

const ambas = { laje: true, viga: true };
const rasa = { ...ambas, alturaViga: 0.4 };
const CASOS: [string, () => Obra][] = [
  ['01-reta-laje', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), { laje: true }, { laje: true })],
  ['02-reta-viga', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), rasa, rasa)],
  ['03-reta-patamar-laje', () => apoios(retaComPatamar(), { laje: true }, { laje: true })],
  ['04-reta-patamar-viga', () => apoios(retaComPatamar(), ambas, ambas)],
  ...CASOS_05_A_11,
  ...CASOS_14_E_15,
];

describe('textos e chamadas da escada em lugar livre', () => {
  it.each(CASOS)('%s', (_nome, criar) => {
    const o = criar();
    const { projeto } = salvarEReabrir(o.store.project);
    const achados = detalharEscada(projeto, o.stairId, { lang: 'pt', perfil: 'cor' }).desenhos.filter((d) => d.tipo === 'corte' || d.tipo === 'planta').flatMap((d) => problemasDeTexto(d).map((p) => `${d.id}: ${p}`));
    expect(achados.join('\n')).toBe('');
  });
});
