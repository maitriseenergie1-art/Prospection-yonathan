# Jordan — CRM de prospection (Netlify + Supabase)

Version Netlify du CRM privé. L’utilisateur affiché est Yonathan. La connexion demande l’adresse autorisée et le mot de passe (`ACCESS_CODE`), puis le code reçu par email (double authentification, valable 30 jours par appareil). Les contacts, campagnes, messages et jetons Gmail chiffrés sont enregistrés dans un nouveau projet Supabase PostgreSQL.

## Déploiement

1. Le projet Supabase **Prospection** existe dans l’organisation Maîtrise Énergie. Les migrations `supabase/migrations/20261126170000_create_prospection_schema.sql` et `supabase/migrations/20261126183000_multiple_gmail_accounts.sql` y sont appliquées. Les cinq tables métier ont RLS activée et ne sont pas accessibles aux rôles de navigateur `anon` et `authenticated`.
2. Dans Netlify, créer un nouveau projet pour ce dépôt. Le `netlify.toml` lance le build Next.js ; Netlify fournit l’adaptateur Next.js et ses fonctions serveur.
3. Configurer les variables serveur de `.env.example` dans Netlify : `DATABASE_URL` (URI du pool transactionnel Supabase, secret), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ALLOWED_EMAIL` (adresse autorisée à gérer le CRM), `APP_SECRET` (32 octets aléatoires), `ACCESS_CODE` (`Jordan`), `MCP_TOKEN` (jeton aléatoire). Aucune de ces clés ne doit être exposée avec un préfixe `NEXT_PUBLIC_`.
4. Pour la connexion par code, configurer Resend dans Supabase Authentication → Emails → SMTP Settings : expéditeur `no-reply@maitrise-energie.fr` (domaine vérifié), nom `Jordan Prospection`, hôte `smtp.resend.com`, port `465`, utilisateur `resend`, mot de passe = clé API Resend dédiée à l’envoi pour `maitrise-energie.fr`. La clé se saisit uniquement dans Supabase, jamais dans ce dépôt. Dans le modèle « Magic link or OTP », remplacer le lien par `supabase/email-templates/magic-link-otp.html` et utiliser l’objet « Votre code de connexion Jordan ». Supabase génère le code (8 chiffres sur ce projet ; l’application en accepte 6 à 10) avec `{{ .Token }}` ; l’application le valide par `verifyOtp`. Seule l’adresse `maitriseenergie1@gmail.com` est acceptée par le serveur, et les nouvelles inscriptions depuis le CRM sont désactivées.
5. Le projet Google Cloud **Prospection Yonathan** (`prospection-yonathan-me-2026`) a Gmail API activée et un client OAuth Web **Jordan Prospection Web**. L’URI locale autorisée est `http://127.0.0.1:5174/api/google/callback`. Les identifiants sont stockés uniquement dans `.env.local`, ignoré par Git. Ajouter l’URI HTTPS du site dans le client Google et les deux variables `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans l’hébergement avant un déploiement public. L’application demande `gmail.send` et `gmail.readonly` ; ce dernier est un périmètre restreint soumis aux exigences de Google.

L’application OAuth est actuellement **Externe / Test**. `maitriseenergie1@gmail.com` est le seul utilisateur test autorisé. D’autres adresses peuvent être ajoutées dans Google Auth Platform → Audience. Les jetons de renouvellement des utilisateurs test expirent après sept jours pour ces droits Gmail ; un usage durable avec plusieurs utilisateurs nécessite la configuration de la marque, une politique de confidentialité et la validation Google des droits restreints.

## Fonctionnement

- Onglet Messagerie : boîtes de réception et d’envoi Gmail, recherche, lecture en texte, nouveau message et réponse. Les pièces jointes s’ouvrent dans Gmail.
- Import CSV, dédoublonnage, sélection de destinataires et brouillons de campagne.
- Envois contrôlés par plafond quotidien, horaires et intervalle configurés. Une erreur met la campagne en pause sans rejouer un envoi incertain.
- Connexion de plusieurs comptes Gmail, choix de l’expéditeur par campagne, synchronisation des boîtes, réponse dans les conversations, qualification manuelle et statistiques.
- MCP sur `/mcp`, protégé par `MCP_TOKEN` en `Authorization: Bearer` pour les appels d’agent.
- Fonctions Netlify planifiées : vérification des envois dus toutes les cinq minutes ; synchronisation des réponses une fois par heure. Elles restent sans effet tant que les secrets et Gmail ne sont pas configurés.

## Développement

`npm install`, `npm run typecheck`, `npm run build`, `npm run dev`. Préparer `.env.local` à partir de `.env.example` sans le committer. La version Sites d’origine reste dans le dossier voisin `jordan-prospection`.
