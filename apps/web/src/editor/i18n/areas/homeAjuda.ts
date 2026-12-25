/**
 * Textos da faixa "Ajude o Hestia" e das janelas de relato de erro e de correção.
 * Sete idiomas; a paridade com o PT é garantida pelo tipo do dicionário em `i18n.ts`.
 */
export const PT_HOME_AJUDA = {
  home_ajuda_regiao: 'Ajuda do Hestia',
  home_ajuda_faixa_titulo: 'O Hestia é feito em conjunto.',
  home_ajuda_faixa_texto: 'Achou um erro ou quer melhorar algo?',
  home_ajuda_relatar_erro: 'Relatar erro',
  home_ajuda_corrigir_enviar: 'Corrigir e enviar',
  home_ajuda_relatar_titulo: 'Relatar um erro',
  home_ajuda_relatar_oque: 'O que aconteceu?',
  home_ajuda_relatar_como: 'Como repetir',
  home_ajuda_relatar_vai: 'Vai junto',
  home_ajuda_relatar_nao_vai: 'Não vai',
  home_ajuda_relatar_nao_vai_valor: 'Seu projeto, nomes e arquivos',
  home_ajuda_relatar_rodape: 'Abre o formulário público já preenchido.\nVocê revisa e envia com sua conta gratuita.',
  home_ajuda_continuar_navegador: 'Continuar no navegador',
  home_ajuda_obrigatorio: 'Escreva o que aconteceu.',
  home_ajuda_relatar_cortado: 'O texto ficou longo demais para o endereço; o formulário abre com o texto cortado.',
  home_ajuda_copiar_completo: 'Copiar texto completo',
  home_ajuda_relatar_falha: 'Não foi possível abrir o navegador. Copie o texto e abra o formulário você mesmo.',
  home_ajuda_copiado: 'Copiado',
  home_ajuda_copia_falhou: 'Não foi possível copiar. Selecione o texto e copie manualmente.',
  home_ajuda_corrigir_titulo: 'Corrigir e enviar',
  home_ajuda_corrigir_intro: 'Seu assistente de IA faz a correção no seu computador e prepara o envio.',
  home_ajuda_passo1_titulo: 'Copie as instruções',
  home_ajuda_passo1_texto: 'Cole no assistente e descreva o problema.',
  home_ajuda_passo2_titulo: 'Confira o resultado',
  home_ajuda_passo2_texto: 'Ele roda os testes e mostra as imagens de antes e depois.',
  home_ajuda_passo3_titulo: 'Envie para avaliação',
  home_ajuda_passo3_texto: 'Um problema por envio. Mudança grande, combine antes.',
  home_ajuda_corrigir_aviso: 'Não precisa acompanhar o que os outros estão fazendo. Se for aceita, juntamos sua correção à próxima versão.',
  home_ajuda_corrigir_rodape: 'Todo envio é avaliado antes de entrar.',
  home_ajuda_ver_guia: 'Ver guia completo',
  home_ajuda_copiar_instrucoes: 'Copiar instruções',
  home_ajuda_guia_falha: 'Não foi possível abrir o guia no navegador.',
  home_ajuda_instrucoes:
    'Quero corrigir um problema no Hestia, um programa de código aberto.\n' +
    '1. Baixe o código do repositório oficial em {repo} e leia o guia de contribuição em {guia}.\n' +
    '2. Pergunte qual é o problema e repita o erro antes de mudar algo.\n' +
    '3. Corrija só esse problema e crie um teste que falhe sem a correção.\n' +
    '4. Rode todos os testes. Mostre imagens de antes e depois.\n' +
    '5. Não inclua projetos, nomes de clientes nem senhas.\n' +
    '6. Só envie depois que eu aprovar o resultado.',
} as const;

