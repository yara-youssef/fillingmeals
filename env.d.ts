/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Google OAuth client id used for Google Drive sync (optional). */
  readonly VITE_GOOGLE_CLIENT_ID?: string
}
