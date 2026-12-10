# AMTech AutoMarcador IG

Extensão para Google Chrome (**Manifest V3**) desenvolvida por **AMTech** (`@AMTech.ofc`) para capturar automaticamente listas de perfis do Instagram Web (Seguindo ou Seguidores) e realizar marcações inteligentes nos comentários de publicações e Reels com proteção anti-bloqueio.

## Recursos Principais

- **Captura Automática via Sessão Web:** Detecta automaticamente o `@usuario` logado (ou permite informar manualmente) e captura listas de **Seguindo** ou **Seguidores** sem usar a API oficial da Meta.
- **Trava / Blacklist (Lista de Exclusão):** Remova contas específicas (lojas, perfis verificados, etc.) automaticamente da lista final.
- **Editor Rápido de Lista:** Visualize, pesquise, adicione manualmente, copie ou remova perfis antes de iniciar.
- **Painel Flutuante (HUD Overlay):** Acompanhe em tempo real no canto inferior direito do Instagram o status, barra de progresso, contador de comentários/perfis, cronômetro regressivo e botões de **Pausar/Retomar** e **Parar**.
- **Motor Compatível com React:** Digitação compatível com inputs controlados do Instagram Web (`textarea` e `div[role="textbox"]`) com fallback nativo e clique automático no botão **Publicar**.
- **Anti-Spam e Travas de Segurança:**
  - Agrupamento configurável de `1`, `2`, `3` ou `5` menções por comentário.
  - Prefixo, sufixo e rotação automática de emojis (`🔥`, `🚀`, `👏`, `🙌`, `✨`, `⚡`, `🎯`, `💥`).
  - Intervalo base configurável (mínimo `20s`, padrão `45s`) com variação aleatória (*jitter*) de `-5s` a `+12s`.
  - **Pausa Automática (Cooldown):** Pausa configurável (padrão: `10 min` a cada `10` comentários).
  - **Retomada Inteligente:** Progresso salvo no `chrome.storage.local` para continuar de onde parou ou reiniciar do zero.
  - **Detecção de Bloqueio:** Interrompe imediatamente e alerta no HUD caso surja *"Tente novamente mais tarde"*, *"Action Blocked"* ou avisos equivalentes.

## Estrutura do Projeto

```text
amtech-automarcador-ig/
├── manifest.json     # Configuração Manifest V3
├── popup.html        # Interface principal da extensão (340px)
├── popup.css         # Tema Dark Tech AMTech
├── popup.js          # Controle da UI, filtros e persistência local
├── content.js        # Captura Web, HUD flutuante e motor de automação
├── overlay.css       # Estilos do painel flutuante injetado no Instagram
├── icons/            # Ícones da extensão (16x16, 48x48, 128x128)
└── README.md
```

## Download Direto (.zip)

- **Baixar extensão pronta:** [`amtech-automarcador-ig.zip`](https://github.com/Maycon-Silva2500/amtech-automarcador-ig/releases/latest/download/amtech-automarcador-ig.zip) (também disponível em [`dist/amtech-automarcador-ig.zip`](dist/amtech-automarcador-ig.zip)).

## Como Instalar no Google Chrome (Computador)

1. Baixe o arquivo [`amtech-automarcador-ig.zip`](https://github.com/Maycon-Silva2500/amtech-automarcador-ig/releases/latest/download/amtech-automarcador-ig.zip) e extraia a pasta no seu computador.
2. Abra o Google Chrome e acesse `chrome://extensions`.
3. Ative o **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** (*Load unpacked*).
5. Selecione a pasta extraída.
6. Fixe a extensão **AMTech AutoMarcador IG** na barra do navegador.

## Como Instalar no Android (Mises Browser / Kiwi Browser)

1. Baixe o arquivo [`amtech-automarcador-ig.zip`](https://github.com/Maycon-Silva2500/amtech-automarcador-ig/releases/latest/download/amtech-automarcador-ig.zip) no celular.
2. Abra o **Mises Browser** ou **Kiwi Browser** e acesse a aba de **Extensões**.
3. Ative o **Modo do desenvolvedor** e importe o arquivo `.zip` diretamente.
4. Ao acessar `instagram.com`, ative **Versão para computador** (*Desktop site*) no menu do navegador.

## Como Usar

1. Acesse [instagram.com](https://www.instagram.com/) estando logado na sua conta.
2. Abra a extensão **AMTech AutoMarcador IG** na aba **Capturar**, clique em **Detectar logado** (ou digite seu `@usuario`), escolha **Seguindo** ou **Seguidores** e clique em **Capturar Perfis**.
3. Opcionalmente, adicione `@perfis` na **Blacklist** ou ajuste a lista manualmente na aba **Lista**.
4. Abra a publicação (`instagram.com/p/...`) ou Reel (`instagram.com/reel/...`) desejado (em Reels, abra a aba de comentários para exibir o campo de texto).
5. Na aba **Marcar**, configure o número de menções, prefixo/sufixo, intervalo e cooldown, e clique em **Iniciar na Tela Atual**.

---

Desenvolvido por **AMTech** • `@AMTech.ofc`
