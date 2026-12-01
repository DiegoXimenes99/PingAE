# PingAE Mobile

Aplicativo Android e iOS feito com Expo. O site continua na raiz do repositório; esta pasta contém o app mobile.

## Abrir no Expo Go

### Pré-requisitos

- Node.js LTS e npm instalados no computador.
- Expo Go instalado no celular pela Play Store ou App Store.
- Celular e computador conectados à mesma rede Wi-Fi.

### Configurar o Supabase

Na pasta `mobile`, copie o arquivo de exemplo e preencha as credenciais do projeto Supabase:

```powershell
Copy-Item .env.example .env
```

No macOS ou Linux, use `cp .env.example .env`. Abra o `.env` e informe:

```env
EXPO_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sua-chave-publicavel
```

Use a URL e a chave publicável do mesmo projeto Supabase usado pelo site. Essas variáveis `EXPO_PUBLIC_` são incluídas no app; use somente a chave publicável e nunca coloque uma `service_role` ou outra chave secreta no aplicativo.

### Instalar e iniciar

Abra o terminal na pasta `mobile` e execute:

```powershell
npm.cmd install
npx.cmd expo start --go
```

No macOS ou Linux, os comandos equivalentes são `npm install` e `npx expo start --go`.

Quando o QR code aparecer:

1. Abra o Expo Go no Android e use **Scan QR code**. No iPhone, leia o QR code com a câmera e abra o link no Expo Go.
2. Autorize o acesso à localização quando solicitado para centralizar o mapa e encontrar ocorrências próximas.

Se os dispositivos não conseguirem se encontrar pela rede local, pare o servidor e inicie em modo túnel:

```powershell
npx.cmd expo start --go --tunnel
```

O túnel pode ser mais lento. Ao alterar o `.env`, reinicie o servidor Expo para carregar as novas variáveis.

### Problemas de compatibilidade

Este projeto usa Expo SDK 58 (`expo` `~58.1.0`). Mantenha o Expo Go atualizado e compatível com essa versão do SDK. Se aparecer um erro de incompatibilidade, consulte o guia oficial para instalar uma versão compatível ou atualizar o SDK: [Expo Go version mismatch](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/).

## Navegação

- **Mapa:** mapa em tela cheia e ocorrências próximas da região visível.
- **Perfil:** conta e resumo das contribuições.
- **Botão central `+`:** criação de ocorrência, escolha do local e desenho de área.
- **Por perto:** ocorrências ativas ordenadas pela posição atual, quando autorizada, ou pelo centro do mapa.
- **Histórico:** ocorrências expiradas e controle para mostrá-las no mapa.

A localização precisa é solicitada durante o uso. Ocorrências pontuais usam a posição do aparelho no momento da publicação para identificar o local do acontecimento; essa coordenada não aparece no perfil do autor. Para ocorrências em área, a pessoa desenha o contorno no mapa. Se a permissão de localização for negada, o mapa continua disponível no Rio, mas não será possível publicar uma ocorrência pontual até autorizar o GPS.

O mapa, autenticação, votos, comentários e criação de ocorrências usam o mesmo projeto Supabase do site. As políticas RLS e as funções já instaladas no banco continuam responsáveis por autorizar as operações.
