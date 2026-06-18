# File: C:\Users\Asus\Music\Pooja Pinescript\Frontend(Pooja)\Qynbox\Backend\email_sync_server.py
"""Email sync backend for IMAP and local Qynbox accounts.

The service stores one email connection config per account and supports:
- full folder sync for inbox/important/draft/sent/archive/deleted/snoozed
- message actions (delete, important, draft, sent, archive, snoozed)
- IMAP password authentication modes plus local Qynbox accounts
- per-account background auto-sync with configurable intervals
- local SQLite cache for message indexes and action history

Run with:
python email_sync_server.py
"""

from __future__ import annotations

import base64
import json
import os
import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from email.header import decode_header
from email.message import Message
from email.parser import BytesParser
from email.utils import parseaddr, parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, Iterable, Optional
from urllib.parse import parse_qs, urlparse, unquote

import imaplib

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "data", "qynbox_email.sqlite")
ENV_PATH = os.path.join(BASE_DIR, ".env")


def _load_local_env_file(path: str = ENV_PATH) -> None:
    """Load simple KEY=VALUE config from Backend/.env without overriding real environment values."""

    try:
        with open(path, "r", encoding="utf-8") as env_file:
            lines = env_file.readlines()
    except FileNotFoundError:
        return
    except OSError as exc:
        raise RuntimeError(f"failed to read local env file {path}: {exc}") from exc

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_local_env_file()

FOLDER_FALLBACK: Dict[str, tuple[str, ...]] = {
    "inbox": ("INBOX",),
    "important": ("Important", "Flagged", "Important Mail", "[Gmail]/Important"),
    "draft": ("Drafts", "[Gmail]/Drafts", "Draft"),
    "sent": ("Sent", "[Gmail]/Sent Mail", "Sent Mail"),
    "archive": ("Archive", "[Gmail]/All Mail", "Archives", "[Gmail]/Archive"),
    "deleted": ("Trash", "[Gmail]/Trash", "Deleted", "[Gmail]/Bin"),
    "snoozed": ("Snoozed", "[Gmail]/Snoozed"),
}

FOLDER_ALIASES: Dict[str, str] = {
    "drafts": "draft",
    "trash": "deleted",
}

ACTIONS = {"delete", "important", "draft", "sent", "archive", "snoozed", "unread", "read", "inbox"}
ACTION_ALIASES: Dict[str, str] = {
    "remove": "delete",
    "trash": "delete",
    "delete_msg": "delete",
    "mark_important": "important",
    "star": "important",
    "mark_read": "read",
    "restore": "inbox",
    "move_to_inbox": "inbox",
}
DEFAULT_FOLDERS = ("inbox", "important", "draft", "sent", "archive", "deleted", "snoozed")
AUTO_SYNC_DEFAULT_INTERVAL_SECONDS = max(60, int(os.getenv("QYNBOX_EMAIL_AUTO_SYNC_INTERVAL_SECONDS", "300")))
AUTO_SYNC_ENABLED_BY_DEFAULT = str(os.getenv("QYNBOX_EMAIL_AUTO_SYNC_ENABLED", "true")).lower() in {"1", "true", "yes", "on"}
AUTO_SYNC_WORKER_THREADS = max(1, int(os.getenv("QYNBOX_EMAIL_AUTO_SYNC_WORKERS", "2")))
SESSION_TTL_SECONDS = max(3600, int(os.getenv("QYNBOX_SESSION_TTL_SECONDS", str(60 * 60 * 24 * 30))))
DB_LOCK = threading.Lock()
AUTO_SYNC_STOP = threading.Event()
AUTO_SYNC_LAST_RUN: Dict[str, float] = {}
AUTO_SYNC_WORKER: Optional[threading.Thread] = None


def _normalize_folder(raw_folder: Optional[str]) -> str:
    base = str(raw_folder or "inbox").strip().lower() or "inbox"
    return FOLDER_ALIASES.get(base, base)


def _normalize_action(raw_action: Optional[str]) -> str:
    value = str(raw_action or "").strip().lower()
    return ACTION_ALIASES.get(value, value)


def _connection_failure_detail(exc: Exception, payload: Dict[str, Any]) -> str:
    raw_detail = str(exc)
    detail = raw_detail.removeprefix("connection_failed:").strip() or raw_detail
    detail_l = detail.lower()
    email_address = str(payload.get("email_address") or "").strip().lower()
    domain = email_address.split("@", 1)[1] if "@" in email_address else ""

    if "authenticationfailed" in detail_l:
        if domain in {"gmail.com", "googlemail.com"}:
            return (
                "Gmail rejected the credentials. Use a Google App Password with 2-Step Verification enabled, "
                "Regular Gmail passwords are not accepted by IMAP."
            )
        if domain in {"outlook.com", "hotmail.com", "live.com"}:
            return (
                "Outlook rejected the credentials. Check the password or use an App Password if MFA is enabled, "
                "then verify IMAP access is enabled in account settings."
            )
        if domain in {"yahoo.com", "ymail.com"}:
            return (
                "Yahoo rejected the credentials. If two-step login is enabled, use an App Password, "
                "and ensure Yahoo IMAP access is enabled."
            )
    return (
        f"Mailbox rejected the credentials for {email_address or 'this address'}. "
        "Verify the password, ensure IMAP is enabled, and retry. "
        f"Provider detail: {detail}"
    )


def _is_qynbox_account(row: sqlite3.Row) -> bool:
    return str(row["auth_type"] or "").strip().lower() == "qynbox"


def _qynbox_username(raw_username: str) -> str:
    value = str(raw_username or "").strip().lower()
    if "@" in value:
        value = value.split("@", 1)[0]
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,29}", value):
        raise ValueError("username must be 3-30 characters using letters, numbers, dot, dash, or underscore")
    return value


def _qynbox_email(raw_username: str) -> str:
    return f"{_qynbox_username(raw_username)}@qynbox.com"


def _utc_iso() -> str:
    return datetime.now(tz=timezone.utc).isoformat()


def _session_expiry_iso() -> str:
    return (datetime.now(tz=timezone.utc) + timedelta(seconds=SESSION_TTL_SECONDS)).isoformat()


def _json(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False, default=str)


def _decode_mime(value: Optional[str]) -> str:
    if not value:
        return ""
    chunks = []
    for fragment, charset in decode_header(value):
        if isinstance(fragment, bytes):
            chunks.append(fragment.decode(charset or "utf-8", errors="replace"))
        else:
            chunks.append(str(fragment))
    return "".join(chunks)


def _parse_flags(raw: str) -> list[str]:
    if not raw:
        return []
    match = re.search(r"FLAGS \(([^)]*)\)", raw, flags=re.IGNORECASE)
    if not match:
        return []
    return [token for token in match.group(1).split() if token]


