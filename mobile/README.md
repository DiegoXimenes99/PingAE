# PingAE Mobile

Aplicativo móvel em Expo para abrir com Expo Go. O site continua na raiz do repositório; esta pasta é o app nativo.

## Configuração

1. Copie `.env.example` para `.env`.
2. Preencha `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` com os dados do projeto Supabase.
3. Abra o terminal dentro de `mobile` e execute `npm.cmd install` e `npx.cmd expo start` no Windows PowerShell.
4. Abra o Expo Go no celular e leia o QR code. O computador e o celular devem estar na mesma rede.

Use somente a chave publicável do Supabase no app. A chave `service_role` não deve ser colocada no celular.

## Navegação

- Mapa: mapa em tela cheia e pings próximos da região visível.
- Perfil: conta e resumo das contribuições.
- Botão central `+`: criação de ping, escolha do local e desenho de área.
- Por perto: pings ativos ordenados pela posição atual, quando autorizada, ou pelo centro do mapa.
- Histórico: pings expirados e controle para mostrá-los no mapa.

O acesso à localização precisa é solicitado durante o uso do aplicativo. Pings de ponto usam a posição atual do aparelho no momento da publicação; essa coordenada identifica o acontecimento e não aparece no perfil do autor. Para pings de área, a pessoa desenha o contorno no mapa próximo à posição atual. Se a permissão for negada, o mapa continua disponível no Rio, mas não será possível publicar um ping de ponto até autorizar o GPS.

O mapa, autenticação, votos, comentários e criação de pings usam o mesmo projeto Supabase do site. As políticas RLS e as funções já instaladas no banco continuam responsáveis por autorizar as operações.
