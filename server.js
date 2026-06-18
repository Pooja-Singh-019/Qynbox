/**
 * File: server.js
 * Gmail backend using Google OAuth.
 *
 * This server handles:
 * - Google OAuth sign-in
 * - Session-based token storage
 * - Read inbox and folder emails
 * - Read one full email
 * - Send, reply, and save drafts
 * - Basic Gmail actions like archive, trash, star, read, and unread
 */

const path = require("path");
const express = require("express");
const session = require("express-session");
const cors = require("cors");
const dotenv = require("dotenv");
const { google } = require("googleapis");

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.compose",
];

// Basic validation up front makes configuration mistakes obvious.
const requiredEnv = [
  "SESSION_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URL",
];

const missingEnv = requiredEnv.filter((name) => !String(process.env[name] || "").trim());
if (missingEnv.length > 0) {
  throw new Error(`Missing required environment variables: ${missingEnv.join(", ")}`);
}

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
    },
  })
);

function createOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URL
  );
}

function getAuthorizedOAuthClient(req) {
  const tokens = req.session.gmailTokens;
  if (!tokens) {
    return null;
  }
  const oauth2Client = createOAuthClient();
  oauth2Client.setCredentials(tokens);
  return oauth2Client;
}

function requireGmailConnection(req, res, next) {
  if (!req.session.gmailTokens) {
    res.status(401).json({
      ok: false,
      error: "not_connected",
      detail: "Connect Gmail first.",
    });
    return;
  }
  next();
}

function getHeaderValue(headers, name) {
  const match = (headers || []).find((header) => String(header.name || "").toLowerCase() === name.toLowerCase());
  return match ? String(match.value || "") : "";
}

function parseFromHeader(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return { fromName: "", fromEmail: "" };
  }
  const match = raw.match(/^(.*?)(?:\s*<([^>]+)>)?$/);
  const fromName = match && match[1] ? match[1].replace(/^"|"$/g, "").trim() : raw;
  const fromEmail = match && match[2] ? String(match[2]).trim() : (raw.includes("@") ? raw : "");
  return {
    fromName: fromName || fromEmail,
    fromEmail,
  };
}

function decodeBase64Url(input) {
  if (!input) return "";
  const normalized = String(input).replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, "base64").toString("utf8");
}

function stripHtml(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\n\s+\n/g, "\n\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function looksLikeHtml(value) {
  return /<\/?[a-z][\s\S]*>/i.test(String(value || ""));
}

function sanitizeHeaderValue(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").trim();
}

function normalizeRecipientList(input) {
  const source = Array.isArray(input) ? input : String(input || "").split(/[,\n;]+/);
  const recipients = [];
  const seen = new Set();
  for (const raw of source) {
    let item = String(raw || "").trim();
    if (!item) continue;
    const angled = item.match(/<([^>]+)>/);
    if (angled && angled[1]) item = angled[1].trim();
    item = item.replace(/^["']|["']$/g, "").trim();
    if (!item) continue;
    const lowered = item.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lowered)) continue;
    if (!seen.has(lowered)) {
      recipients.push(lowered);
      seen.add(lowered);
    }
  }
  return recipients;
}

function encodeMimePart(value) {
  const encoded = Buffer.from(String(value || ""), "utf8").toString("base64");
  return encoded.match(/.{1,76}/g)?.join("\r\n") || "";
}

function normalizeAttachments(input) {
  const attachments = Array.isArray(input) ? input : [];
  return attachments
    .map((item) => ({
      filename: sanitizeHeaderValue(item?.filename || item?.name || "attachment"),
      mimeType: sanitizeHeaderValue(item?.mimeType || item?.contentType || "application/octet-stream") || "application/octet-stream",
      dataBase64: String(item?.dataBase64 || item?.data || "").replace(/\s+/g, ""),
    }))
    .filter((item) => item.filename && item.dataBase64);
}

