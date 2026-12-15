# Settings for the hosted demo

Enter these in the hosting provider's **environment settings** (Azure: App settings).
Never commit them, never put them in the Docker image, and never paste them in chat.
Names only. Every value is yours to fill in.

## Backend (container)

### Required: the server will not start without these
| Name | What it is |
|---|---|
| `SECRET_KEY` | Signs login tokens. Use a long random string that is **new**, not the local one. |
| `ENCRYPTION_KEY` | Encrypts stored fields. Use a **new** key; data encrypted with the local key will not decrypt. |
| `MONGODB_URL` | MongoDB Atlas connection string. **Rotate the Atlas password first** (the old one leaked in closed-PR refs). |
| `DB_NAME` | Use a **new demo database** name, not the production `attorney_ai`. |
| `GROQ_API_KEY` | AI chat + voice transcription (Groq). |
| `FRONTEND_URL` | The Vercel address, e.g. `https://<your-app>.vercel.app` (must be https). |
| `CORS_ORIGINS` | Same Vercel address (comma-separated if more than one). |

### Recommended
| Name | Value / note |
|---|---|
| `APP_ENV` | `production` turns on stricter checks. It **requires** SMTP when email verification is on, and `LAWYER_AUTO_APPROVE=false`. For a supervisor demo, `development` with the settings below is simpler. Decide before deploying. |
| `EMAIL_VERIFICATION_REQUIRED` | `false` for the demo, unless SMTP is set up. |
| `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Only if email verification stays on (Gmail app password). |
| `REDIS_URL` | Optional. Empty = in-process fallback, which is fine for ONE container. If used: **rotate the Upstash token first** (it was pasted in chat). |
| `TRUSTED_PROXIES` | The host's proxy address, so signature IPs are recorded correctly. |
| `UPLOAD_ROOT` | Already `/data/uploads` in the image. Mount persistent storage at `/data`. |
| `SAFEPAY_ENV` | Keep `sandbox`. The webhook signature check is **not verified** for production. |
| `DAILY_API_KEY` | Only if in-app video calls should work. Empty = paste-a-link only. |
| `RUN_SCHEDULERS` | `true` (one container). |

### Do NOT set
- `LLM_LOCAL_ONLY=true`: there is no Ollama on the server; every AI call would fail.
- Any key marked live/production for Safepay.

## Frontend (Vercel project settings)

These are fixed **at build time**: change them, then redeploy.

| Name | Value |
|---|---|
| `API_PROXY_TARGET` | The backend's https address (Next rewrites `/api/v1/*` to it). |
| `NEXT_PUBLIC_WS_URL` | The backend's `wss://` address. Vercel does not forward WebSockets, so chat and notifications must connect to the backend directly. |
| `NEXT_PUBLIC_API_URL` | Leave **unset** (the default `/api/v1` goes through the rewrite). |

## Before the first deploy
1. Rotate the Atlas password and the Upstash token.
2. Create a separate demo database with demo (fictional) data only, never real clients.
3. Pick `APP_ENV` (see above).
4. Create one demo login for the supervisor. Send the password yourself, not through any file in the repo.
