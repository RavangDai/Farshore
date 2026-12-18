# MongoDB security cleanup: retired AI credentials

Status on 2026-12-18:
- **No credential-writing endpoint remains.** The code that stored API keys was deleted on 2026-12-17, and a test keeps it out.
- **The configured database holds no stored keys.**
- **A migration script** removes any keys left in another deployment's database. It is a dry run by default, and it never changes production unless you repeat that database's host name.
- **Nothing destructive has been run against any real database.**

---

## 1. What the old feature stored

Until 2026-12-17 (last present at commit `6850e7a`), signed-in players could save their own AI provider key so the game's language-model features would run on their account.

| Part | What it did | Status |
|---|---|---|
| `app/api/ai-settings/route.ts` | `GET`/`PUT`/`DELETE` of a player's AI settings | Deleted |
| `server/lib/ai-account.ts` | Read and wrote the `aiSettings` collection | Deleted |
| `server/lib/secrets.ts` | AES-256-GCM encryption of the key: output `v1:<iv>:<ciphertext+tag>`, the user id as associated data, the master key from `FARSHORE_ENCRYPTION_KEY` (32 bytes, base64) | Deleted |
| `server/lib/mongodb.ts` | The `aiSettings` unique index on `userId` | Removed |
| `server/lib/progress-repository.ts` | The `ai-settings` rate budget | Removed |
| Client | Sent the key once over HTTPS. It never kept the key in `localStorage` or `sessionStorage`. | Removed with the AI settings screen |

**Document shape** in `aiSettings`, one per user:

```
{ userId, provider: "openai" | "groq" | "openrouter" | "ollama", model, encryptedKey, keySuffix, enabled, updatedAt }
```

**The obsolete credential fields are exactly two:**
- `encryptedKey`: the provider API key, encrypted;
- `keySuffix`: the key's last four characters, in plain text, shown in the old settings screen so a player could recognise their key.

`provider`, `model`, `enabled` and `updatedAt` hold no secret.

## 2. What remains today

- **No route accepts or stores a key.** The API routes are `account`, `attempts`, `auth`, `auth/session`, `health` and `rounds`. `tests/deployment.test.mjs` fails if `/api/ai-settings` (or any other model route) comes back, or if any module mentions a model endpoint or `FARSHORE_API_KEY`.
- **Nothing reads `aiSettings` or `FARSHORE_ENCRYPTION_KEY`.** The test sets the old variables and checks that the configuration ignores them.
- **No credentials are logged.** No server route logs request bodies, headers, cookies or keys. The two scripts below and `scripts/check-mongo.mjs` print the database host and name, never the connection string. Errors pass through a redactor that replaces any `mongodb://` or `mongodb+srv://` string with `[uri]`.
- **Unrelated data is not touched:**
  - player progress (`campaigns`, `recentAttempts`, `rateLimits`);
  - Better Auth's `user`, `session`, `account` and `verification`;
  - `oracleMemory`, which `/api/rounds` still uses for its `attempt` and `voyage` entries.

## 3. Findings on the configured database

The read-only dry run was run on 2026-12-18 against the Atlas cluster in this machine's environment (host withheld here, database `farshore`):

```
Dry run (nothing changed): <cluster>.mongodb.net, database "farshore"
aiSettings: 0 row(s); 0 with credential fields (0 stored key(s), 0 stored suffix(es))
  by provider: none
  verified legacy rows to clean: 0
Not changed (read-only): oracleMemory entries by kind: prophecy 1, turn 20, attempt 13, voyage 1
Not changed (read-only): Better Auth accounts holding Google tokens: access 0, refresh 0, id 0
```

- **`aiSettings` exists but is empty.** No keys or suffixes are stored, so there is nothing to remove here. Dropping the empty collection is safe, but **it waits for your approval** (§5, step 6).
- **`oracleMemory`** holds 21 entries left by the removed Oracle chat: 20 `turn` entries and 1 `prophecy` entry. Nothing reads them any more. `turn` entries hold the text players typed to the Oracle, which may be personal. Purging them is optional and **waits for your approval**. The 13 `attempt` and 1 `voyage` entries are live data and stay.
- **No Google OAuth tokens** are stored in Better Auth's `account` collection.

