export interface Env {
  DB: D1Database;
  VAULT_BUCKET: R2Bucket;
  ENVIRONMENT?: string;
  APP_URL?: string;
  ADMIN_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  VITE_TURNSTILE_SITE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_REDIRECT_URI?: string;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  WEBAUTHN_RP_ID?: string;
  WEBAUTHN_ORIGIN?: string;
}