def _ensure_db() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    with DB_LOCK:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS email_accounts (
              id TEXT PRIMARY KEY,
              email_address TEXT NOT NULL UNIQUE,
              imap_host TEXT NOT NULL,
              imap_port INTEGER NOT NULL DEFAULT 993,
              imap_ssl INTEGER NOT NULL DEFAULT 1,
              auth_type TEXT NOT NULL DEFAULT 'password',
              first_name TEXT,
              last_name TEXT,
              date_of_birth TEXT,
              display_name TEXT,
              auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
              sync_interval_seconds INTEGER NOT NULL DEFAULT 300,
              username TEXT NOT NULL,
              password_cipher TEXT NOT NULL,
              folder_map TEXT NOT NULL DEFAULT '{}',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sync_state (
              account_id TEXT NOT NULL,
              logical_folder TEXT NOT NULL,
              last_uid INTEGER NOT NULL DEFAULT 0,
              last_synced_at TEXT NOT NULL,
              PRIMARY KEY(account_id, logical_folder),
              FOREIGN KEY(account_id) REFERENCES email_accounts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS email_messages (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              account_id TEXT NOT NULL,
              provider_message_id TEXT NOT NULL,
              message_uid INTEGER,
              logical_folder TEXT NOT NULL,
              imap_folder TEXT NOT NULL,
              subject TEXT,
              sender TEXT,
              recipients TEXT,
              snippet TEXT,
              body_text TEXT,
              received_at TEXT,
              flags TEXT,
              is_important INTEGER NOT NULL DEFAULT 0,
              is_unread INTEGER NOT NULL DEFAULT 1,
              is_snoozed INTEGER NOT NULL DEFAULT 0,
              labels_json TEXT NOT NULL DEFAULT '[]',
              synced_at TEXT NOT NULL,
              raw_headers TEXT,
              UNIQUE(account_id, provider_message_id),
              FOREIGN KEY(account_id) REFERENCES email_accounts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS actions_log (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              account_id TEXT NOT NULL,
              provider_message_id TEXT NOT NULL,
              action TEXT NOT NULL,
              logical_folder TEXT,
              executed_at TEXT NOT NULL,
              result TEXT,
              FOREIGN KEY(account_id) REFERENCES email_accounts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS user_sessions (
              token TEXT PRIMARY KEY,
              account_id TEXT NOT NULL,
              created_at TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              FOREIGN KEY(account_id) REFERENCES email_accounts(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_messages_account_folder
              ON email_messages(account_id, logical_folder);
            CREATE INDEX IF NOT EXISTS idx_sessions_account
              ON user_sessions(account_id, expires_at);
            """
        )
        _ensure_account_columns(conn, "email_accounts", {
            "auth_type": "TEXT NOT NULL DEFAULT 'password'",
            "first_name": "TEXT",
            "last_name": "TEXT",
            "date_of_birth": "TEXT",
            "display_name": "TEXT",
            "profile_image": "TEXT",
            "timezone_name": "TEXT NOT NULL DEFAULT 'UTC'",
            "theme_pref": "TEXT NOT NULL DEFAULT 'system'",
            "notification_pref": "TEXT NOT NULL DEFAULT 'all'",
            "auto_sync_enabled": "INTEGER NOT NULL DEFAULT 1",
            "sync_interval_seconds": "INTEGER NOT NULL DEFAULT 300",
        })
        _ensure_message_columns(conn)
        conn.commit()
    return conn


def _ensure_account_columns(conn: sqlite3.Connection, table_name: str, expected: Dict[str, str]) -> None:
    """Add new account columns to older database files without destructive migration."""

    existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table_name})").fetchall()}
    for name, ddl in expected.items():
        if name not in existing:
            conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {name} {ddl}")


def _ensure_message_columns(conn: sqlite3.Connection) -> None:
    """Add non-destructive message columns to older database files."""

    existing = {row[1] for row in conn.execute("PRAGMA table_info(email_messages)").fetchall()}
    if "body_text" not in existing:
        conn.execute("ALTER TABLE email_messages ADD COLUMN body_text TEXT")
    if "labels_json" not in existing:
        conn.execute("ALTER TABLE email_messages ADD COLUMN labels_json TEXT NOT NULL DEFAULT '[]'")


def _encode_password(raw: str) -> str:
    return base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii")


def _decode_password(encoded: str) -> str:
    return base64.urlsafe_b64decode(encoded.encode("ascii")).decode("utf-8")


class IMAPMailboxSync:
    """Handle IMAP sync operations for one account."""

    def __init__(self, account: sqlite3.Row, folder_map: Dict[str, str], db_conn: sqlite3.Connection) -> None:
        self.account = account
        self.folder_map = folder_map
        self.db = db_conn
        self.conn: Optional[imaplib.IMAP4] = None

    def __enter__(self) -> "IMAPMailboxSync":
        self._open()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if self.conn is not None:
            try:
                self.conn.logout()
            except Exception:
                try:
                    self.conn.close()
                except Exception:
                    pass
            self.conn = None

    def _open(self) -> None:
        if self.conn is not None:
            return
        password = _decode_password(self.account["password_cipher"])
        if self.account["imap_ssl"]:
            self.conn = imaplib.IMAP4_SSL(self.account["imap_host"], int(self.account["imap_port"]))
        else:
            self.conn = imaplib.IMAP4(self.account["imap_host"], int(self.account["imap_port"]))
        self.conn.login(self.account["username"], password)

    def list_folders(self) -> list[str]:
        assert self.conn is not None
        status, data = self.conn.list()
        if status != "OK":
            raise RuntimeError(f"imap list failed: {status}")
        folders = []
        for entry in data or []:
            if not isinstance(entry, (bytes, bytearray)):
                continue
            text = entry.decode("utf-8", errors="replace").strip()
            match = re.search(r'"([^"]+)"\s*$', text)
            if match:
                folder = match.group(1)
            else:
                folder = text
            if folder and folder not in folders:
                folders.append(folder)
        return folders

    def resolve_folder(self, logical_folder: str, available: Iterable[str]) -> str:
        configured_map = (self.folder_map.get(logical_folder, "") or "").strip()
        available_map = {name.lower(): name for name in available}

        if configured_map and configured_map.lower() in available_map:
            return available_map[configured_map.lower()]

        for candidate in FOLDER_FALLBACK.get(logical_folder, ()):
            if candidate.lower() in available_map:
                return available_map[candidate.lower()]

        if logical_folder.lower() in available_map:
            return available_map[logical_folder.lower()]

        return configured_map or logical_folder

    def ensure_folder(self, folder: str) -> str:
        assert self.conn is not None
        available = self.list_folders()
        lower = {name.lower() for name in available}
        if folder.lower() in lower:
            return next(name for name in available if name.lower() == folder.lower())
        status, _ = self.conn.create(folder)
        if status not in {"OK", "OK (Success)"}:
            # Server may return NO for existing mailbox; continue and let caller decide.
            if status != "NO":
                raise RuntimeError(f"imap create failed: {status}")
        available = self.list_folders()
        if folder.lower() not in {name.lower() for name in available}:
            raise RuntimeError(f"could not ensure folder exists: {folder}")
        return folder

    def select_folder(self, folder: str) -> None:
        assert self.conn is not None
        status, _ = self.conn.select(f'"{folder}"')
        if status != "OK":
            raise RuntimeError(f"imap select failed: {status}")

    def _parse_date(self, msg: Message) -> Optional[str]:
        date_raw = msg["Date"]
        if not date_raw:
            return None
        parsed = parsedate_to_datetime(date_raw)
        if parsed is None:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc).isoformat()

    def sync_folder(self, logical_folder: str, force_full: bool = False) -> int:
        folders = self.list_folders()
        imap_folder = self.resolve_folder(logical_folder, folders)
        if imap_folder not in folders:
            imap_folder = self.ensure_folder(imap_folder)
        self.select_folder(imap_folder)

        state = _get_sync_state(self.db, self.account["id"], logical_folder)
        criteria = "ALL"
        if not force_full and state["last_uid"] > 0:
            criteria = f"UID {state['last_uid'] + 1}:*"
        status, search_data = self.conn.uid("SEARCH", None, criteria)
        if status != "OK" or not search_data or not search_data[0]:
            return 0

        if isinstance(search_data[0], str):
            uid_list = search_data[0].split()
        else:
            uid_list = search_data[0].decode("utf-8", errors="replace").split()
        if not uid_list:
            return 0

        highest = state["last_uid"]
        for uid in uid_list:
            if not uid.isdigit():
                continue
            status, fetched = self.conn.uid("FETCH", uid, "(FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO CC BCC SUBJECT DATE MESSAGE-ID)] INTERNALDATE)")
            if status != "OK" or not fetched:
                continue

            raw_flags = ""
            headers = b""
            for element in fetched:
                if not isinstance(element, tuple) or len(element) != 2:
                    continue
                if isinstance(element[0], (bytes, bytearray)):
                    raw_flags = element[0].decode("utf-8", errors="replace")
                if isinstance(element[1], (bytes, bytearray)):
                    headers = bytes(element[1])
            if not headers:
                continue

            msg = BytesParser().parsebytes(headers)
            subject = _decode_mime(msg["Subject"]) if msg["Subject"] else ""
            sender = _decode_mime(parseaddr(msg["From"])[0]) if msg["From"] else ""
            if not sender:
                sender = msg.get("From", "")
            recipients = [x.strip() for x in (msg.get_all("To", []) or [])]
            recipients = ", ".join(_decode_mime(r) for r in recipients)
            message_id = msg.get("Message-ID") or f"{self.account['id']}::{logical_folder}::{uid}"
            flags = _parse_flags(raw_flags)
            is_unread = 0 if "\\Seen" in flags else 1
            is_important = 1 if "\\Flagged" in flags else 0
            snippet = (subject or msg.get("Subject", ""))[:180]

            payload = {
                "account_id": self.account["id"],
                "provider_message_id": message_id.strip(),
                "message_uid": int(uid),
                "logical_folder": logical_folder,
                "imap_folder": imap_folder,
                "subject": subject,
                "sender": sender,
                "recipients": recipients,
                "snippet": snippet,
                "received_at": self._parse_date(msg),
                "flags": _json(flags),
                "is_important": is_important,
                "is_unread": is_unread,
                "is_snoozed": 1 if logical_folder == "snoozed" else 0,
                "labels_json": "[]",
                "synced_at": _utc_iso(),
                "raw_headers": headers.decode("utf-8", errors="replace")[:2000],
                "body_text": "",
            }

            with DB_LOCK:
                self.db.execute(
                    """
                    INSERT INTO email_messages (
                      account_id, provider_message_id, message_uid, logical_folder, imap_folder,
                      subject, sender, recipients, snippet, received_at, flags, is_important,
                      is_unread, is_snoozed, labels_json, synced_at, raw_headers, body_text
                    ) VALUES (
                      :account_id, :provider_message_id, :message_uid, :logical_folder, :imap_folder,
                      :subject, :sender, :recipients, :snippet, :received_at, :flags, :is_important,
                      :is_unread, :is_snoozed, :labels_json, :synced_at, :raw_headers, :body_text
                    )
                    ON CONFLICT(account_id, provider_message_id) DO UPDATE SET
                      message_uid = excluded.message_uid,
                      logical_folder = excluded.logical_folder,
                      imap_folder = excluded.imap_folder,
                      subject = excluded.subject,
                      sender = excluded.sender,
                      recipients = excluded.recipients,
                      snippet = excluded.snippet,
                      received_at = excluded.received_at,
                      flags = excluded.flags,
                      is_important = excluded.is_important,
                      is_unread = excluded.is_unread,
                      is_snoozed = excluded.is_snoozed,
                      labels_json = excluded.labels_json,
                      synced_at = excluded.synced_at,
                      raw_headers = excluded.raw_headers,
                      body_text = excluded.body_text
                    """,
                    payload,
                )
                self.db.commit()

            u = int(uid)
            if u > highest:
                highest = u

        if highest > state["last_uid"]:
            _set_sync_state(self.db, self.account["id"], logical_folder, highest)
        return len(uid_list)

    def set_flag(self, uid: int, flag: str, enable: bool) -> None:
        assert self.conn is not None
        op = "+FLAGS.SILENT" if enable else "-FLAGS.SILENT"
        self.conn.uid("STORE", str(uid), op, f"({flag})")

    def move(self, uid: int, source_logical: str, target_logical: str) -> str:
        folders = self.list_folders()
        source = self.resolve_folder(source_logical, folders)
        target = self.resolve_folder(target_logical, folders)
        if target not in folders:
            target = self.ensure_folder(target)

        if source.lower() != target.lower():
            self.select_folder(source)
            status, _ = self.conn.uid("COPY", str(uid), target)
            if status != "OK":
                raise RuntimeError(f"imap copy failed: {status}")
            self.conn.uid("STORE", str(uid), "+FLAGS.SILENT", "(\\Deleted)")
            self.conn.expunge()
        return target

    def permanent_delete(self, uid: int, source_logical: str) -> None:
        assert self.conn is not None
        folders = self.list_folders()
        source = self.resolve_folder(source_logical, folders)
        if source not in folders:
            raise RuntimeError(f"source folder unavailable: {source_logical}")
        self.conn.select(source)
        self.conn.uid("STORE", str(uid), "+FLAGS.SILENT", "(\\Deleted)")
        self.conn.expunge()


def _sanitize_account_rows(rows: Iterable[sqlite3.Row]) -> list[dict[str, Any]]:
    items = []
    for row in rows:
        item = dict(row)
        item.pop("password_cipher", None)
        if "folder_map" in item:
            try:
                item["folder_map"] = json.loads(item["folder_map"])
            except Exception:
                item["folder_map"] = {}
        items.append(item)
    return items


def _get_sync_state(conn: sqlite3.Connection, account_id: str, logical_folder: str) -> Dict[str, Any]:
    row = conn.execute(
        "SELECT last_uid, last_synced_at FROM sync_state WHERE account_id = ? AND logical_folder = ?",
        (account_id, logical_folder),
    ).fetchone()
    if row is None:
        return {"last_uid": 0, "last_synced_at": None}
    return {"last_uid": int(row["last_uid"]), "last_synced_at": row["last_synced_at"]}


def _set_sync_state(conn: sqlite3.Connection, account_id: str, logical_folder: str, last_uid: int) -> None:
    with DB_LOCK:
        conn.execute(
            """
            INSERT INTO sync_state (account_id, logical_folder, last_uid, last_synced_at)
            VALUES (:account_id, :logical_folder, :last_uid, :last_synced_at)
            ON CONFLICT(account_id, logical_folder) DO UPDATE SET
              last_uid = excluded.last_uid,
              last_synced_at = excluded.last_synced_at
            """,
            {
                "account_id": account_id,
                "logical_folder": logical_folder,
                "last_uid": int(last_uid),
                "last_synced_at": _utc_iso(),
            },
        )
        conn.commit()


def create_account(conn: sqlite3.Connection, payload: Dict[str, Any]) -> str:
    required = {"email_address", "imap_host", "username", "password"}
    email_payload = {k.lower(): v for k, v in payload.items() if isinstance(k, str)}
    auth_type = str(email_payload.get("auth_type", "password")).strip().lower()
    if auth_type == "qynbox":
        required = {"email_address", "username", "password"}
        if not required.issubset(email_payload):
            missing = ", ".join(sorted(required - email_payload.keys()))
            raise ValueError(f"missing required fields: {missing}")
    else:
        required = {"email_address", "imap_host", "username", "password"}
        if not required.issubset(email_payload):
            missing = ", ".join(sorted(required - email_payload.keys()))
            raise ValueError(f"missing required fields: {missing}")
        auth_type = "password"

    folder_map = email_payload.get("folder_map") or {}
    if not isinstance(folder_map, dict):
        raise ValueError("folder_map must be an object")

    account_id = __import__("uuid").uuid4().hex
    row = {
        "id": account_id,
        "email_address": str(email_payload["email_address"]).strip(),
        "imap_host": str(email_payload.get("imap_host", "local.qynbox")).strip(),
        "imap_port": int(email_payload.get("imap_port", 993)),
        "imap_ssl": 1 if str(email_payload.get("imap_ssl", "true")).lower() in {"1", "true", "yes", "on"} else 0,
        "auth_type": auth_type,
        "first_name": str(email_payload.get("first_name", "")).strip(),
        "last_name": str(email_payload.get("last_name", "")).strip(),
        "date_of_birth": str(email_payload.get("date_of_birth", "")).strip(),
        "display_name": str(email_payload.get("display_name", "")).strip(),
        "profile_image": str(email_payload.get("profile_image", "")).strip(),
        "timezone_name": str(email_payload.get("timezone_name", "UTC")).strip() or "UTC",
        "theme_pref": str(email_payload.get("theme_pref", "system")).strip().lower() or "system",
        "notification_pref": str(email_payload.get("notification_pref", "all")).strip().lower() or "all",
        "auto_sync_enabled": 1 if str(email_payload.get("auto_sync_enabled", "false" if auth_type == "qynbox" else "true")).lower() in {"1", "true", "yes", "on"} else 0,
        "sync_interval_seconds": int(email_payload.get("sync_interval_seconds", AUTO_SYNC_DEFAULT_INTERVAL_SECONDS)),
        "username": str(email_payload["username"]).strip(),
        "password_cipher": _encode_password(str(email_payload.get("password", ""))),
        "folder_map": _json(folder_map),
        "created_at": _utc_iso(),
        "updated_at": _utc_iso(),
    }

    if not row["email_address"] or not row["imap_host"] or not row["username"]:
        raise ValueError("email_address, imap_host, username cannot be empty")
    if row["imap_port"] <= 0:
        raise ValueError("imap_port must be a positive integer")

    with DB_LOCK:
        conn.execute(
        """
            INSERT INTO email_accounts (
              id, email_address, imap_host, imap_port, imap_ssl,
              auth_type,
              first_name, last_name, date_of_birth, display_name, profile_image, timezone_name, theme_pref, notification_pref,
              auto_sync_enabled, sync_interval_seconds, username, password_cipher, folder_map, created_at, updated_at
            ) VALUES (
              :id, :email_address, :imap_host, :imap_port, :imap_ssl,
              :auth_type,
              :first_name, :last_name, :date_of_birth, :display_name, :profile_image, :timezone_name, :theme_pref, :notification_pref,
              :auto_sync_enabled, :sync_interval_seconds, :username, :password_cipher, :folder_map, :created_at, :updated_at
            )
            """,
            row,
        )
        conn.commit()

    if auth_type != "qynbox":
        # Validate external mailbox credentials now; remove row on failure to keep DB clean.
        test_account = conn.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
        try:
            with IMAPMailboxSync(test_account, folder_map, conn) as _:
                pass
        except Exception as exc:
            with DB_LOCK:
                conn.execute("DELETE FROM email_accounts WHERE id = ?", (account_id,))
                conn.commit()
            raise RuntimeError(f"connection_failed: {exc}") from exc

    return account_id


def _split_full_name(raw_name: str) -> tuple[str, str]:
    parts = [part for part in str(raw_name or "").strip().split() if part]
    if not parts:
        raise ValueError("full_name is required")
    if len(parts) == 1:
        return parts[0], ""
    return parts[0], " ".join(parts[1:])


def update_account_settings(conn: sqlite3.Connection, account_id: str, payload: Dict[str, Any]) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
    if row is None:
        raise LookupError("account_not_found")

    full_name = str(payload.get("full_name", "")).strip()
    first_name, last_name = _split_full_name(full_name)
    display_name = full_name
    profile_image = str(payload.get("profile_image", "")).strip()
    timezone_name = str(payload.get("timezone_name", "")).strip() or str(row["timezone_name"] or "UTC")
    theme_pref = str(payload.get("theme", row["theme_pref"] or "system")).strip().lower() or "system"
    notification_pref = str(payload.get("notification_preference", row["notification_pref"] or "all")).strip().lower() or "all"
    if theme_pref not in {"system", "light", "dark"}:
        raise ValueError("theme must be system, light, or dark")
    if notification_pref not in {"all", "important", "none"}:
        raise ValueError("notification_preference must be all, important, or none")

    password_raw = str(payload.get("password", "") or "")
    password_cipher = row["password_cipher"]
    if password_raw.strip():
        if len(password_raw) < 4:
            raise ValueError("password must be at least 4 characters")
        password_cipher = _encode_password(password_raw)

    with DB_LOCK:
        conn.execute(
            """
            UPDATE email_accounts
            SET first_name = ?, last_name = ?, display_name = ?, profile_image = ?,
                timezone_name = ?, theme_pref = ?, notification_pref = ?, password_cipher = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                first_name,
                last_name,
                display_name,
                profile_image,
                timezone_name,
                theme_pref,
                notification_pref,
                password_cipher,
                _utc_iso(),
                account_id,
            ),
        )
        conn.commit()

    updated = conn.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
    if updated is None:
        raise LookupError("account_not_found")
    return _sanitize_account_rows([updated])[0]


def create_session(conn: sqlite3.Connection, account_id: str) -> str:
    token = secrets.token_urlsafe(32)
    with DB_LOCK:
        conn.execute("DELETE FROM user_sessions WHERE account_id = ?", (account_id,))
        conn.execute(
            "INSERT INTO user_sessions (token, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (token, account_id, _utc_iso(), _session_expiry_iso()),
        )
        conn.commit()
    return token


def session_account(conn: sqlite3.Connection, token: str) -> Optional[sqlite3.Row]:
    if not token:
        return None
    return conn.execute(
        """
        SELECT a.*
        FROM user_sessions s
        JOIN email_accounts a ON a.id = s.account_id
        WHERE s.token = ? AND s.expires_at > ?
        """,
        (token, _utc_iso()),
    ).fetchone()


def _qynbox_sender_label(row: sqlite3.Row) -> str:
    display = str(row["display_name"] or row["email_address"]).strip()
    return f"{display} <{row['email_address']}>"


def _qynbox_recipient_list(raw_to: Any) -> List[str]:
    if isinstance(raw_to, str):
        raw_to = [item.strip() for item in raw_to.split(",") if item.strip()]
    if not isinstance(raw_to, list):
        raw_to = []
    recipients = []
    for item in raw_to:
        value = str(item).strip()
        if not value:
            continue
        if "@" not in value:
            value = f"{value}@qynbox.com"
        recipients.append(value.lower())
    return recipients


def _parse_labels_json(raw: Any) -> List[str]:
    try:
        labels = json.loads(raw or "[]") if not isinstance(raw, list) else raw
    except Exception:
        labels = []
    if not isinstance(labels, list):
        return []
    seen = set()
    cleaned = []
    for item in labels:
        label = str(item).strip()
        if not label or label in seen:
            continue
        seen.add(label)
        cleaned.append(label)
    return cleaned


def _insert_local_message(
    conn: sqlite3.Connection,
    account_id: str,
    provider_message_id: str,
    logical_folder: str,
    sender: str,
    recipients: str,
    subject: str,
    body: str,
    received_at: str,
    is_unread: int,
) -> None:
    payload = {
        "account_id": account_id,
        "provider_message_id": provider_message_id,
        "message_uid": None,
        "logical_folder": logical_folder,
        "imap_folder": logical_folder,
        "subject": subject,
        "sender": sender,
        "recipients": recipients,
        "snippet": (body or subject or "(No content)")[:180],
        "body_text": body,
        "received_at": received_at,
        "flags": "[]",
        "is_important": 0,
        "is_unread": is_unread,
        "is_snoozed": 0,
        "labels_json": "[]",
        "synced_at": _utc_iso(),
        "raw_headers": body,
    }
    conn.execute(
        """
        INSERT INTO email_messages (
          account_id, provider_message_id, message_uid, logical_folder, imap_folder,
          subject, sender, recipients, snippet, received_at, flags, is_important,
          is_unread, is_snoozed, labels_json, synced_at, raw_headers, body_text
        ) VALUES (
          :account_id, :provider_message_id, :message_uid, :logical_folder, :imap_folder,
          :subject, :sender, :recipients, :snippet, :received_at, :flags, :is_important,
          :is_unread, :is_snoozed, :labels_json, :synced_at, :raw_headers, :body_text
        )
        ON CONFLICT(account_id, provider_message_id) DO NOTHING
        """,
        payload,
    )


def send_qynbox_message(conn: sqlite3.Connection, sender_account_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    sender = conn.execute("SELECT * FROM email_accounts WHERE id = ?", (sender_account_id,)).fetchone()
    if sender is None:
        raise ValueError("sender account not found")
    if not _is_qynbox_account(sender):
        raise ValueError("local send is supported only for Qynbox IDs")

    raw_to = payload.get("to") or payload.get("recipients") or []
    recipients = _qynbox_recipient_list(raw_to)
    if not recipients:
        raise ValueError("at least one recipient is required")

    recipient_emails = [_qynbox_email(item) for item in recipients]
    placeholders = ",".join("?" for _ in recipient_emails)
    recipient_rows = conn.execute(
        f"SELECT * FROM email_accounts WHERE LOWER(email_address) IN ({placeholders}) AND auth_type = 'qynbox'",
        tuple(email.lower() for email in recipient_emails),
    ).fetchall()
    found = {str(row["email_address"]).lower(): row for row in recipient_rows}
    missing = [email for email in recipient_emails if email.lower() not in found]
    if missing:
        raise ValueError(f"unknown Qynbox recipient(s): {', '.join(missing)}")

    subject = str(payload.get("subject") or "").strip()
    body = str(payload.get("body") or "").strip()
    if not subject:
        raise ValueError("subject is required")
    if not body:
        raise ValueError("body is required before send")
    draft_id = str(payload.get("draft_id") or "").strip()
    now = _utc_iso()
    thread_id = secrets.token_urlsafe(12)
    sender_label = _qynbox_sender_label(sender)
    recipients_text = ", ".join(recipient_emails)

    with DB_LOCK:
        if draft_id:
            conn.execute(
                "DELETE FROM email_messages WHERE account_id = ? AND provider_message_id = ? AND logical_folder = 'draft'",
                (sender_account_id, draft_id),
            )
        _insert_local_message(
            conn,
            str(sender["id"]),
            f"local:{thread_id}:sent:{sender['id']}",
            "sent",
            sender_label,
            recipients_text,
            subject,
            body,
            now,
            0,
        )
        for recipient in recipient_rows:
            _insert_local_message(
                conn,
                str(recipient["id"]),
                f"local:{thread_id}:inbox:{recipient['id']}",
                "inbox",
                sender_label,
                str(recipient["email_address"]),
                subject,
                body,
                now,
                1,
            )
        conn.commit()

    return {"message_id": f"local:{thread_id}", "recipients": recipient_emails, "subject": subject}


def save_qynbox_draft(conn: sqlite3.Connection, sender_account_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    sender = conn.execute("SELECT * FROM email_accounts WHERE id = ?", (sender_account_id,)).fetchone()
    if sender is None:
        raise ValueError("sender account not found")
    if not _is_qynbox_account(sender):
        raise ValueError("local drafts are supported only for Qynbox IDs")

    raw_to = payload.get("to") or payload.get("recipients") or []
    recipients = _qynbox_recipient_list(raw_to)
    subject = str(payload.get("subject") or "(No subject)").strip() or "(No subject)"
    body = str(payload.get("body") or "").strip()
    draft_id = str(payload.get("draft_id") or "").strip() or f"local:{secrets.token_urlsafe(12)}:draft:{sender['id']}"
    now = _utc_iso()
    sender_label = _qynbox_sender_label(sender)
    recipients_text = ", ".join(recipients)

    row = {
        "account_id": str(sender["id"]),
        "provider_message_id": draft_id,
        "message_uid": None,
        "logical_folder": "draft",
        "imap_folder": "draft",
        "subject": subject,
        "sender": sender_label,
        "recipients": recipients_text,
        "snippet": (body or subject or "(No content)")[:180],
        "body_text": body,
        "received_at": now,
        "flags": "[]",
        "is_important": 0,
        "is_unread": 0,
        "is_snoozed": 0,
        "labels_json": "[]",
        "synced_at": now,
        "raw_headers": body,
    }
    with DB_LOCK:
        conn.execute(
            """
            INSERT INTO email_messages (
              account_id, provider_message_id, message_uid, logical_folder, imap_folder,
              subject, sender, recipients, snippet, body_text, received_at, flags, is_important,
              is_unread, is_snoozed, labels_json, synced_at, raw_headers
            ) VALUES (
              :account_id, :provider_message_id, :message_uid, :logical_folder, :imap_folder,
              :subject, :sender, :recipients, :snippet, :body_text, :received_at, :flags, :is_important,
              :is_unread, :is_snoozed, :labels_json, :synced_at, :raw_headers
            )
            ON CONFLICT(account_id, provider_message_id) DO UPDATE SET
              message_uid = excluded.message_uid,
              logical_folder = excluded.logical_folder,
              imap_folder = excluded.imap_folder,
              subject = excluded.subject,
              sender = excluded.sender,
              recipients = excluded.recipients,
              snippet = excluded.snippet,
              body_text = excluded.body_text,
              received_at = excluded.received_at,
              flags = excluded.flags,
              is_important = excluded.is_important,
              is_unread = excluded.is_unread,
              is_snoozed = excluded.is_snoozed,
              labels_json = excluded.labels_json,
              synced_at = excluded.synced_at,
              raw_headers = excluded.raw_headers
            """,
            row,
        )
        conn.commit()

    return {"draft_id": draft_id, "recipients": recipients, "subject": subject}


def _parse_auto_sync_folders() -> list[str]:
    raw = os.getenv("QYNBOX_EMAIL_AUTO_SYNC_FOLDERS", "").strip()
    if not raw:
        return list(DEFAULT_FOLDERS)
    folders = []
    for item in raw.split(","):
        folder = _normalize_folder(item)
        if folder:
            folders.append(folder)
    return folders or list(DEFAULT_FOLDERS)


def _sync_account_once(account_id: str, force_full: bool = False) -> tuple[str, Dict[str, Any]]:
    conn = _ensure_db()
    try:
        row = conn.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
        if row is None or not int(row["auto_sync_enabled"]):
            return account_id, {"skipped": "disabled"}
        if _is_qynbox_account(row):
            return account_id, {"skipped": "local_qynbox_account"}
        if not row["imap_host"] or not row["username"]:
            return account_id, {"skipped": "invalid_account"}

        try:
            folder_map = json.loads(row["folder_map"] or "{}")
        except Exception:
            folder_map = {}

        results: Dict[str, int] = {}
        with IMAPMailboxSync(row, folder_map, conn) as client:
            for logical in _parse_auto_sync_folders():
                if logical not in FOLDER_FALLBACK and logical not in folder_map:
                    continue
                try:
                    results[logical] = client.sync_folder(logical, force_full=force_full)
                except Exception as exc:
                    results[f"{logical}_error"] = 1

        now = time.time()
        AUTO_SYNC_LAST_RUN[account_id] = now
        with DB_LOCK:
            conn.execute(
                "UPDATE email_accounts SET updated_at = ? WHERE id = ?",
                (_utc_iso(), account_id),
            )
            conn.commit()
        return account_id, results
    finally:
        conn.close()


def _run_all_accounts_auto_sync(force_full: bool = False) -> Dict[str, Any]:
    conn = _ensure_db()
    try:
        enabled = conn.execute(
            "SELECT id, sync_interval_seconds, auto_sync_enabled FROM email_accounts WHERE auto_sync_enabled = 1"
        ).fetchall()
        now = time.time()
        target_accounts = []
        for row in enabled:
            interval = max(60, int(row["sync_interval_seconds"] or AUTO_SYNC_DEFAULT_INTERVAL_SECONDS))
            last = AUTO_SYNC_LAST_RUN.get(row["id"], 0)
            if now - last >= interval:
                target_accounts.append((row["id"], interval))

        summary: Dict[str, Any] = {"started": 0, "completed": 0, "failed": 0, "details": {}}
        if not target_accounts:
            return summary

        summary["started"] = len(target_accounts)
        with ThreadPoolExecutor(max_workers=min(AUTO_SYNC_WORKER_THREADS, len(target_accounts))) as pool:
            futures = {}
            for account_id, _interval in target_accounts:
                futures[pool.submit(_sync_account_once, account_id, force_full)] = account_id
            for future in futures:
                account_id = futures[future]
                try:
                    _aid, details = future.result()
                    summary["completed"] += 1
                    summary["details"][_aid] = details
                except Exception as exc:
                    summary["failed"] += 1
                    summary["details"][account_id] = {"error": str(exc)}
        return summary
    finally:
        conn.close()


def _auto_sync_worker_loop() -> None:
    while not AUTO_SYNC_STOP.is_set():
        try:
            _run_all_accounts_auto_sync(force_full=False)
        except Exception:
            pass
        wait_interval = max(60, AUTO_SYNC_DEFAULT_INTERVAL_SECONDS)
        AUTO_SYNC_STOP.wait(wait_interval)
        if AUTO_SYNC_STOP.is_set():
            break
    return


def _start_auto_sync_worker() -> None:
    if not AUTO_SYNC_ENABLED_BY_DEFAULT:
        return
    global AUTO_SYNC_WORKER
    if AUTO_SYNC_WORKER and AUTO_SYNC_WORKER.is_alive():
        return
    AUTO_SYNC_STOP.clear()
    worker = threading.Thread(target=_auto_sync_worker_loop, name="qynbox-email-autosync", daemon=True)
    AUTO_SYNC_WORKER = worker
    worker.start()


class EmailAPIHandler(BaseHTTPRequestHandler):
    """HTTP request handler."""

    server_version = "EmailSyncBackend/1.0"
    protocol_version = "HTTP/1.1"

    @property
    def db(self) -> sqlite3.Connection:
        if not hasattr(self, "_conn"):
            self._conn = _ensure_db()
        return self._conn

    def _send(self, status: int, payload: Any) -> None:
        body = _json(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self._send_cors_headers()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_html(self, status: int, body: str) -> None:
        payload = (body or "").encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self._send_cors_headers()
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _send_cors_headers(self) -> None:
        allowed_origin = os.getenv("QYNBOX_CORS_ALLOW_ORIGIN", "*")
        self.send_header("Access-Control-Allow-Origin", allowed_origin)
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8", errors="replace")
        if not raw:
            return {}
        try:
            return json.loads(raw)
        except Exception:
            return {}

    def _bearer_token(self) -> str:
        header = str(self.headers.get("Authorization") or "").strip()
        if not header.lower().startswith("bearer "):
            return ""
        return header[7:].strip()

    def _require_session(self) -> Optional[sqlite3.Row]:
        token = self._bearer_token()
        if not token:
            self._send(401, {"ok": False, "error": "auth_required", "detail": "Authorization bearer token required."})
            return None
        row = session_account(self.db, token)
        if row is None:
            self._send(401, {"ok": False, "error": "invalid_session", "detail": "Session is missing, expired, or invalid."})
            return None
        return row

    def _require_account_access(self, account_id: str) -> Optional[sqlite3.Row]:
        session_row = self._require_session()
        if session_row is None:
            return None
        if str(session_row["id"]) != str(account_id):
            self._send(403, {"ok": False, "error": "forbidden", "detail": "You can access only your own Qynbox data."})
            return None
        return session_row

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        if path == "/healthz":
            self._send(200, {"ok": True, "service": "qynbox-email-backend", "now": _utc_iso()})
            return

        if path == "/v1/email/accounts":
            session_row = self._require_session()
            if session_row is None:
                return
            self._send(200, {"ok": True, "accounts": _sanitize_account_rows([session_row])})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            row = self.db.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
            if row is None:
                self._send(404, {"ok": False, "error": "account_not_found"})
                return
            self._send(200, {"ok": True, "account": _sanitize_account_rows([row])[0]})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/messages$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            folder = (query.get("folder", ["inbox"])[0] or "inbox").lower().strip()
            folder = _normalize_folder(folder)
            try:
                limit = int(query.get("limit", ["50"])[0])
            except Exception:
                limit = 50
            try:
                offset = int(query.get("offset", ["0"])[0])
            except Exception:
                offset = 0
            limit = min(200, max(1, limit))
            offset = max(0, offset)
            is_important = query.get("is_important", [None])[0]

            sql = (
                "SELECT provider_message_id, message_uid, logical_folder, imap_folder, subject, sender, recipients, "
                "snippet, body_text, received_at, is_important, is_unread, is_snoozed, labels_json, synced_at "
                "FROM email_messages WHERE account_id = ?"
            )
            params: list[object] = [account_id]
            if folder == "important":
                sql += " AND is_important = 1 AND logical_folder != 'deleted'"
            else:
                sql += " AND logical_folder = ?"
                params.append(folder)
                if is_important is not None:
                    sql += " AND is_important = 1"
            sql += " ORDER BY COALESCE(received_at, synced_at) DESC LIMIT ? OFFSET ?"
            params.extend([limit, offset])
            rows = self.db.execute(sql, tuple(params)).fetchall()
            self._send(
                200,
                {
                    "ok": True,
                    "folder": folder,
                    "messages": [dict(row) for row in rows],
                },
            )
            return

        if path == "/v1/email/auto-sync/status":
            session_row = self._require_session()
            if session_row is None:
                return
            rows = self.db.execute(
                """
                SELECT id, email_address, auto_sync_enabled, sync_interval_seconds, updated_at
                FROM email_accounts
                WHERE id = ?
                """
                ,
                (str(session_row["id"]),),
            ).fetchall()
            payload = {
                "worker_running": AUTO_SYNC_ENABLED_BY_DEFAULT and not AUTO_SYNC_STOP.is_set(),
                "default_interval_seconds": AUTO_SYNC_DEFAULT_INTERVAL_SECONDS,
                "accounts": [dict(row) for row in rows],
            }
            self._send(200, {"ok": True, "auto_sync": payload})
            return

        self._send(404, {"ok": False, "error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/v1/qynbox/signup":
            payload = self._read_json()
            try:
                username = _qynbox_username(str(payload.get("username", "")))
                email_address = _qynbox_email(username)
                first_name = str(payload.get("first_name", "")).strip()
                last_name = str(payload.get("last_name", "")).strip()
                date_of_birth = str(payload.get("date_of_birth", "")).strip()
                password = str(payload.get("password", ""))
                if not first_name:
                    raise ValueError("first_name is required")
                if not date_of_birth:
                    raise ValueError("date_of_birth is required")
                try:
                    dob = datetime.strptime(date_of_birth, "%Y-%m-%d").date()
                except ValueError as exc:
                    raise ValueError("date_of_birth must be in YYYY-MM-DD format") from exc
                today = datetime.now(timezone.utc).date()
                try:
                    adult_cutoff = today.replace(year=today.year - 18)
                except ValueError:
                    adult_cutoff = today.replace(month=2, day=28, year=today.year - 18)
                if dob > adult_cutoff:
                    raise ValueError("account holder must be at least 18 years old")
                if len(password) < 4:
                    raise ValueError("password must be at least 4 characters")
                account_id = create_account(
                    self.db,
                    {
                        "auth_type": "qynbox",
                        "email_address": email_address,
                        "username": email_address,
                        "password": password,
                        "first_name": first_name,
                        "last_name": last_name,
                        "date_of_birth": date_of_birth,
                        "display_name": f"{first_name} {last_name}".strip(),
                        "imap_host": "local.qynbox",
                        "imap_port": 993,
                        "imap_ssl": True,
                        "auto_sync_enabled": False,
                    },
                )
                session_token = create_session(self.db, account_id)
                self._send(201, {"ok": True, "account_id": account_id, "email_address": email_address, "session_token": session_token})
            except sqlite3.IntegrityError:
                self._send(409, {"ok": False, "error": "account_exists", "detail": "That Qynbox ID is already taken."})
            except Exception as exc:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": str(exc)})
            return

        if path == "/v1/qynbox/login":
            payload = self._read_json()
            try:
                email_address = _qynbox_email(str(payload.get("username") or payload.get("email_address") or ""))
                password = str(payload.get("password", ""))
            except Exception as exc:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": str(exc)})
                return
            row = self.db.execute(
                "SELECT * FROM email_accounts WHERE LOWER(email_address) = ? AND auth_type = 'qynbox'",
                (email_address.lower(),),
            ).fetchone()
            if row is None or _decode_password(row["password_cipher"]) != password:
                self._send(401, {"ok": False, "error": "invalid_credentials", "detail": "Qynbox ID or password is incorrect."})
                return
            session_token = create_session(self.db, str(row["id"]))
            self._send(200, {"ok": True, "account_id": row["id"], "email_address": row["email_address"], "session_token": session_token})
            return

        if path == "/v1/email/accounts":
            if self._require_session() is None:
                return
            payload = self._read_json()
            try:
                account_id = create_account(self.db, payload)
                self._send(201, {"ok": True, "account_id": account_id})
            except Exception as exc:
                if str(exc).startswith("connection_failed:"):
                    self._send(
                        400,
                        {
                            "ok": False,
                            "error": "connection_failed",
                            "detail": _connection_failure_detail(exc, payload),
                        },
                    )
                    return
                self._send(400, {"ok": False, "error": "invalid_request", "detail": str(exc)})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/messages/send$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            payload = self._read_json()
            try:
                result = send_qynbox_message(self.db, account_id, payload)
                self._send(201, {"ok": True, "account_id": account_id, **result})
            except Exception as exc:
                self._send(400, {"ok": False, "error": "send_failed", "detail": str(exc)})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/messages/draft$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            payload = self._read_json()
            try:
                result = save_qynbox_draft(self.db, account_id, payload)
                self._send(201, {"ok": True, "account_id": account_id, **result})
            except Exception as exc:
                self._send(400, {"ok": False, "error": "draft_failed", "detail": str(exc)})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/messages/labels$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            row = self.db.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
            if row is None:
                self._send(404, {"ok": False, "error": "account_not_found"})
                return
            payload = self._read_json()
            provider_message_id = str(payload.get("provider_message_id") or "").strip()
            label = str(payload.get("label") or "").strip()
            mode = str(payload.get("mode") or "toggle").strip().lower()
            if not provider_message_id:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": "provider_message_id required"})
                return
            if mode == "clear" and not label:
                label = "__all__"
            if not label and mode != "clear":
                self._send(400, {"ok": False, "error": "invalid_request", "detail": "label required"})
                return
            if mode not in {"add", "remove", "toggle", "clear"}:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": "mode must be add, remove, toggle, or clear"})
                return

            message = self.db.execute(
                "SELECT * FROM email_messages WHERE account_id = ? AND provider_message_id = ?",
                (account_id, provider_message_id),
            ).fetchone()
            if message is None:
                self._send(404, {"ok": False, "error": "message_not_found"})
                return
            if not _is_qynbox_account(row):
                self._send(400, {"ok": False, "error": "labels_unsupported", "detail": "labels are supported only for Qynbox IDs"})
                return

            labels = _parse_labels_json(message["labels_json"] if "labels_json" in message.keys() else "[]")
            has_label = label in labels
            if mode == "clear":
                labels = []
            elif mode == "remove" or (mode == "toggle" and has_label):
                labels = [item for item in labels if item != label]
            elif mode in {"add", "toggle"} and not has_label:
                labels.append(label)

            with DB_LOCK:
                self.db.execute(
                    "UPDATE email_messages SET labels_json = ? WHERE id = ?",
                    (json.dumps(labels), message["id"]),
                )
                self.db.execute(
                    "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                    " VALUES (?, ?, ?, ?, ?, 'ok')",
                    (account_id, provider_message_id, f"label:{label}", message["logical_folder"], _utc_iso()),
                )
                self.db.commit()
            self._send(200, {"ok": True, "account_id": account_id, "provider_message_id": provider_message_id, "labels": labels})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/settings$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            payload = self._read_json()
            try:
                account = update_account_settings(self.db, account_id, payload)
            except LookupError:
                self._send(404, {"ok": False, "error": "account_not_found"})
                return
            except Exception as exc:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": str(exc)})
                return
            self._send(200, {"ok": True, "account": account})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/sync$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            row = self.db.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
            if row is None:
                self._send(404, {"ok": False, "error": "account_not_found"})
                return
            payload = self._read_json()
            raw_folders = payload.get("folders")
            if not isinstance(raw_folders, list) or not raw_folders:
                raw_folders = list(DEFAULT_FOLDERS)
            folders = [_normalize_folder(f) for f in raw_folders]
            folders = [folder for folder in folders if folder]
            if not folders:
                folders = list(DEFAULT_FOLDERS)
            force_full = bool(payload.get("force_full", False))

            if _is_qynbox_account(row):
                self._send(200, {"ok": True, "account_id": account_id, "synced_counts": {folder: 0 for folder in folders}})
                return

            try:
                folder_map = json.loads(row["folder_map"] or "{}")
            except Exception:
                folder_map = {}

            results: Dict[str, int] = {}
            with IMAPMailboxSync(row, folder_map, self.db) as client:
                for logical_folder in folders:
                    name = str(logical_folder).lower()
                    if name not in FOLDER_FALLBACK and name not in folder_map:
                        continue
                    results[name] = client.sync_folder(name, force_full=force_full)

            self._send(200, {"ok": True, "account_id": account_id, "synced_counts": results})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/messages/action$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            row = self.db.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
            if row is None:
                self._send(404, {"ok": False, "error": "account_not_found"})
                return

            body = self._read_json()
            action = _normalize_action(body.get("action"))
            provider_message_id = body.get("provider_message_id")
            if action not in ACTIONS:
                self._send(400, {"ok": False, "error": "invalid_action", "detail": f"must be one of {sorted(ACTIONS)}"})
                return
            if not provider_message_id:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": "provider_message_id required"})
                return

            message = self.db.execute(
                "SELECT * FROM email_messages WHERE account_id = ? AND provider_message_id = ?",
                (account_id, provider_message_id),
            ).fetchone()
            if message is None:
                self._send(404, {"ok": False, "error": "message_not_found"})
                return

            source_folder = message["logical_folder"]
            try:
                if _is_qynbox_account(row):
                    with DB_LOCK:
                        if action == "important":
                            self.db.execute(
                                "UPDATE email_messages SET is_important = CASE WHEN is_important = 1 THEN 0 ELSE 1 END WHERE id = ?",
                                (message["id"],),
                            )
                        elif action == "unread":
                            self.db.execute(
                                "UPDATE email_messages SET is_unread = 1 WHERE id = ?",
                                (message["id"],),
                            )
                        elif action == "read":
                            self.db.execute(
                                "UPDATE email_messages SET is_unread = 0 WHERE id = ?",
                                (message["id"],),
                            )
                        elif action == "inbox":
                            self.db.execute(
                                "UPDATE email_messages SET logical_folder = 'inbox', imap_folder = 'inbox', is_snoozed = 0 WHERE id = ?",
                                (message["id"],),
                            )
                        elif action == "delete" and source_folder == "deleted":
                            self.db.execute("DELETE FROM email_messages WHERE id = ?", (message["id"],))
                        else:
                            new_folder = "deleted" if action == "delete" else action
                            self.db.execute(
                                "UPDATE email_messages SET logical_folder = ?, imap_folder = ?, is_unread = CASE WHEN ? = 'delete' THEN 0 ELSE is_unread END, is_snoozed = ? WHERE id = ?",
                                (new_folder, new_folder, action, 1 if action == "snoozed" else 0, message["id"]),
                            )
                        self.db.execute(
                            "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                            " VALUES (?, ?, ?, ?, ?, 'ok')",
                            (account_id, provider_message_id, action, source_folder, _utc_iso()),
                        )
                        self.db.commit()
                    self._send(200, {"ok": True, "account_id": account_id, "provider_message_id": provider_message_id, "action": action})
                    return
                uid = message["message_uid"]
                if uid is None:
                    self._send(400, {"ok": False, "error": "invalid_message", "detail": "message_uid missing"})
                    return
                try:
                    folder_map = json.loads(row["folder_map"] or "{}")
                except Exception:
                    folder_map = {}
                with IMAPMailboxSync(row, folder_map, self.db) as client:
                    if action == "important":
                        target_flag = not bool(message["is_important"])
                        client.set_flag(int(uid), "\\Flagged", target_flag)
                        with DB_LOCK:
                            self.db.execute("UPDATE email_messages SET is_important = ? WHERE id = ?", (1 if target_flag else 0, message["id"]))
                            self.db.execute(
                                "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                                " VALUES (?, ?, ?, ?, ?, 'ok')",
                                (account_id, provider_message_id, action, source_folder, _utc_iso()),
                            )
                            self.db.commit()
                    elif action == "unread":
                        client.set_flag(int(uid), "\\Seen", False)
                        with DB_LOCK:
                            self.db.execute("UPDATE email_messages SET is_unread = 1 WHERE id = ?", (message["id"],))
                            self.db.execute(
                                "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                                " VALUES (?, ?, ?, ?, ?, 'ok')",
                                (account_id, provider_message_id, action, source_folder, _utc_iso()),
                            )
                            self.db.commit()
                    elif action == "read":
                        client.set_flag(int(uid), "\\Seen", True)
                        with DB_LOCK:
                            self.db.execute("UPDATE email_messages SET is_unread = 0 WHERE id = ?", (message["id"],))
                            self.db.execute(
                                "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                                " VALUES (?, ?, ?, ?, ?, 'ok')",
                                (account_id, provider_message_id, action, source_folder, _utc_iso()),
                            )
                            self.db.commit()
                    elif action == "inbox":
                        target = client.move(int(uid), source_folder, "inbox")
                        with DB_LOCK:
                            self.db.execute(
                                "UPDATE email_messages SET logical_folder = 'inbox', imap_folder = ?, is_snoozed = 0 WHERE id = ?",
                                (target, message["id"]),
                            )
                            self.db.execute(
                                "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                                " VALUES (?, ?, ?, ?, ?, 'ok')",
                                (account_id, provider_message_id, action, source_folder, _utc_iso()),
                            )
                            self.db.commit()
                    elif action == "delete" and source_folder == "deleted":
                        client.permanent_delete(int(uid), source_folder)
                        with DB_LOCK:
                            self.db.execute("DELETE FROM email_messages WHERE id = ?", (message["id"],))
                            self.db.execute(
                                "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                                " VALUES (?, ?, ?, ?, ?, 'ok')",
                                (account_id, provider_message_id, "delete_permanent", source_folder, _utc_iso()),
                            )
                            self.db.commit()
                    else:
                        target = client.move(int(uid), source_folder, action)
                        new_logical = action
                        updates = {"logical_folder": new_logical, "imap_folder": target, "is_snoozed": 1 if action == "snoozed" else 0, "id": message["id"]}
                        if action == "delete":
                            updates["logical_folder"] = "deleted"
                            updates["is_unread"] = 0
                        with DB_LOCK:
                            self.db.execute(
                                "UPDATE email_messages SET logical_folder = :logical_folder, imap_folder = :imap_folder, "
                                "is_unread = COALESCE(:is_unread, is_unread), is_snoozed = :is_snoozed WHERE id = :id",
                                updates,
                            )
                            self.db.execute(
                                "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                                " VALUES (?, ?, ?, ?, ?, 'ok')",
                                (account_id, provider_message_id, action, source_folder, _utc_iso()),
                            )
                            self.db.commit()
                self._send(200, {"ok": True, "account_id": account_id, "provider_message_id": provider_message_id, "action": action})
            except Exception as exc:
                with DB_LOCK:
                    self.db.execute(
                        "INSERT INTO actions_log (account_id, provider_message_id, action, logical_folder, executed_at, result)"
                        " VALUES (?, ?, ?, ?, ?, 'failed')",
                        (account_id, provider_message_id, action, source_folder, _utc_iso()),
                    )
                    self.db.commit()
                self._send(500, {"ok": False, "error": "action_failed", "detail": str(exc)})
            return

        match = re.fullmatch(r"^/v1/email/accounts/([^/]+)/auto-sync$", path)
        if match:
            account_id = unquote(match.group(1))
            if self._require_account_access(account_id) is None:
                return
            row = self.db.execute("SELECT * FROM email_accounts WHERE id = ?", (account_id,)).fetchone()
            if row is None:
                self._send(404, {"ok": False, "error": "account_not_found"})
                return

            body = self._read_json()
            if "enabled" not in body and "sync_interval_seconds" not in body:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": "enabled or sync_interval_seconds required"})
                return
            try:
                updates = []
                params = []
                if "enabled" in body:
                    updates.append("auto_sync_enabled = ?")
                    params.append(1 if str(body["enabled"]).lower() in {"1", "true", "yes", "on"} else 0)
                if "sync_interval_seconds" in body:
                    updates.append("sync_interval_seconds = ?")
                    params.append(max(60, int(body["sync_interval_seconds"])))
            except Exception as exc:
                self._send(400, {"ok": False, "error": "invalid_request", "detail": str(exc)})
                return
            params.extend([_utc_iso(), account_id])
            with DB_LOCK:
                self.db.execute(
                    f"UPDATE email_accounts SET {', '.join(updates)}, updated_at = ? WHERE id = ?",
                    params,
                )
                self.db.commit()
            self._send(200, {"ok": True, "account_id": account_id, "auto_sync_enabled": bool(body.get("enabled", row["auto_sync_enabled"])), "sync_interval_seconds": int(body.get("sync_interval_seconds", row["sync_interval_seconds"]))})
            return

        if path == "/v1/email/auto-sync/trigger":
            if self._require_session() is None:
                return
            body = self._read_json()
            force_full = bool(body.get("force_full", False))
            summary = _run_all_accounts_auto_sync(force_full=force_full)
            self._send(200, {"ok": True, "auto_sync_run": summary})
            return

        self._send(404, {"ok": False, "error": "not_found"})


def run(host: str = "127.0.0.1", port: int = 8765) -> None:
    _ensure_db()
    _start_auto_sync_worker()
    server = ThreadingHTTPServer((host, port), EmailAPIHandler)
    try:
        server.serve_forever()
    finally:
        AUTO_SYNC_STOP.set()


if __name__ == "__main__":
    run()
