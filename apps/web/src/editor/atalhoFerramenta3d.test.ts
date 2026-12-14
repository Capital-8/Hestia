import { beforeEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall } from '@hestia/model';
import { editor } from './controller.ts';
import { casador, trocarPerfil } from './shortcutConfig.ts';
import { useUi } from './state.ts';

/*
 * Atalhos de ferramenta (letras e sequências de 2 letras dos perfis) valem na vista 3D como na planta. A câmera do 3D é só mouse,
 * então as letras não colidem; Esc continua cancelando e os atalhos de visibilidade (HH, HR, RH, EH...) seguem valendo.
 */

const tecla = (key: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...extra }) as unknown as KeyboardEvent;

function preparar(view: '3d' | 'plan', perfil: 'revit' | 'simples' = 'revit'): void {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'A', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  editor.load(s.project, 'teste.hestia.json');
  trocarPerfil(perfil);
  casador.limpar();
  useUi.setState({ view, planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: [], tool: 'select', typed: '', prompt: null, dialog: null, dialogArg: null, viewTemp: {} });
}

const digitar = (...keys: string[]): void => { for (const k of keys) editor.key(tecla(k)); };

describe('atalhos de ferramenta com a vista 3D ativa', () => {
  beforeEach(() => preparar('3d'));

  it('WA ativa a Parede no 3D (perfil de sequências), como na planta', () => {
    digitar('W', 'A');
    expect(useUi.getState().tool).toBe('wall');
  });

  it('o mesmo atalho dá a mesma ferramenta na planta e no 3D', () => {
    for (const [seq, ferramenta] of [['W', 'A'], ['D', 'R'], ['W', 'N'], ['C', 'L'], ['B', 'M'], ['E', 'S']] as const) {
      preparar('plan');
      digitar(seq, ferramenta);
      const naPlanta = useUi.getState().tool;
      preparar('3d');
      digitar(seq, ferramenta);
      expect(useUi.getState().tool).toBe(naPlanta);
      expect(naPlanta).not.toBe('select');
    }
  });

  it('sequência que começa com a letra de um atalho de visibilidade (R, H, E) ainda ativa a ferramenta: RA = Rampa, RM = Ambiente, EL = Cota de nível', () => {
    digitar('R', 'A');
    expect(useUi.getState().tool).toBe('ramp');
    preparar('3d');
    digitar('R', 'M');
    expect(useUi.getState().tool).toBe('room');
    preparar('3d');
    digitar('E', 'L');
    expect(useUi.getState().tool).toBe('spotElevation');
  });

  it('os atalhos de visibilidade continuam valendo no 3D (HH oculta temporariamente a seleção)', () => {
    useUi.setState({ selection: ['A'] });
    digitar('H', 'H');
    expect(useUi.getState().viewTemp['3d']?.hidden?.elements).toEqual(['A']);
    expect(useUi.getState().tool).toBe('select');
  });

  it('perfil simples: uma letra ativa a ferramenta no 3D', () => {
    preparar('3d', 'simples');
    digitar('W');
    expect(useUi.getState().tool).toBe('wall');
  });

  it('Esc cancela a sequência em andamento e o 3D segue sem trocar de ferramenta', () => {
    digitar('W');
    digitar('Escape');
    digitar('A');
    expect(useUi.getState().tool).toBe('select');
  });

  it('Esc com a ferramenta ativa no 3D volta à Selecionar', () => {
    digitar('W', 'A');
    expect(useUi.getState().tool).toBe('wall');
    digitar('Escape');
    expect(useUi.getState().tool).toBe('select');
  });

  it('com valor digitado no campo numérico, a letra não troca de ferramenta; Ctrl/Alt não ativam atalhos', () => {
    useUi.setState({ typed: '12' });
    digitar('W', 'A');
    expect(useUi.getState().tool).toBe('select');
    useUi.setState({ typed: '' });
    editor.key(tecla('W', { altKey: true }));
    editor.key(tecla('A', { altKey: true }));
    expect(useUi.getState().tool).toBe('select');
  });

  it('teclas de navegação (setas, PageUp/PageDown, Tab) não ativam ferramenta nem quebram o 3D', () => {
    for (const k of ['ArrowUp', 'ArrowLeft', 'PageUp', 'PageDown', 'Tab']) editor.key(tecla(k));
    expect(useUi.getState().tool).toBe('select');
  });
});