function buildRawEmail({ to = [], cc = [], bcc = [], subject = "", bodyText = "", bodyHtml = "", inReplyTo = "", references = "", attachments = [] }) {
  const headers = [];
  const cleanTo = normalizeRecipientList(to);
  const cleanCc = normalizeRecipientList(cc);
  const cleanBcc = normalizeRecipientList(bcc);
  const cleanSubject = sanitizeHeaderValue(subject || "(No subject)");
  const cleanAttachments = normalizeAttachments(attachments);

  if (cleanTo.length) headers.push(`To: ${cleanTo.join(", ")}`);
  if (cleanCc.length) headers.push(`Cc: ${cleanCc.join(", ")}`);
  if (cleanBcc.length) headers.push(`Bcc: ${cleanBcc.join(", ")}`);
  headers.push(`Subject: ${cleanSubject}`);
  headers.push("MIME-Version: 1.0");
  if (inReplyTo) headers.push(`In-Reply-To: ${sanitizeHeaderValue(inReplyTo)}`);
  if (references) headers.push(`References: ${sanitizeHeaderValue(references)}`);

  const safeText = String(bodyText || "").trim() || stripHtml(bodyHtml) || "(No content)";
  const safeHtml = String(bodyHtml || "").trim();

  let bodyPart = "";
  if (safeHtml) {
    const boundary = `qynbox_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    bodyPart = [
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      encodeMimePart(safeText),
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      encodeMimePart(safeHtml),
      `--${boundary}--`,
      "",
    ].join("\r\n");
    if (cleanAttachments.length) {
      const outerBoundary = `qynbox_mix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      headers.push(`Content-Type: multipart/mixed; boundary="${outerBoundary}"`);
      const attachmentParts = cleanAttachments.flatMap((attachment) => ([
        `--${outerBoundary}`,
        `Content-Type: ${attachment.mimeType}; name="${attachment.filename}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; filename="${attachment.filename}"`,
        "",
        encodeMimePart(Buffer.from(attachment.dataBase64, "base64").toString("base64")),
        "",
      ]));
      bodyPart = [
        `--${outerBoundary}`,
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        bodyPart,
        ...attachmentParts,
        `--${outerBoundary}--`,
        "",
      ].join("\r\n");
    } else {
      headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    }
  } else {
    if (cleanAttachments.length) {
      const outerBoundary = `qynbox_mix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      headers.push(`Content-Type: multipart/mixed; boundary="${outerBoundary}"`);
      const attachmentParts = cleanAttachments.flatMap((attachment) => ([
        `--${outerBoundary}`,
        `Content-Type: ${attachment.mimeType}; name="${attachment.filename}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; filename="${attachment.filename}"`,
        "",
        encodeMimePart(Buffer.from(attachment.dataBase64, "base64").toString("base64")),
        "",
      ]));
      bodyPart = [
        `--${outerBoundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
        "",
        encodeMimePart(safeText),
        "",
        ...attachmentParts,
        `--${outerBoundary}--`,
        "",
      ].join("\r\n");
    } else {
      headers.push('Content-Type: text/plain; charset="UTF-8"');
      headers.push("Content-Transfer-Encoding: base64");
      bodyPart = `${encodeMimePart(safeText)}\r\n`;
    }
  }

  const raw = `${headers.join("\r\n")}\r\n\r\n${bodyPart}`;
  return Buffer.from(raw, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function readMessagePartBody(gmail, messageId, body) {
  if (!body) return "";
  if (body.data) {
    return decodeBase64Url(body.data);
  }
  if (body.attachmentId) {
    const attachmentResponse = await gmail.users.messages.attachments.get({
      userId: "me",
      messageId,
      id: body.attachmentId,
    });
    return decodeBase64Url(attachmentResponse.data.data || "");
  }
  return "";
}

async function collectMessageBodies(gmail, messageId, part, bucket) {
  if (!part) return;

  if (part.mimeType === "text/plain") {
    const textBody = await readMessagePartBody(gmail, messageId, part.body);
    if (textBody) {
      bucket.text.push(textBody);
    }
  }

  if (part.mimeType === "text/html") {
    const htmlBody = await readMessagePartBody(gmail, messageId, part.body);
    if (htmlBody) {
      bucket.html.push(htmlBody);
    }
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      await collectMessageBodies(gmail, messageId, child, bucket);
    }
  }
}

async function extractBodies(gmail, message) {
  const payload = message && message.payload ? message.payload : {};
  const bucket = { text: [], html: [] };
  await collectMessageBodies(gmail, String(message.id || ""), payload, bucket);

  // Some messages store the content directly on the top-level payload body.
  if (!bucket.text.length && !bucket.html.length && payload && payload.body) {
    const topLevelBody = await readMessagePartBody(gmail, String(message.id || ""), payload.body);
    if (payload.mimeType === "text/html") {
      if (topLevelBody) bucket.html.push(topLevelBody);
    } else {
      if (topLevelBody) bucket.text.push(topLevelBody);
    }
  }

  const bodyText = bucket.text.join("\n\n").trim();
  const bodyHtml = bucket.html.join("\n<hr/>\n").trim();

  return {
    bodyText: bodyText || stripHtml(bodyHtml),
    bodyHtml,
  };
}

function mapMessageSummary(message) {
  const headers = message.payload && message.payload.headers ? message.payload.headers : [];
  const from = parseFromHeader(getHeaderValue(headers, "From"));
  return {
    id: String(message.id || ""),
    threadId: String(message.threadId || ""),
    fromName: from.fromName,
    fromEmail: from.fromEmail,
    to: getHeaderValue(headers, "To"),
    subject: getHeaderValue(headers, "Subject"),
    snippet: String(message.snippet || ""),
    date: getHeaderValue(headers, "Date"),
    unread: Array.isArray(message.labelIds) && message.labelIds.includes("UNREAD"),
    star: Array.isArray(message.labelIds) && message.labelIds.includes("STARRED"),
    labelIds: Array.isArray(message.labelIds) ? message.labelIds : [],
  };
}

async function mapMessageDetail(gmail, message) {
  const headers = message.payload && message.payload.headers ? message.payload.headers : [];
  const from = parseFromHeader(getHeaderValue(headers, "From"));
  const bodies = await extractBodies(gmail, message);
  return {
    id: String(message.id || ""),
    threadId: String(message.threadId || ""),
    fromName: from.fromName,
    fromEmail: from.fromEmail,
    to: getHeaderValue(headers, "To"),
    cc: getHeaderValue(headers, "Cc"),
    bcc: getHeaderValue(headers, "Bcc"),
    replyTo: getHeaderValue(headers, "Reply-To"),
    messageIdHeader: getHeaderValue(headers, "Message-ID"),
    references: getHeaderValue(headers, "References"),
    subject: getHeaderValue(headers, "Subject"),
    date: getHeaderValue(headers, "Date"),
    bodyText: bodies.bodyText,
    bodyHtml: bodies.bodyHtml,
    snippet: String(message.snippet || ""),
    unread: Array.isArray(message.labelIds) && message.labelIds.includes("UNREAD"),
    star: Array.isArray(message.labelIds) && message.labelIds.includes("STARRED"),
    labelIds: Array.isArray(message.labelIds) ? message.labelIds : [],
  };
}

function gmailFolderQueryOptions(folder) {
  const normalized = String(folder || "inbox").trim().toLowerCase();
  switch (normalized) {
    case "important":
      return { labelIds: ["STARRED"] };
    case "sent":
      return { labelIds: ["SENT"] };
    case "draft":
      return { labelIds: ["DRAFT"] };
    case "deleted":
      return { labelIds: ["TRASH"] };
    case "archive":
      return { q: "-label:INBOX -label:SENT -label:DRAFT -label:TRASH -label:SPAM" };
    case "snoozed":
      return { q: "in:snoozed" };
    case "inbox":
    default:
      return { labelIds: ["INBOX"] };
  }
}

async function getMessageForAction(gmail, messageId, format = "metadata") {
  return gmail.users.messages.get({
    userId: "me",
    id: messageId,
    format,
    metadataHeaders: ["From", "To", "Cc", "Bcc", "Subject", "Date", "Reply-To", "Message-ID", "References"],
  });
}

async function withGmail(req) {
  const auth = getAuthorizedOAuthClient(req);
  if (!auth) {
    const error = new Error("Connect Gmail first.");
    error.statusCode = 401;
    throw error;
  }
  return google.gmail({ version: "v1", auth });
}

function handleApiError(error, req, res) {
  const statusCode = Number(error.statusCode || error.code || 500);
  if (statusCode === 401) {
    req.session.gmailTokens = null;
    res.status(401).json({
      ok: false,
      error: "not_connected",
      detail: "Your Gmail session is missing or expired. Connect Gmail again.",
    });
    return;
  }

  res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
    ok: false,
    error: "gmail_request_failed",
    detail: error.message || "Gmail request failed.",
  });
}

app.get("/auth/google", (req, res) => {
  const oauth2Client = createOAuthClient();
  const authorizationUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GMAIL_SCOPES,
  });
  res.redirect(authorizationUrl);
});

app.get("/auth/google/callback", async (req, res) => {
  const code = String(req.query.code || "");
  if (!code) {
    res.status(400).send("Missing Google OAuth code.");
    return;
  }

  try {
    const oauth2Client = createOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);
    req.session.gmailTokens = tokens;
    res.redirect("/Qynbox App.dc.html");
  } catch (error) {
    res.status(500).send(`Google OAuth failed: ${error.message}`);
  }
});

app.get("/api/status", async (req, res) => {
  if (!req.session.gmailTokens) {
    res.json({
      ok: true,
      connected: false,
    });
    return;
  }

  try {
    const gmail = await withGmail(req);
    const profileResponse = await gmail.users.getProfile({
      userId: "me",
    });
    res.json({
      ok: true,
      connected: true,
      emailAddress: String(profileResponse.data.emailAddress || ""),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.get("/api/emails", requireGmailConnection, async (req, res) => {
  try {
    const gmail = await withGmail(req);
    const folderOptions = gmailFolderQueryOptions(req.query.folder);
    const listResponse = await gmail.users.messages.list({
      userId: "me",
      ...folderOptions,
      maxResults: 40,
    });

    const messages = listResponse.data.messages || [];
    const details = await Promise.all(
      messages.map((message) =>
        gmail.users.messages.get({
          userId: "me",
          id: message.id,
          format: "metadata",
          metadataHeaders: ["From", "Subject", "Date"],
        })
      )
    );

    res.json({
      ok: true,
      emails: details.map((item) => mapMessageSummary(item.data)),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.get("/api/emails/:id", requireGmailConnection, async (req, res) => {
  try {
    const gmail = await withGmail(req);
    const messageResponse = await gmail.users.messages.get({
      userId: "me",
      id: req.params.id,
      format: "full",
    });

    res.json({
      ok: true,
      email: await mapMessageDetail(gmail, messageResponse.data),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.post("/api/emails/:id/action", requireGmailConnection, async (req, res) => {
  try {
    const gmail = await withGmail(req);
    const messageId = String(req.params.id || "").trim();
    const action = String(req.body?.action || "").trim().toLowerCase();
    if (!messageId) {
      res.status(400).json({ ok: false, error: "missing_message_id" });
      return;
    }
    if (!["read", "unread", "important", "archive", "delete", "inbox"].includes(action)) {
      res.status(400).json({ ok: false, error: "invalid_action" });
      return;
    }

    const messageResponse = await getMessageForAction(gmail, messageId);
    const labelIds = new Set(messageResponse.data.labelIds || []);

    if (action === "read" || action === "unread") {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: {
          addLabelIds: action === "unread" ? ["UNREAD"] : [],
          removeLabelIds: action === "read" ? ["UNREAD"] : [],
        },
      });
    } else if (action === "important") {
      const starred = labelIds.has("STARRED");
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: {
          addLabelIds: starred ? [] : ["STARRED"],
          removeLabelIds: starred ? ["STARRED"] : [],
        },
      });
    } else if (action === "archive") {
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: {
          removeLabelIds: ["INBOX"],
        },
      });
    } else if (action === "delete") {
      if (labelIds.has("TRASH")) {
        await gmail.users.messages.delete({
          userId: "me",
          id: messageId,
        });
        res.json({ ok: true, deleted: true });
        return;
      }
      await gmail.users.messages.trash({
        userId: "me",
        id: messageId,
      });
    } else if (action === "inbox") {
      if (labelIds.has("TRASH")) {
        await gmail.users.messages.untrash({
          userId: "me",
          id: messageId,
        });
      }
      await gmail.users.messages.modify({
        userId: "me",
        id: messageId,
        requestBody: {
          addLabelIds: ["INBOX"],
        },
      });
    }

    const updatedResponse = await getMessageForAction(gmail, messageId);
    res.json({
      ok: true,
      email: mapMessageSummary(updatedResponse.data),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.post("/api/emails/send", requireGmailConnection, async (req, res) => {
  try {
    const gmail = await withGmail(req);
    const to = normalizeRecipientList(req.body?.to || req.body?.recipients);
    if (!to.length) {
      res.status(400).json({ ok: false, error: "missing_recipient", detail: "Add at least one recipient." });
      return;
    }

    const subject = String(req.body?.subject || "").trim() || "(No subject)";
    const rawBody = String(req.body?.bodyHtml || req.body?.body || "").trim();
    const bodyHtml = looksLikeHtml(rawBody) ? rawBody : "";
    const bodyText = bodyHtml ? stripHtml(rawBody) : rawBody;
    const draftId = String(req.body?.draftId || req.body?.draft_id || "").trim();
    const raw = buildRawEmail({
      to,
      cc: req.body?.cc,
      bcc: req.body?.bcc,
      subject,
      bodyText,
      bodyHtml,
      attachments: req.body?.attachments,
    });

    if (draftId) {
      await gmail.users.drafts.update({
        userId: "me",
        id: draftId,
        requestBody: {
          message: { raw },
        },
      });
      const sendResponse = await gmail.users.drafts.send({
        userId: "me",
        requestBody: { id: draftId },
      });
      res.json({
        ok: true,
        id: String(sendResponse.data.id || ""),
        messageId: String(sendResponse.data.message?.id || ""),
      });
      return;
    }

    const sendResponse = await gmail.users.messages.send({
      userId: "me",
      requestBody: { raw },
    });

    res.json({
      ok: true,
      id: String(sendResponse.data.id || ""),
      threadId: String(sendResponse.data.threadId || ""),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.post("/api/emails/:id/reply", requireGmailConnection, async (req, res) => {
  try {
    const gmail = await withGmail(req);
    const originalResponse = await gmail.users.messages.get({
      userId: "me",
      id: req.params.id,
      format: "full",
    });
    const original = await mapMessageDetail(gmail, originalResponse.data);
    const replyTarget = sanitizeHeaderValue(original.replyTo || original.fromEmail || "");
    if (!replyTarget) {
      res.status(400).json({ ok: false, error: "missing_reply_target", detail: "No reply target found." });
      return;
    }

    const rawBody = String(req.body?.bodyHtml || req.body?.body || "").trim();
    const bodyHtml = looksLikeHtml(rawBody) ? rawBody : "";
    const bodyText = bodyHtml ? stripHtml(rawBody) : rawBody;
    const messageIdHeader = sanitizeHeaderValue(original.messageIdHeader || "");
    const refs = [sanitizeHeaderValue(original.references || ""), messageIdHeader].filter(Boolean).join(" ").trim();
    const subject = /^re:/i.test(original.subject || "") ? String(original.subject || "") : `Re: ${original.subject || "(No subject)"}`;
    const raw = buildRawEmail({
      to: [replyTarget],
      subject,
      bodyText,
      bodyHtml,
      inReplyTo: messageIdHeader,
      references: refs,
    });

    const sendResponse = await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw,
        threadId: String(original.threadId || ""),
      },
    });

    res.json({
      ok: true,
      id: String(sendResponse.data.id || ""),
      threadId: String(sendResponse.data.threadId || ""),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.post("/api/drafts", requireGmailConnection, async (req, res) => {
  try {
    const gmail = await withGmail(req);
    const to = normalizeRecipientList(req.body?.to || req.body?.recipients);
    const subject = String(req.body?.subject || "").trim() || "(No subject)";
    const rawBody = String(req.body?.bodyHtml || req.body?.body || "").trim();
    const bodyHtml = looksLikeHtml(rawBody) ? rawBody : "";
    const bodyText = bodyHtml ? stripHtml(rawBody) : rawBody;
    const draftId = String(req.body?.draftId || req.body?.draft_id || "").trim();
    const raw = buildRawEmail({
      to,
      cc: req.body?.cc,
      bcc: req.body?.bcc,
      subject,
      bodyText,
      bodyHtml,
      attachments: req.body?.attachments,
    });

    let draftResponse;
    if (draftId) {
      draftResponse = await gmail.users.drafts.update({
        userId: "me",
        id: draftId,
        requestBody: {
          message: { raw },
        },
      });
    } else {
      draftResponse = await gmail.users.drafts.create({
        userId: "me",
        requestBody: {
          message: { raw },
        },
      });
    }

    res.json({
      ok: true,
      draft_id: String(draftResponse.data.id || draftId || ""),
      message_id: String(draftResponse.data.message?.id || ""),
    });
  } catch (error) {
    handleApiError(error, req, res);
  }
});

app.post("/auth/disconnect", (req, res) => {
  req.session.gmailTokens = null;
  res.json({
    ok: true,
    connected: false,
  });
});

app.get("/", (_req, res) => {
  res.redirect("/Qynbox Auth.dc.html");
});

app.use(express.static(__dirname));
app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, () => {
  console.log(`Qynbox Gmail server running on http://localhost:${PORT}`);
});