export const EN_HOME_AJUDA: Record<keyof typeof PT_HOME_AJUDA, string> = {
  home_ajuda_regiao: 'Hestia help',
  home_ajuda_faixa_titulo: 'Hestia is built together.',
  home_ajuda_faixa_texto: 'Found a bug or want to improve something?',
  home_ajuda_relatar_erro: 'Report a bug',
  home_ajuda_corrigir_enviar: 'Fix and send',
  home_ajuda_relatar_titulo: 'Report a bug',
  home_ajuda_relatar_oque: 'What happened?',
  home_ajuda_relatar_como: 'How to reproduce',
  home_ajuda_relatar_vai: 'Goes along',
  home_ajuda_relatar_nao_vai: 'Does not go',
  home_ajuda_relatar_nao_vai_valor: 'Your project, names, and files',
  home_ajuda_relatar_rodape: 'Opens the public form already filled in.\nYou review and submit with your free account.',
  home_ajuda_continuar_navegador: 'Continue in browser',
  home_ajuda_obrigatorio: 'Describe what happened.',
  home_ajuda_relatar_cortado: 'The text was too long for the address; the form opens with the text shortened.',
  home_ajuda_copiar_completo: 'Copy full text',
  home_ajuda_relatar_falha: 'Could not open the browser. Copy the text and open the form yourself.',
  home_ajuda_copiado: 'Copied',
  home_ajuda_copia_falhou: 'Could not copy. Select the text and copy it manually.',
  home_ajuda_corrigir_titulo: 'Fix and send',
  home_ajuda_corrigir_intro: 'Your AI assistant makes the fix on your computer and prepares the submission.',
  home_ajuda_passo1_titulo: 'Copy the instructions',
  home_ajuda_passo1_texto: 'Paste them into the assistant and describe the problem.',
  home_ajuda_passo2_titulo: 'Check the result',
  home_ajuda_passo2_texto: 'It runs the tests and shows before and after images.',
  home_ajuda_passo3_titulo: 'Send for review',
  home_ajuda_passo3_texto: 'One problem per submission. For a big change, check first.',
  home_ajuda_corrigir_aviso: 'You do not need to follow what others are doing. If accepted, we add your fix to the next version.',
  home_ajuda_corrigir_rodape: 'Every submission is reviewed before it goes in.',
  home_ajuda_ver_guia: 'View full guide',
  home_ajuda_copiar_instrucoes: 'Copy instructions',
  home_ajuda_guia_falha: 'Could not open the guide in the browser.',
  home_ajuda_instrucoes:
    'I want to fix a problem in Hestia, an open source program.\n' +
    '1. Download the code from the official repository at {repo} and read the contribution guide at {guia}.\n' +
    '2. Ask what the problem is and reproduce the error before changing anything.\n' +
    '3. Fix only that problem and add a test that fails without the fix.\n' +
    '4. Run all the tests. Show before and after images.\n' +
    '5. Do not include projects, client names or passwords.\n' +
    '6. Only submit after I approve the result.',
};

export const ES_HOME_AJUDA: Record<keyof typeof PT_HOME_AJUDA, string> = {
  home_ajuda_regiao: 'Ayuda de Hestia',
  home_ajuda_faixa_titulo: 'Hestia se construye en conjunto.',
  home_ajuda_faixa_texto: '¿Encontraste un error o quieres mejorar algo?',
  home_ajuda_relatar_erro: 'Informar error',
  home_ajuda_corrigir_enviar: 'Corregir y enviar',
  home_ajuda_relatar_titulo: 'Informar un error',
  home_ajuda_relatar_oque: '¿Qué ocurrió?',
  home_ajuda_relatar_como: 'Cómo reproducirlo',
  home_ajuda_relatar_vai: 'Se incluye',
  home_ajuda_relatar_nao_vai: 'No se incluye',
  home_ajuda_relatar_nao_vai_valor: 'Tu proyecto, nombres y archivos',
  home_ajuda_relatar_rodape: 'Abre el formulario público ya completado.\nRevisas y envías con tu cuenta gratuita.',
  home_ajuda_continuar_navegador: 'Continuar en el navegador',
  home_ajuda_obrigatorio: 'Escribe qué ocurrió.',
  home_ajuda_relatar_cortado: 'El texto es demasiado largo para la dirección; el formulario se abre con el texto recortado.',
  home_ajuda_copiar_completo: 'Copiar todo el texto',
  home_ajuda_relatar_falha: 'No se pudo abrir el navegador. Copia el texto y abre el formulario tú mismo.',
  home_ajuda_copiado: 'Copiado',
  home_ajuda_copia_falhou: 'No se pudo copiar. Selecciona el texto y cópialo manualmente.',
  home_ajuda_corrigir_titulo: 'Corregir y enviar',
  home_ajuda_corrigir_intro: 'Tu asistente de IA hace la corrección en tu ordenador y prepara el envío.',
  home_ajuda_passo1_titulo: 'Copia las instrucciones',
  home_ajuda_passo1_texto: 'Pégalas en el asistente y describe el problema.',
  home_ajuda_passo2_titulo: 'Revisa el resultado',
  home_ajuda_passo2_texto: 'Ejecuta las pruebas y muestra imágenes de antes y después.',
  home_ajuda_passo3_titulo: 'Envía para evaluación',
  home_ajuda_passo3_texto: 'Un problema por envío. Si el cambio es grande, consúltalo antes.',
  home_ajuda_corrigir_aviso: 'No hace falta seguir lo que hacen los demás. Si se acepta, añadimos tu corrección a la próxima versión.',
  home_ajuda_corrigir_rodape: 'Todo envío se evalúa antes de entrar.',
  home_ajuda_ver_guia: 'Ver guía completa',
  home_ajuda_copiar_instrucoes: 'Copiar instrucciones',
  home_ajuda_guia_falha: 'No se pudo abrir la guía en el navegador.',
  home_ajuda_instrucoes:
    'Quiero corregir un problema en Hestia, un programa de código abierto.\n' +
    '1. Descarga el código del repositorio oficial en {repo} y lee la guía de contribución en {guia}.\n' +
    '2. Pregunta cuál es el problema y reproduce el error antes de cambiar algo.\n' +
    '3. Corrige solo ese problema y crea una prueba que falle sin la corrección.\n' +
    '4. Ejecuta todas las pruebas. Muestra imágenes de antes y después.\n' +
    '5. No incluyas proyectos, nombres de clientes ni contraseñas.\n' +
    '6. Solo envía después de que yo apruebe el resultado.',
};

