import { describe, expect, it } from 'vitest';
import { validarFamilia } from '../validar.ts';
import { RECARGA_PORTARIA } from './entradaRecargaPortaria.ts';

/* Carregador de carro elétrico, videoporteiro e câmera: dados das famílias. A geometria é conferida no motor, em `entradaRecargaPortaria.test.ts`. */

describe('recarga, portaria e vigilância: dados das famílias', () => {
  it('são quatro famílias elétricas de parede, só de corpos, sem peça de marcenaria', () => {
    expect(RECARGA_PORTARIA.map((f) => f.id)).toEqual(['fam_carregador_veicular', 'fam_videoporteiro_externo', 'fam_videoporteiro_interno', 'fam_camera_seguranca']);
    for (const f of RECARGA_PORTARIA) {
      expect(f.disciplina).toBe('eletrico');
      expect(f.categoria).toBe('dispositivo_eletrico');
      expect(f.hospedagem).toBe('parede');
      expect(f.pecas).toEqual([]);
      expect(f.tipos.length).toBeGreaterThanOrEqual(1);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    }
  });

  it('todas têm força, dados e eletroduto; o carregador entrega ao veículo e o módulo externo comanda a fechadura', () => {
    for (const f of RECARGA_PORTARIA) {
      const dominios = new Set((f.ligacoes ?? []).map((l) => l.dominio));
      for (const d of ['eletrica_forca', 'eletrica_dados', 'eletroduto'] as const) expect(dominios.has(d), `${f.id}: ${d}`).toBe(true);
    }
    const saidas = (id: string): string[] => (RECARGA_PORTARIA.find((f) => f.id === id)?.ligacoes ?? []).filter((l) => l.fluxo === 'saida').map((l) => l.id);
    expect(saidas('fam_carregador_veicular')).toEqual(['saida_veiculo']);
    expect(saidas('fam_videoporteiro_externo')).toEqual(['fechadura']);
  });
});
