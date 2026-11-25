//! Oráculo CPU do GI completo (traço em tela + denoise + composição) e o teste de grão da W25d.
//!
//! Usa a referência linha a linha do traço ([`render_raster::gi_trace_cpu`]) e o denoiser em CPU
//! ([`render_post::denoise`]), que são os espelhos dos shaders de produção. A cena é a de validação
//! (parede, piso e degrau); o histórico é um HDR constante (0,5) para isolar o ruído de amostragem.
//!
//! O defeito que a ficha W25d mandou consertar estava no temporal: a rejeição de luma com desvio
//! histórico zero reiniciava o histórico em quase todo quadro e a variância ficava nula, o que
//! desligava também a guia de luma do à-trous. O teste mede a queda da variância espacial do piso
//! entre o quadro 1 e o 16 e a da variância temporal (o “grão”).

#[cfg(test)]
mod tests {
    use render_post::denoise::atrous::{atrous_filter, AtrousGuide};
    use render_post::denoise::{accumulate, variance, GiDenoisePlan, History, TemporalSample};
    use render_raster::gi_trace::{linear_depth, GiPlan, GiUniform};
    use render_raster::gi_trace_cpu::{cena_validacao, render_gi, render_synthetic, synthetic_camera};

    const LADO: u32 = 32;
    const NEAR: f32 = 0.1;
    const QUADROS: u32 = 16;
    /// Piso plano iluminado (linhas 23..31, colunas 11..19), longe da parede e do degrau.
    const PISO: (i32, i32, i32, i32) = (23, 31, 11, 19);
    /// Albedo constante do piso; o composto é `albedo · irradiância`.
    const ALBEDO: f32 = 0.5;

    struct Simulacao {
        primeiro: Vec<f32>,
        ultimo: Vec<f32>,
        series: Vec<Vec<f32>>,
        comprimentos: Vec<f32>,
    }

    fn media_e_variancia(valores: &[f32]) -> (f32, f32) {
        let n = valores.len() as f32;
        let media = valores.iter().sum::<f32>() / n;
        let variancia = valores.iter().map(|v| (v - media) * (v - media)).sum::<f32>() / n;
        (media, variancia)
    }

    /// Roda os 16 quadros da prévia com a câmera parada e devolve o composto de cada pixel.
    fn simula(raios: u32) -> Simulacao {
        let plano = GiPlan::with_rays(raios);
        let cena = render_synthetic(LADO, LADO, NEAR, &cena_validacao());
        // HDR do quadro anterior: constante, para o sinal resolvido ser sempre o mesmo.
        let historico: Vec<[f32; 4]> = vec![[0.5, 0.5, 0.5, 1.0]; (LADO * LADO) as usize];
        let denoise = GiDenoisePlan::high();
        let camera = synthetic_camera(NEAR);
        let base = GiUniform::new(LADO, LADO, &camera, plano, 0);
        let profundidade: Vec<f32> = cena.raw.iter().map(|&raw| linear_depth(&base, raw)).collect();
        let normais: Vec<[f32; 3]> = cena.normals.iter().map(|n| [n[0], n[1], n[2]]).collect();
        let mut historicos: Vec<Option<History>> = vec![None; (LADO * LADO) as usize];
        let mut series: Vec<Vec<f32>> = vec![Vec::new(); (LADO * LADO) as usize];
        let mut primeiro = Vec::new();
        let mut ultimo = Vec::new();
        let mut comprimentos = Vec::new();
        for quadro in 0..QUADROS {
            let uniform = GiUniform::new(LADO, LADO, &camera, plano, quadro);
            let cru = render_gi(&uniform, &cena.raw, &cena.normals, &historico);
            let mut guia_variancia = vec![[0.0_f32; 3]; (LADO * LADO) as usize];
            for i in 0..(LADO * LADO) as usize {
                let amostra = TemporalSample {
                    irradiance: [cru[i][0], cru[i][1], cru[i][2]],
                    // `a` do traço: fração dos raios resolvidos na tela (0 = sem informação).
                    confidence: cru[i][3],
                    depth: profundidade[i],
                    normal: normais[i],
                    material: 1,
                };
                let historico = accumulate(historicos[i].as_ref(), &amostra, &denoise);
                guia_variancia[i] = variance(historico.mean, historico.mean_sq);
                historicos[i] = Some(historico);
            }
            let cor: Vec<[f32; 3]> = historicos.iter().map(|h| h.expect("histórico").mean).collect();
            let guia = AtrousGuide {
                depth: &profundidade,
                normal: &normais,
                variance: &guia_variancia,
            };
            let filtrado = atrous_filter(&cor, &guia, LADO as usize, LADO as usize, &denoise);
            let composto: Vec<f32> = filtrado.iter().map(|cor| cor[0] * ALBEDO).collect();
            for (i, valor) in composto.iter().enumerate() {
                series[i].push(*valor);
            }
            if quadro == 0 {
                primeiro = composto.clone();
            }
            ultimo = composto;
            if quadro == QUADROS - 1 {
                comprimentos = historicos.iter().map(|h| h.expect("histórico").length).collect();
            }
        }
        Simulacao {
            primeiro,
            ultimo,
            series,
            comprimentos,
        }
    }

