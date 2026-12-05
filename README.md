<img src="public/icone.png" width="96" alt="">

# Neurodeck

Player de música e vídeo do YouTube para Windows, com visual cyberpunk, transição entre as faixas um visualizador Blackwall que reage ao som e a Judy, uma DJ com voz de IA que fala em inglês entre as músicas.

**[Baixar o instalador](https://github.com/nov9xs-max/Neurodeck/releases/latest/download/Neurodeck-Instalador.exe)** (Windows 10 ou 11, 64 bits)

> Projeto de fã, gratuito e não oficial. Sem vínculo com CD PROJEKT RED, YouTube, Google, Spotify, Discord ou Microsoft.

## Instalar

1. Baixe e abra o `Neurodeck-Instalador.exe`.
2. O Windows pode avisar que o editor é desconhecido, porque o instalador não tem assinatura digital paga. Se você baixou desta página e confia em quem mandou o link, clique em **Mais informações** e **Executar assim mesmo**.
3. Na primeira abertura, diga como a Judy deve chamar você.

## O que funciona direto

- Buscar e tocar músicas e vídeos, com transição de até 15 segundos
- Criar playlists por gênero
- Importar playlists públicas do YouTube e do Spotify por link, ou um arquivo CSV
- Mostrar no Discord o que está tocando: clique em **Ligar**, com o Discord aberto no PC

## O que é opcional

- **Voz natural da Judy:** baixa cerca de 700 MB e roda no seu PC, sem custo. Usa cerca de 1,3 GB de memória ao falar. Sem ela, a Judy usa a voz Emma, da Microsoft, pela internet.
- **Login no YouTube:** mostra suas playlists e curtidas, só para leitura. Clique em **Entrar**. Como o app ainda não passou pela verificação do Google, aparece o aviso de app não verificado.

## Privacidade

O Neurodeck não tem servidor próprio nem coleta dados. Playlists, favoritas e ajustes ficam no seu PC, em `%APPDATA%\Neurodeck`, e os logins são cifrados pelo Windows. O app acessa o YouTube, o Spotify (se você usar), o Hugging Face (para baixar a voz), a Microsoft (para a voz simples) e o GitHub (para saber se há versão nova).

## Para quem quer mexer no código

```
npm install
npm start            # abre o app
npm run instalador   # gera dist/Neurodeck-Instalador.exe
```

Quem montar a partir deste código precisa da própria credencial do Google: o arquivo `client_secret_neurodeck.json` não vai no repositório.

- Gêneros e artistas: `public/set.js`
- Frases e vozes da Judy: `public/dj.js`
- Cores: `:root` em `public/estilo.css`
- Visualizador Blackwall: `public/blackwall.js` (material em `public/blackwall`)

Créditos em [CREDITOS.md](CREDITOS.md).