**Other checks:**
- **Local environment.** The project's `.env` still sets five retired model variables: `FARSHORE_API_KEY`, `FARSHORE_MODEL_URL`, `FARSHORE_MODEL_NAME`, `FARSHORE_RERANK_URL` and `FARSHORE_EMBED_URL`. They were checked by name only; values were not read or printed. Nothing reads them. `FARSHORE_ENCRYPTION_KEY` is not set in any local file.
- **Git.** `.env` is ignored and has never been committed. All history was scanned for OpenAI, Groq, OpenRouter, Hugging Face and Google key formats, MongoDB URIs with passwords, and assignments of `BETTER_AUTH_SECRET`, `FARSHORE_API_KEY` and `FARSHORE_ENCRYPTION_KEY`. The scan printed only commit ids and match shapes. Every match was a placeholder: a notebook template variable, test fixtures, and the fake key in this cleanup's own test. No real credential was found.

## 4. The migration script

```
npm run db:legacy-ai-keys                                  # dry run: counts only, changes nothing
npm run db:legacy-ai-keys -- --json                        # the same counts as JSON
npm run db:legacy-ai-keys -- --apply --confirm-host <host> # removes the two credential fields
```

Files:
- `scripts/db/remove-legacy-ai-credentials.mjs`: the command line;
- `scripts/db/legacy-ai-credentials.mjs`: the logic;
- `tests/legacy-ai-credentials.test.mjs`: the tests.

**How it connects.** It reads `MONGODB_URI` and `MONGODB_DATABASE` the way `npm run db:check` does: the real environment first, then `.env`, `.env.local` and the development files. To point it at another database, set `MONGODB_URI` in the shell for that one command.

**What it removes.** Only `encryptedKey` and `keySuffix`, and only on rows it can verify as the old feature's:
- the row has a `userId`;
- `provider` is one of the four providers above;
- `encryptedKey` is absent or has the exact `v1:<iv>:<ciphertext>` shape;
- `keySuffix` is absent or at most four characters.

Rows that don't match are **counted as "unrecognised" and left alone** for a person to look at. The rest of each row, and every other collection, stays as it is. It uses `$unset` in batches of 500.

**What it prints.** Counts only:
- rows, rows with credential fields, stored keys, stored suffixes, rows by provider;
- verified rows, unrecognised rows, rows modified, rows still holding fields after the run.

It never prints a document, a key, a suffix, a user id or the connection string.

**Safety:**
- Dry run by default.
- `--apply` exits with code 2 and changes nothing unless `--confirm-host` repeats the exact host the dry run printed. A shell that points at production cannot be cleaned by accident.
- It is idempotent: a second run finds nothing and modifies nothing.

**Tested** against a disposable development replica set (MongoDB Memory Server) seeded with legacy rows (OpenAI, Groq and Ollama, one malformed row) and unrelated data. Five tests, all passing:
- the dry run changes nothing;
- apply removes the fields from exactly the three verified rows;
- the malformed row and all other data are byte-for-byte unchanged;
- a second apply is a no-op;
- a wrong `--confirm-host` is refused;
- no key, suffix or URI appears in the output.

## 5. Procedure for another deployment (production)

**Do not run step 4 or 6 on production without the owner's explicit approval.**

