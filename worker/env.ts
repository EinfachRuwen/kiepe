export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  LIST_HUB: DurableObjectNamespace;
  /** optional: R2-Bucket für Fotos */
  PHOTOS?: R2Bucket;
  /** optional: Workers AI (Rezepte aus Fotos/PDFs, Nährwerte, Übersetzung) */
  AI?: unknown;
  /** optional: anderes Modell für Workers AI */
  AI_MODEL?: string;
  /** optional: Cloudflare Email Routing "send_email"-Binding */
  EMAIL?: { send(message: unknown): Promise<void> };
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** öffentliche URL der Instanz, falls hinter einem Proxy */
  PUBLIC_URL?: string;
  /** Upstream-Repo für die Update-Prüfung (Standard: EinfachRuwen/kiepe) */
  KIEPE_UPSTREAM?: string;
  KIEPE_UPSTREAM_BRANCH?: string;
  /** "off" schaltet die Update-Prüfung ab */
  KIEPE_UPDATE_CHECK?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
  lang: string;
  theme: string;
  email_verified: number;
  notify_push: number;
  notify_digest: number;
  default_list_id: string | null;
  created_at: number;
  /** 1 = Admin hat den Einstieg erneut angefordert */
  show_intro?: number;
}

export interface AuthInfo {
  user: SessionUser;
  /** session = Browser, app = Kiepe-App (OAuth, worker/oauth.ts), token = persönliches Zugangstoken oder Erweiterung */
  via: 'session' | 'app' | 'token';
  csrf?: string;
  sessionId?: string;
  /** Anmeldung der Kiepe-App (Tabelle app_logins) */
  loginId?: string;
  scopes: string[];
  tokenId?: string;
  /** Token gehört zu einer Erweiterung: nur deren Rechte (siehe worker/extensions.ts) */
  extension?: { id: string; extId: string; permissions: string[] };
}

export type AppEnv = { Bindings: Env; Variables: { auth?: AuthInfo } };