export const DE_HOME_AJUDA: Record<keyof typeof PT_HOME_AJUDA, string> = {
  home_ajuda_regiao: 'Hestia-Hilfe',
  home_ajuda_faixa_titulo: 'Hestia entsteht gemeinsam.',
  home_ajuda_faixa_texto: 'Fehler gefunden oder etwas verbessern?',
  home_ajuda_relatar_erro: 'Fehler melden',
  home_ajuda_corrigir_enviar: 'Beheben und senden',
  home_ajuda_relatar_titulo: 'Fehler melden',
  home_ajuda_relatar_oque: 'Was ist passiert?',
  home_ajuda_relatar_como: 'Wie reproduzieren',
  home_ajuda_relatar_vai: 'Geht mit',
  home_ajuda_relatar_nao_vai: 'Geht nicht mit',
  home_ajuda_relatar_nao_vai_valor: 'Ihr Projekt, Namen und Dateien',
  home_ajuda_relatar_rodape: 'Öffnet das öffentliche Formular bereits ausgefüllt.\nSie prüfen und senden mit Ihrem kostenlosen Konto.',
  home_ajuda_continuar_navegador: 'Im Browser fortsetzen',
  home_ajuda_obrigatorio: 'Beschreiben Sie, was passiert ist.',
  home_ajuda_relatar_cortado: 'Der Text ist zu lang für die Adresse; das Formular öffnet mit gekürztem Text.',
  home_ajuda_copiar_completo: 'Vollständigen Text kopieren',
  home_ajuda_relatar_falha: 'Der Browser konnte nicht geöffnet werden. Kopieren Sie den Text und öffnen Sie das Formular selbst.',
  home_ajuda_copiado: 'Kopiert',
  home_ajuda_copia_falhou: 'Kopieren fehlgeschlagen. Markieren Sie den Text und kopieren Sie ihn manuell.',
  home_ajuda_corrigir_titulo: 'Beheben und senden',
  home_ajuda_corrigir_intro: 'Ihr KI-Assistent behebt das Problem auf Ihrem Computer und bereitet das Senden vor.',
  home_ajuda_passo1_titulo: 'Anweisungen kopieren',
  home_ajuda_passo1_texto: 'Fügen Sie sie in den Assistenten ein und beschreiben Sie das Problem.',
  home_ajuda_passo2_titulo: 'Ergebnis prüfen',
  home_ajuda_passo2_texto: 'Er führt die Tests aus und zeigt Bilder vorher und nachher.',
  home_ajuda_passo3_titulo: 'Zur Prüfung senden',
  home_ajuda_passo3_texto: 'Ein Problem pro Einsendung. Bei großen Änderungen vorher absprechen.',
  home_ajuda_corrigir_aviso: 'Sie müssen nicht verfolgen, was andere tun. Wird sie angenommen, kommt Ihre Korrektur in die nächste Version.',
  home_ajuda_corrigir_rodape: 'Jede Einsendung wird vor dem Aufnehmen geprüft.',
  home_ajuda_ver_guia: 'Vollständigen Leitfaden ansehen',
  home_ajuda_copiar_instrucoes: 'Anweisungen kopieren',
  home_ajuda_guia_falha: 'Der Leitfaden konnte im Browser nicht geöffnet werden.',
  home_ajuda_instrucoes:
    'Ich möchte ein Problem in Hestia beheben, einem Open-Source-Programm.\n' +
    '1. Lade den Code aus dem offiziellen Repository unter {repo} herunter und lies den Beitragsleitfaden unter {guia}.\n' +
    '2. Frage, worum es beim Problem geht, und reproduziere den Fehler, bevor du etwas änderst.\n' +
    '3. Behebe nur dieses Problem und erstelle einen Test, der ohne die Korrektur fehlschlägt.\n' +
    '4. Führe alle Tests aus. Zeige Bilder vom Zustand davor und danach.\n' +
    '5. Füge keine Projekte, Kundennamen oder Passwörter hinzu.\n' +
    '6. Sende erst, nachdem ich das Ergebnis freigegeben habe.',
};

