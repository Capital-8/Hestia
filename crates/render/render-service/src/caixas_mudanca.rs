//! Onde a geometria mudou entre duas cenas: a composição não confia na luz guardada dentro dessas caixas.

/// Caixa alinhada aos eixos: `(mínimo, máximo)` em metros.
pub type Caixa = ([f32; 3], [f32; 3]);

/// Um triângulo resumido: chave dos nove números e a caixa dele.
#[derive(Debug, Clone, Copy)]
pub struct Triangulo {
    chave: u64,
    caixa: Caixa,
}

/// Resumo dos triângulos, ordenado pela chave. A ordem na cena não importa.
#[must_use]
pub fn resumo(posicoes: &[[f32; 3]], indices: &[u32]) -> Vec<Triangulo> {
    let mut saida: Vec<Triangulo> = indices
        .chunks_exact(3)
        .filter_map(|tri| {
            let mut chave = 0xcbf2_9ce4_8422_2325_u64;
            let mut caixa = ([f32::MAX; 3], [f32::MIN; 3]);
            for &i in tri {
                let p = posicoes.get(i as usize)?;
                for (eixo, valor) in p.iter().enumerate() {
                    chave = (chave ^ u64::from(valor.to_bits())).wrapping_mul(0x0000_0100_0000_01b3);
                    caixa.0[eixo] = caixa.0[eixo].min(*valor);
                    caixa.1[eixo] = caixa.1[eixo].max(*valor);
                }
            }
            Some(Triangulo { chave, caixa })
        })
        .collect();
    saida.sort_unstable_by_key(|t| t.chave);
    saida
}

/// Caixa do que saiu e caixa do que entrou (nessa ordem); ausentes quando não há triângulo nessa condição.
#[must_use]
pub fn diferenca(antes: &[Triangulo], depois: &[Triangulo]) -> [Option<Caixa>; 2] {
    let fora_de = |a: &[Triangulo], b: &[Triangulo]| {
        a.iter()
            .filter(|t| b.binary_search_by_key(&t.chave, |o| o.chave).is_err())
            .fold(None, |soma, t| Some(uniao(soma, t.caixa)))
    };
    [fora_de(antes, depois), fora_de(depois, antes)]
}

/// Menor caixa que contém as duas.
#[must_use]
pub fn uniao(a: Option<Caixa>, b: Caixa) -> Caixa {
    a.map_or(b, |a| {
        (
            std::array::from_fn(|i| a.0[i].min(b.0[i])),
            std::array::from_fn(|i| a.1[i].max(b.1[i])),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mover_um_triangulo_da_a_caixa_de_onde_saiu_e_de_onde_entrou() {
        let fixo = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
        let antes: Vec<[f32; 3]> = fixo.iter().copied().chain([[3.0, 0.0, 0.0], [4.0, 0.0, 0.0], [3.0, 1.0, 1.0]]).collect();
        let depois: Vec<[f32; 3]> = [[6.0, 0.0, 0.0], [7.0, 0.0, 0.0], [6.0, 1.0, 1.0]].into_iter().chain(fixo).collect();
        let indices: Vec<u32> = (0..6).collect();
        let [saiu, entrou] = diferenca(&resumo(&antes, &indices), &resumo(&depois, &indices));
        assert_eq!(saiu, Some(([3.0, 0.0, 0.0], [4.0, 1.0, 1.0])));
        assert_eq!(entrou, Some(([6.0, 0.0, 0.0], [7.0, 1.0, 1.0])));
        assert_eq!(diferenca(&resumo(&antes, &indices), &resumo(&antes, &indices)), [None, None]);
    }
}