    fn pixels_do_piso() -> Vec<usize> {
        let (y0, y1, x0, x1) = PISO;
        (y0..y1).flat_map(|y| (x0..x1).map(move |x| (y * LADO as i32 + x) as usize)).collect()
    }

    #[test]
    fn grao_do_piso_cai_dez_vezes_apos_dezesseis_quadros() {
        let simulacao = simula(2);
        let piso = pixels_do_piso();

        // Com a confiança do traço (W26a) só conta o quadro que resolveu ao menos um raio: na cena de
        // 32 × 32 com 2 raios, muitos quadros de um pixel não resolvem nada e o histórico fica parado.
        // Medido 3,61 quadros em média (mínimo observado ~1); o que importa é não reiniciar a cada
        // quadro sem motivo (sem a correção o comprimento ficava em ~1).
        let media_comprimento = simulacao.comprimentos.iter().sum::<f32>() / simulacao.comprimentos.len() as f32;
        assert!(media_comprimento >= 3.0, "comprimento médio do histórico = {media_comprimento}");

        // Variância espacial do piso: quadro 1 (sem acúmulo) contra quadro 16. A ficha W26a exige
        // queda de pelo menos 10× (fator literal).
        let (_media1, variancia1) = media_e_variancia(&piso.iter().map(|&i| simulacao.primeiro[i]).collect::<Vec<_>>());
        let (media16, variancia16) = media_e_variancia(&piso.iter().map(|&i| simulacao.ultimo[i]).collect::<Vec<_>>());
        assert!(variancia1 > 0.0, "o quadro 1 precisa ter ruído: {variancia1}");
        assert!(
            variancia16 * 10.0 <= variancia1,
            "variância espacial caiu de {variancia1} para {variancia16} (exige 10×)"
        );

        // Variância temporal (o grão): média por pixel dos quadros 1..4 contra 13..16. Medido 1110×.
        let mut cedo = 0.0;
        let mut tarde = 0.0;
        for &i in &piso {
            cedo += media_e_variancia(&simulacao.series[i][0..3]).1;
            tarde += media_e_variancia(&simulacao.series[i][12..16]).1;
        }
        cedo /= piso.len() as f32;
        tarde /= piso.len() as f32;
        assert!(cedo > 0.0, "o início precisa ter ruído temporal: {cedo}");
        assert!(tarde * 10.0 <= cedo, "variância temporal caiu de {cedo} para {tarde} (exige 10×)");

        // A média final converge para `ALBEDO × irradiância` = 0,5 × 0,5 = 0,25 (literal). O quadro 1
        // saía abaixo (≈0,087) porque os pixels sem raio resolvido ainda valiam 0 na primeira amostra.
        assert!((media16 - 0.25).abs() <= 0.05, "média final = {media16}");

        // Nenhum pixel do piso passa de 4× a média depois de 16 quadros (sem vagalume).
        let maximo = piso.iter().map(|&i| simulacao.ultimo[i]).fold(f32::NEG_INFINITY, f32::max);
        assert!(maximo <= 4.0 * media16, "máximo do piso = {maximo}, média = {media16}");
    }
}