export const FR_HOME_AJUDA: Record<keyof typeof PT_HOME_AJUDA, string> = {
  home_ajuda_regiao: 'Aide Hestia',
  home_ajuda_faixa_titulo: 'Hestia se construit ensemble.',
  home_ajuda_faixa_texto: 'Vous avez trouvé un bug ou voulez améliorer quelque chose ?',
  home_ajuda_relatar_erro: 'Signaler un bug',
  home_ajuda_corrigir_enviar: 'Corriger et envoyer',
  home_ajuda_relatar_titulo: 'Signaler un bug',
  home_ajuda_relatar_oque: 'Que s’est-il passé ?',
  home_ajuda_relatar_como: 'Comment reproduire',
  home_ajuda_relatar_vai: 'Envoyé avec',
  home_ajuda_relatar_nao_vai: 'Non envoyé',
  home_ajuda_relatar_nao_vai_valor: 'Votre projet, noms et fichiers',
  home_ajuda_relatar_rodape: 'Ouvre le formulaire public déjà rempli.\nVous vérifiez et envoyez avec votre compte gratuit.',
  home_ajuda_continuar_navegador: 'Continuer dans le navigateur',
  home_ajuda_obrigatorio: 'Décrivez ce qui s’est passé.',
  home_ajuda_relatar_cortado: 'Le texte est trop long pour l’adresse ; le formulaire s’ouvre avec le texte raccourci.',
  home_ajuda_copiar_completo: 'Copier le texte complet',
  home_ajuda_relatar_falha: 'Impossible d’ouvrir le navigateur. Copiez le texte et ouvrez le formulaire vous-même.',
  home_ajuda_copiado: 'Copié',
  home_ajuda_copia_falhou: 'La copie a échoué. Sélectionnez le texte et copiez-le manuellement.',
  home_ajuda_corrigir_titulo: 'Corriger et envoyer',
  home_ajuda_corrigir_intro: 'Votre assistant d’IA effectue la correction sur votre ordinateur et prépare l’envoi.',
  home_ajuda_passo1_titulo: 'Copiez les instructions',
  home_ajuda_passo1_texto: 'Collez-les dans l’assistant et décrivez le problème.',
  home_ajuda_passo2_titulo: 'Vérifiez le résultat',
  home_ajuda_passo2_texto: 'Il lance les tests et montre des images avant et après.',
  home_ajuda_passo3_titulo: 'Envoyez pour évaluation',
  home_ajuda_passo3_texto: 'Un problème par envoi. Pour un changement important, demandez avant.',
  home_ajuda_corrigir_aviso: 'Pas besoin de suivre ce que font les autres. Si elle est acceptée, nous ajoutons votre correction à la prochaine version.',
  home_ajuda_corrigir_rodape: 'Chaque envoi est évalué avant d’entrer.',
  home_ajuda_ver_guia: 'Voir le guide complet',
  home_ajuda_copiar_instrucoes: 'Copier les instructions',
  home_ajuda_guia_falha: 'Impossible d’ouvrir le guide dans le navigateur.',
  home_ajuda_instrucoes:
    'Je veux corriger un problème dans Hestia, un programme libre.\n' +
    '1. Télécharge le code du dépôt officiel sur {repo} et lis le guide de contribution sur {guia}.\n' +
    '2. Demande quel est le problème et reproduis l’erreur avant de modifier quoi que ce soit.\n' +
    '3. Corrige uniquement ce problème et crée un test qui échoue sans la correction.\n' +
    '4. Lance tous les tests. Montre des images avant et après.\n' +
    '5. N’inclus ni projets, ni noms de clients, ni mots de passe.\n' +
    '6. N’envoie qu’après mon accord sur le résultat.',
};

