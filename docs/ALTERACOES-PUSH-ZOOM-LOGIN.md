# Alterações: push no iPhone, zoom e login com Apple

## O que foi corrigido e por quê

| Problema | Causa | Correção |
|---|---|---|
| Push não chega no iPhone (app nativo) | O token do iPhone é do **APNs**, mas a Edge Function mandava esse token para o **FCM**. O FCM recusa, e a função apagava o aparelho da lista de inscritos. | iPhone agora recebe direto pela Apple (APNs). Android continua pelo FCM. |
| Push nem registra no iPhone | O projeto iOS não tinha o entitlement `aps-environment`, então a Apple nega o token. | Adicionado `ios/App/App/App.entitlements` e ligado ao target no `project.pbxproj`. |
| Tela dá zoom e arrasta para os lados | O WebView permitia pinça e rolagem horizontal. | Bridge do iOS sem zoom por pinça, `viewport` sem `user-scalable`, CSS `touch-action: pan-y` e bloqueio de `gesturestart`. |
| Login com Apple volta mas não entra / erro silencioso | O navegador do Capacitor ficava aberto e erros do retorno não eram mostrados. | Fecha o navegador ao voltar, mostra mensagem de erro e trata falha ao trocar o código. |

## 1. Chave APNs (uma vez só)

1. Apple Developer → **Certificates, Identifiers & Profiles → Keys → +**
2. Nome: `AppPani APNs` · marque **Apple Push Notifications service (APNs)** → Continue → Register
3. Baixe o `.p8` (só dá para baixar uma vez) e anote o **Key ID**.
4. Supabase → **Edge Functions → Secrets**:

| Secret | Valor |
|---|---|
| `APNS_KEY_ID` | Key ID da chave nova |
| `APNS_TEAM_ID` | `882XKXMS4F` |
| `APNS_PRIVATE_KEY` | conteúdo inteiro do `.p8`, com as linhas `BEGIN`/`END` |
| `APNS_BUNDLE_ID` | `com.apppani.app` (opcional, já é o padrão) |
| `APNS_PRODUCTION` | não precisa (padrão = produção, usada pelo TestFlight e pela App Store) |

`FCM_SERVICE_ACCOUNT` continua como estava (só Android).

Depois, faça o deploy da função: `supabase functions deploy send-push`.

## 2. Supabase: login com Apple

Authentication → **Providers → Apple**:
- **Client IDs**: `com.apppani.app.web,com.apppani.app` (o Services ID vem primeiro)
- **Secret Key**: JWT gerado com `sub = com.apppani.app.web`

Authentication → **URL Configuration → Redirect URLs** precisa incluir:
- `app.apppani.mobile://login`

## 3. Segurança: troque a chave que apareceu no chat

O arquivo `AuthKey_Z5X8P6Z3DU.p8` (chave do Sign in with Apple) foi colado na conversa. Por segurança:
1. Apple Developer → Keys → **revogue** a chave `Z5X8P6Z3DU`.
2. Crie uma nova chave com **Sign in with Apple** marcado.
3. Gere de novo o JWT do secret (com o novo Key ID) e atualize no Supabase.

A chave APNs do passo 1 é uma chave separada: não use a mesma para as duas coisas.

## 4. Build

1. Faça commit das alterações e rode o workflow **iOS - Build e envio para TestFlight**.
2. Se o archive reclamar de *Push Notifications* não habilitado, entre no portal, abra o App ID `com.apppani.app` e marque **Push Notifications**. Com `-allowProvisioningUpdates` o Xcode costuma fazer isso sozinho.
3. Instale a build nova pelo TestFlight (confira o número da build).

## 5. Teste em aparelho de verdade

- **iPhone (TestFlight)**: ative os avisos, aceite a permissão, mande uma fornada de outra conta. O aviso deve chegar mesmo com o app fechado.
- **Android**: mesmo teste. Confira se `android/app/google-services.json` é do pacote `app.apppani.mobile`.
- **Zoom**: abra a tela de cardápio e de pedidos, tente pinça e arraste para os lados. Só deve rolar para cima e para baixo.
- **Login com Apple**: entre pelo botão Apple no iPhone. Se der erro, o aviso aparece no app e o log do Supabase mostra a causa.

## Observações

- O zoom foi desabilitado também na versão web (`user-scalable=no`). Isso atrapalha quem usa ampliação de texto. Se isso for um problema, remova `maximum-scale=1, user-scalable=no` do `index.html` e mantenha só a parte do app nativo.
- Limite da Apple: o token JWT do APNs é reaproveitado por até 50 minutos dentro da mesma instância da função. Muitas execuções seguidas em instâncias novas podem receber `TooManyProviderTokenUpdates`. Se isso aparecer no log, avise que dá para guardar o token no banco.
