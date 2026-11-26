# Jordan — CRM de prospection (Netlify + Supabase)

Version Netlify du CRM privé. L’utilisateur affiché est Yonathan. L’accès demande d’abord une connexion par email Supabase Auth autorisée, puis le code `Jordan`. Les contacts, campagnes, messages et jetons Gmail chiffrés sont enregistrés dans un nouveau projet Supabase PostgreSQL.

## Déploiement

1. Créer un nouveau projet Supabase dédié, puis appliquer `supabase/migrations/20261126170000_create_prospection_schema.sql` dans le SQL Editor. Les cinq tables métier ont RLS activée et ne sont pas accessibles aux rôles de navigateur `anon` et `authenticated`.
2. Dans Netlify, créer un nouveau projet pour ce dépôt. Le `netlify.toml` lance le build Next.js ; Netlify fournit l’adaptateur Next.js et ses fonctions serveur.
3. Configurer les variables serveur de `.env.example` dans Netlify : `DATABASE_URL` (URI du pool transactionnel Supabase, secret), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ALLOWED_EMAIL` (adresse de Yonathan), `APP_SECRET` (32 octets aléatoires), `ACCESS_CODE` (`Jordan`), `MCP_TOKEN` (jeton aléatoire). Aucune de ces clés ne doit être exposée avec un préfixe `NEXT_PUBLIC_`.
4. Dans Supabase Authentication → URL Configuration, régler le Site URL sur l’adresse Netlify et l’ajouter aux redirect URLs. `signInWithOtp` envoie un lien magique par défaut ; l’écran accepte aussi un code à six chiffres si le modèle d’email contient `{{ .Token }}`.
5. Pour Gmail, créer un client OAuth Google de type application Web, autoriser `https://<site-netlify>/api/google/callback`, puis configurer `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans Netlify. L’application demande `gmail.send` et `gmail.readonly` ; ce dernier est un périmètre restreint soumis aux exigences de Google.

## Fonctionnement

- Import CSV, dédoublonnage, sélection de destinataires et brouillons de campagne.
- Envois contrôlés par plafond quotidien, horaires et intervalle configurés. Une erreur met la campagne en pause sans rejouer un envoi incertain.
- Synchronisation Gmail, réponse dans les conversations, qualification manuelle et statistiques.
- MCP sur `/mcp`, protégé par `MCP_TOKEN` en `Authorization: Bearer` pour les appels d’agent.
- Fonctions Netlify planifiées : vérification des envois dus toutes les cinq minutes ; synchronisation des réponses une fois par heure. Elles restent sans effet tant que les secrets et Gmail ne sont pas configurés.

## Développement

`npm install`, `npm run typecheck`, `npm run build`, `npm run dev`. Préparer `.env.local` à partir de `.env.example` sans le committer. La version Sites d’origine reste dans le dossier voisin `jordan-prospection`.