export const IT_HOME_AJUDA: Record<keyof typeof PT_HOME_AJUDA, string> = {
  home_ajuda_regiao: 'Aiuto di Hestia',
  home_ajuda_faixa_titulo: 'Hestia è fatto insieme.',
  home_ajuda_faixa_texto: 'Hai trovato un errore o vuoi migliorare qualcosa?',
  home_ajuda_relatar_erro: 'Segnala errore',
  home_ajuda_corrigir_enviar: 'Correggi e invia',
  home_ajuda_relatar_titulo: 'Segnala un errore',
  home_ajuda_relatar_oque: 'Cosa è successo?',
  home_ajuda_relatar_como: 'Come riprodurre',
  home_ajuda_relatar_vai: 'Viaggia con',
  home_ajuda_relatar_nao_vai: 'Non viaggia',
  home_ajuda_relatar_nao_vai_valor: 'Il tuo progetto, nomi e file',
  home_ajuda_relatar_rodape: 'Apre il modulo pubblico già compilato.\nControlli e invii con il tuo account gratuito.',
  home_ajuda_continuar_navegador: 'Continua nel browser',
  home_ajuda_obrigatorio: 'Descrivi cosa è successo.',
  home_ajuda_relatar_cortado: 'Il testo è troppo lungo per l’indirizzo; il modulo si apre con il testo accorciato.',
  home_ajuda_copiar_completo: 'Copia testo completo',
  home_ajuda_relatar_falha: 'Impossibile aprire il browser. Copia il testo e apri il modulo tu stesso.',
  home_ajuda_copiado: 'Copiato',
  home_ajuda_copia_falhou: 'Impossibile copiare. Seleziona il testo e copialo manualmente.',
  home_ajuda_corrigir_titulo: 'Correggi e invia',
  home_ajuda_corrigir_intro: 'Il tuo assistente di IA esegue la correzione sul tuo computer e prepara l’invio.',
  home_ajuda_passo1_titulo: 'Copia le istruzioni',
  home_ajuda_passo1_texto: 'Incollale nell’assistente e descrivi il problema.',
  home_ajuda_passo2_titulo: 'Controlla il risultato',
  home_ajuda_passo2_texto: 'Esegue i test e mostra immagini prima e dopo.',
  home_ajuda_passo3_titulo: 'Invia per la valutazione',
  home_ajuda_passo3_texto: 'Un problema per invio. Per modifiche grandi, accordati prima.',
  home_ajuda_corrigir_aviso: 'Non devi seguire ciò che fanno gli altri. Se viene accettata, aggiungiamo la tua correzione alla prossima versione.',
  home_ajuda_corrigir_rodape: 'Ogni invio viene valutato prima di entrare.',
  home_ajuda_ver_guia: 'Vedi guida completa',
  home_ajuda_copiar_instrucoes: 'Copia istruzioni',
  home_ajuda_guia_falha: 'Impossibile aprire la guida nel browser.',
  home_ajuda_instrucoes:
    'Voglio correggere un problema in Hestia, un programma open source.\n' +
    '1. Scarica il codice dal repository ufficiale su {repo} e leggi la guida ai contributi su {guia}.\n' +
    '2. Chiedi qual è il problema e riproduci l’errore prima di cambiare qualcosa.\n' +
    '3. Correggi solo quel problema e crea un test che fallisca senza la correzione.\n' +
    '4. Esegui tutti i test. Mostra immagini prima e dopo.\n' +
    '5. Non includere progetti, nomi di clienti né password.\n' +
    '6. Invia solo dopo che ho approvato il risultato.',
};

