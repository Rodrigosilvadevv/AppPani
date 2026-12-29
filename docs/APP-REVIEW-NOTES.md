# App Store Connect — App Review Information

Cole cada bloco no campo indicado em **App Store Connect → seu app → versão → App Review Information** (e nas outras telas citadas). Troque o que está entre colchetes.

---

## Campo: Sign-In Information

- **Sign-in required:** ✅ marcado
- **User name:** `[e-mail da conta demo de CLIENTE]`
- **Password:** `[senha]`

> A Apple só aceita uma conta neste campo. A conta de panificadora vai no campo **Notes** abaixo.

---

## Campo: Notes  (copie tudo daqui até o fim do bloco)

```
Thank you for reviewing AppPani.

WHAT THE APP DOES
AppPani connects customers with local bakeries in Brazil. Customers follow the bakeries in their neighborhood, get a push notification when a fresh batch of bread comes out of the oven, browse the bakery's menu, and place orders for home delivery or for pickup at the store. Bakeries use the same app (business account) to post fresh-batch alerts, manage their menu, and receive and manage orders in real time.

DEMO ACCOUNTS
1) Customer account (also entered in the Sign-In Information field):
   Email: [CUSTOMER EMAIL]
   Password: [PASSWORD]
2) Bakery (business) account:
   Email: [BAKERY EMAIL]
   Password: [PASSWORD]
Both accounts are already set up with sample data. You can sign in with the bakery account on a second device (or after signing out) to see the order you placed as a customer arrive in real time.

DEMO VIDEO
A walkthrough video of the full flow (sign-in, following a bakery, fresh-batch notification, delivery/pickup order, bakery order management) is available here:
[YOUTUBE LINK]
The video is public on YouTube.

HOW TO TEST
Customer:
1. Sign in with the customer account.
2. Feed tab: see posts and fresh-batch alerts from followed bakeries. Tap a bakery to open its page and follow/unfollow it.
3. Delivery tab: open a bakery, add items to the bag, tap "Ver sacola" (View bag).
4. Choose "Entrega" (home delivery) or "Retirar na loja" (pickup at the store), choose the payment method and tap "Fazer pedido" (Place order).
5. Follow the order status live (Received > Preparing > Out for delivery / Ready for pickup > Delivered / Picked up).
Bakery:
1. Sign in with the bakery account.
2. Orders tab: accept and advance the order you placed.
3. Panel: post a fresh-batch alert (sends a push notification to followers).
4. Menu: add, edit or hide products.

PAYMENTS — NO IN-APP PAYMENTS
AppPani does not process any payments. There is no in-app purchase, no subscription, no credit card form and no payment gateway in the app. When ordering, the customer only tells the bakery how they intend to pay (Pix, cash or card), and the payment is made in person, directly to the chosen bakery, at delivery or at pickup. The orders are for physical goods (bread and food) consumed outside the app, so In-App Purchase does not apply (Guideline 3.1.3(e) / 3.1.1 do not apply to physical goods). AppPani does not charge customers or bakeries any fee through the app.

ACCOUNTS AND LOGIN
- Sign in with email/password, phone number/password, Google, or Sign in with Apple. Sign in with Apple is offered alongside Google, as required by Guideline 4.8.
- Account deletion is available inside the app: Customer > Ajustes (Settings) > "Excluir conta" (Delete account). It permanently deletes the account and its data (Guideline 5.1.1(v)).

USER-GENERATED CONTENT (Guideline 1.2)
Bakeries publish posts and customers can comment and rate. The app includes:
- Terms of Service that users accept at sign-up, with zero tolerance for objectionable content;
- an automatic filter for offensive words in comments and posts;
- "Denunciar" (Report) on any post or comment;
- "Bloquear" (Block) a bakery, which removes its content from the user's feed immediately (unblock in Settings);
- an admin panel where reports are reviewed and content/accounts are removed within 24 hours.

PERMISSIONS
- Location (when in use, optional): to show nearby bakeries and distance. The app works without it.
- Notifications (optional): fresh-batch alerts and order status updates.
- Camera / Photos (optional, bakery accounts): product and profile pictures.
No tracking, no advertising, no data sold or shared with third parties.

OTHER INFORMATION
- The app is in Brazilian Portuguese.
- Privacy Policy: [SITE]/privacidade  ·  Terms of Service: [SITE]/termos
- Support: [SUPPORT EMAIL]
- Export compliance: the app uses only standard HTTPS encryption (ITSAppUsesNonExemptEncryption = NO).

If you need anything else, please contact [YOUR NAME] at [EMAIL] / [PHONE].
```

---

## Campo: Contact Information
- First name / Last name: `[seu nome]`
- Phone: `[+55 ...]`
- Email: `[seu e-mail]`

## Campo: Attachment
Opcional. O link do vídeo já está nas Notes. Se quiser, anexe também o arquivo do vídeo (.mov/.mp4).

## Outras telas que a revisão confere

**App Privacy (Privacidade do app):** declare
- *Contact Info* (nome, e-mail, telefone), *Location* (aproximada/precisa, uso: funcionalidade do app), *User Content* (fotos, comentários), *Identifiers* (User ID), *Purchases*? **Não** (o app não processa compras).
- Todos ligados à identidade do usuário, **nenhum** usado para rastreamento.

**Age Rating:** responda “Infrequent/Mild” só se aplicável; com conteúdo gerado por usuário, marque *Unrestricted Web Access: No* e *User-Generated Content: Yes*.

**Pricing:** Free. Sem In-App Purchases cadastradas.

**URLs obrigatórias:** Privacy Policy URL e Support URL preenchidas e abrindo.

## Checklist antes de enviar
- [ ] Rodar no Supabase o arquivo `supabase/migrations/0003_retirada.sql` (opção de retirada) **antes** de publicar o site/app novo.
- [ ] Contas demo de cliente e de panificadora criadas, com produtos no delivery e a loja aberta no horário da revisão (ou horário 24h na conta demo).
- [ ] Vídeo público no YouTube mostrando: login, seguir uma pani, aviso de fornada, pedido com entrega e com retirada, a pani recebendo e avançando o pedido, e onde fica “Excluir conta”.
- [ ] `npm run sync` e build nova no TestFlight.