1. **Find every database that ever ran the AI settings feature.** That means each deployment's `MONGODB_URI`: local, Vercel, Docker hosts, staging.
2. **Back it up first, and protect the backup:**
   - **Atlas M10 or larger:** *Backup → Take Snapshot Now*. Free M0/M2/M5 clusters have no snapshots, so use the next option.
   - **Any cluster:** `mongodump --uri "<uri>" --db farshore --archive=farshore-<date>.archive --gzip`. Type the URI in your own shell; never paste it into a chat or ticket.
   - **Encrypt the archive at rest** (for example `gpg --symmetric --cipher-algo AES256`, or a 7-Zip AES-256 archive with a strong passphrase). Keep it off shared drives and out of the repository. Limit access to the database owner.
   - **Set a retention date** (for example 30 days after the cleanup is verified), then delete the archive and any snapshots taken for this.
   - **Remember that older backups still hold the encrypted keys and the plain four-character suffixes.** Once `FARSHORE_ENCRYPTION_KEY` is destroyed (§6), those ciphertexts can never be decrypted again, which crypto-shreds them in every old backup. Until then, treat the backups and that key as one secret.
3. **Dry run:** `MONGODB_URI="<uri>" npm run db:legacy-ai-keys`. Note the host it prints, the stored-key count and any unrecognised rows.
4. **Apply (with approval):** `MONGODB_URI="<uri>" npm run db:legacy-ai-keys -- --apply --confirm-host <host>`.
5. **Verify:** run the dry run again. `with credential fields` must be 0. Investigate any unrecognised rows by hand.
6. **Optional (with approval):**
   - drop the emptied `aiSettings` collection (`db.aiSettings.drop()` in `mongosh`): the remaining provider and model fields are dead settings for a feature that no longer exists;
   - purge the orphaned Oracle entries: `db.oracleMemory.deleteMany({ kind: { $in: ["turn", "prophecy", "verdict"] } })`.

## 6. Revocation and rotation

| Secret | Action |
|---|---|
| **Provider API keys** that were ever entered into the old AI settings (OpenAI, Groq, OpenRouter) | Revoke them in each provider's dashboard: OpenAI's API keys page, the Groq console's keys page, OpenRouter's key settings. Encryption protected them at rest, but a key that was stored anywhere should be considered exposed to whoever held both a backup and the master key. On a deployment that other players used, the stored keys are theirs: tell those players to revoke them, since the operator cannot. The configured database stored none. |
| **`FARSHORE_ENCRYPTION_KEY`** | Delete it from every environment: host and Vercel environment variables, Docker secrets, CI secrets and any `.env*` file. Never reuse it. Destroying it is what makes old backups' ciphertexts unreadable. |
| **`FARSHORE_API_KEY`**, `FARSHORE_MODEL_URL`, `FARSHORE_MODEL_NAME`, `FARSHORE_RERANK_URL`, `FARSHORE_EMBED_URL`, `FARSHORE_TTS_URL` | Delete them from `.env` (five are set there today) and from every host. The API key only opened the retired notebook model server's tunnel, which no longer runs. If the same value was saved as a Colab or Kaggle secret, delete it there too. |
| **Hugging Face and Kaggle tokens** used by the retired notebooks | They lived in Colab and Kaggle secrets, never in this repository. Revoke any token that was created only for this project. |
| **MongoDB Atlas database user** | Rotate it if the connection string was ever shared (chats, screenshots, CI logs, notebook outputs): create a new user and password with `readWrite` on `farshore` only, update the environments, delete the old user. Keep *Network Access* limited to the hosts that need it. |
| `BETTER_AUTH_SECRET`, Google OAuth client, SMTP password | Not part of the AI feature, so no action unless exposed. Rotating `BETTER_AUTH_SECRET` signs every player out. |

## 7. A note on the rate limiter

`consumeLimit` (`server/lib/rate-limit.ts`) counts requests in fixed wall-clock minutes (`floor(now / 60000)`). Better Auth's sign-in limits use it too, through `customStorage` in `server/lib/auth.ts`. Around a minute boundary a client can therefore make up to twice the per-minute limit: the end of one minute plus the start of the next. This explained an intermittent sign-in test failure: a six-request burst that straddled a boundary was split across two buckets, so the request that should have been refused was allowed. The test now starts its burst well inside a minute.

The product behaviour is unchanged: the limits are abuse brakes, and twice the limit for one moment is acceptable for them. If stricter limits are ever needed, switch to a sliding window, or to a token bucket stored per key.
