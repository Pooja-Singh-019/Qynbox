# Qynbox Email Backend (IMAP Sync)

This backend provides an endpoint-driven IMAP sync engine for email accounts.
It stores account config and message metadata in local SQLite and exposes message
operations for:

- `delete`
- `important`
- `draft`
- `sent`
- `archive`
- `snoozed`

## Files added

- `Backend/email_sync_server.py`
  - Full HTTP API implementation.
  - SQLite schema bootstrap and sync state/message cache storage.
  - IMAP sync + folder resolution for common mailbox aliases.
- `Backend/data/qynbox_email.sqlite`
  - Created automatically on first run.

## Run

From `Backend`:

```bash
python email_sync_server.py
```

Service default: `http://127.0.0.1:8765`

Health:

```http
GET /healthz
```

## API

1. Create email account

```http
POST /v1/email/accounts
```

Body:

```json
{
  "email_address": "you@example.com",
  "imap_host": "imap.example.com",
  "imap_port": 993,
  "imap_ssl": true,
  "username": "you@example.com",
  "password": "your-password-or-app-password",
  "auto_sync_enabled": true,
  "sync_interval_seconds": 300,
  "folder_map": {
    "important": "Important",
    "draft": "Drafts",
    "sent": "Sent",
    "archive": "Archive",
    "deleted": "Trash",
    "snoozed": "Snoozed"
  }
}
```

Qynbox local account example:

```http
POST /v1/qynbox/signup
```

```json
{
  "first_name": "Pooja",
  "last_name": "Sharma",
  "date_of_birth": "1996-04-11",
  "username": "pooja",
  "password": "your-password"
}
```

Use `/v1/qynbox/login` with the same `username` and `password` to connect an existing Qynbox ID.

2. List accounts

```http
GET /v1/email/accounts
```

3. Get one account

```http
GET /v1/email/accounts/{account_id}
```

4. Sync folders for an account

```http
POST /v1/email/accounts/{account_id}/sync
```

Body:

```json
{
  "folders": ["inbox", "important", "draft", "sent", "archive", "deleted", "snoozed"],
  "force_full": true
}
```

`force_full` can be omitted. If omitted, incremental sync uses IMAP UID progress.

5. Read cached messages

```http
GET /v1/email/accounts/{account_id}/messages?folder=inbox&limit=50&offset=0
```

Filter only important:

```http
GET /v1/email/accounts/{account_id}/messages?folder=inbox&is_important=1
```

6. Apply action to one message

```http
POST /v1/email/accounts/{account_id}/messages/action
```

Body:

```json
{
  "provider_message_id": "<same-id-returned-by-sync>",
    "action": "delete|important|draft|sent|archive|snoozed"
}
```

7. Auto-sync status

```http
GET /v1/email/auto-sync/status
```

8. Configure account auto-sync

```http
POST /v1/email/accounts/{account_id}/auto-sync
```

Body:

```json
{
  "enabled": true,
  "sync_interval_seconds": 300
}
```

9. Trigger auto-sync now

```http
POST /v1/email/auto-sync/trigger
```

```json
{
  "force_full": false
}
```

## Action mapping

- `delete` → moves message to resolved `deleted` folder and marks unread = `0`.
- `important` → adds IMAP `\Flagged` flag and stores `is_important=1`.
- `draft` → moves message to resolved `draft` folder.
- `sent` → moves message to resolved `sent` folder.
- `archive` → moves message to resolved `archive` folder.
- `snoozed` → moves message to resolved `snoozed` folder and sets local `is_snoozed=1`.

## Auto-sync behavior

- Server starts a background worker thread by default.
- Auto-sync reads `auto_sync_enabled` and `sync_interval_seconds` from each account row.
- Default global interval is controlled by `QYNBOX_EMAIL_AUTO_SYNC_INTERVAL_SECONDS` (default `300`) and can still be overridden by per-account `sync_interval_seconds`.
- Default folders for auto-sync come from `QYNBOX_EMAIL_AUTO_SYNC_FOLDERS` env var if set; otherwise defaults to:
  `inbox, important, draft, sent, archive, deleted, snoozed`.
- Each worker thread runs IMAP incremental sync (`force_full=false` by default).

## Important notes

- Passwords are only obfuscated using base64 in this implementation.
  For real deployment, replace `_encode_password` / `_decode_password` with your
  secret manager/KMS integration before production use.
- IMAP folder resolution uses default provider fallback names plus optional `folder_map`.
- This implementation is intentionally minimal and can be extended to add webhook/push sync and scheduler-driven background sync.