export const PL_HOME_AJUDA: Record<keyof typeof PT_HOME_AJUDA, string> = {
  home_ajuda_regiao: 'Pomoc Hestii',
  home_ajuda_faixa_titulo: 'Hestia powstaje wspólnie.',
  home_ajuda_faixa_texto: 'Znalazłeś błąd albo chcesz coś poprawić?',
  home_ajuda_relatar_erro: 'Zgłoś błąd',
  home_ajuda_corrigir_enviar: 'Popraw i wyślij',
  home_ajuda_relatar_titulo: 'Zgłoś błąd',
  home_ajuda_relatar_oque: 'Co się stało?',
  home_ajuda_relatar_como: 'Jak odtworzyć',
  home_ajuda_relatar_vai: 'Przechodzi dalej',
  home_ajuda_relatar_nao_vai: 'Nie przechodzi',
  home_ajuda_relatar_nao_vai_valor: 'Twój projekt, nazwy i pliki',
  home_ajuda_relatar_rodape: 'Otwiera publiczny formularz już wypełniony.\nSprawdzasz i wysyłasz z darmowym kontem.',
  home_ajuda_continuar_navegador: 'Kontynuuj w przeglądarce',
  home_ajuda_obrigatorio: 'Opisz, co się stało.',
  home_ajuda_relatar_cortado: 'Tekst jest zbyt długi dla adresu; formularz otworzy się ze skróconym tekstem.',
  home_ajuda_copiar_completo: 'Kopiuj pełny tekst',
  home_ajuda_relatar_falha: 'Nie udało się otworzyć przeglądarki. Skopiuj tekst i otwórz formularz samodzielnie.',
  home_ajuda_copiado: 'Skopiowano',
  home_ajuda_copia_falhou: 'Nie udało się skopiować. Zaznacz tekst i skopiuj go ręcznie.',
  home_ajuda_corrigir_titulo: 'Popraw i wyślij',
  home_ajuda_corrigir_intro: 'Twój asystent AI poprawia problem na twoim komputerze i przygotowuje wysyłkę.',
  home_ajuda_passo1_titulo: 'Skopiuj instrukcje',
  home_ajuda_passo1_texto: 'Wklej je do asystenta i opisz problem.',
  home_ajuda_passo2_titulo: 'Sprawdź wynik',
  home_ajuda_passo2_texto: 'Uruchamia testy i pokazuje obrazy przed i po.',
  home_ajuda_passo3_titulo: 'Wyślij do oceny',
  home_ajuda_passo3_texto: 'Jeden problem na zgłoszenie. Przy dużej zmianie uzgodnij to wcześniej.',
  home_ajuda_corrigir_aviso: 'Nie musisz śledzić, co robią inni. Jeśli poprawka zostanie przyjęta, dodamy ją do następnej wersji.',
  home_ajuda_corrigir_rodape: 'Każde zgłoszenie jest oceniane przed dodaniem.',
  home_ajuda_ver_guia: 'Zobacz pełny przewodnik',
  home_ajuda_copiar_instrucoes: 'Kopiuj instrukcje',
  home_ajuda_guia_falha: 'Nie udało się otworzyć przewodnika w przeglądarce.',
  home_ajuda_instrucoes:
    'Chcę poprawić problem w Hestii, programie o otwartym kodzie źródłowym.\n' +
    '1. Pobierz kod z oficjalnego repozytorium pod adresem {repo} i przeczytaj przewodnik dla współtwórców pod adresem {guia}.\n' +
    '2. Zapytaj, na czym polega problem, i odtwórz błąd, zanim cokolwiek zmienisz.\n' +
    '3. Popraw tylko ten problem i dodaj test, który nie przechodzi bez poprawki.\n' +
    '4. Uruchom wszystkie testy. Pokaż obrazy przed i po.\n' +
    '5. Nie dodawaj projektów, nazw klientów ani haseł.\n' +
    '6. Wyślij dopiero po zaakceptowaniu przeze mnie wyniku.',
};
