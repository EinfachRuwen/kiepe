import type { Env } from './env';
import { getSettings } from './db';
import { escapeHtml, randomId } from './util';
import { recordError } from './errors';

export interface Mail {
  to: string;
  subject: string;
  /** Überschrift in der Mail */
  heading: string;
  /** Absätze (Klartext, wird escaped) */
  paragraphs: string[];
  action?: { label: string; url: string };
  /** Kleingedrucktes unter dem Knopf */
  footnote?: string;
  /** optionale Liste (z. B. Aktivitäten im Tagesüberblick) */
  rows?: Array<{ left: string; right?: string }>;
}

export type EmailResult = { sent: true; provider: string } | { sent: false; reason: string };

/** Farben und Typo wie in der App (siehe web/src/styles.css). */
const C = { paper: '#f6f2e9', card: '#fffdf8', ink: '#231c14', muted: '#6b5f50', line: '#e3dacb', accent: '#2f6b4f', accentInk: '#ffffff', wicker: '#c9a46a' };

export function renderMail(m: Mail, instanceName: string): { html: string; text: string } {
  const p = m.paragraphs.map((t) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;color:${C.ink}">${escapeHtml(t)}</p>`).join('');
  const rows = m.rows?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;border-top:1px solid ${C.line}">${m.rows
        .map((r) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.line};font-size:15px;color:${C.ink}">${escapeHtml(r.left)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid ${C.line};font-size:13px;color:${C.muted}">${escapeHtml(r.right ?? '')}</td></tr>`)
        .join('')}</table>`
    : '';
  const button = m.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-radius:10px;background:${C.accent}"><a href="${escapeHtml(m.action.url)}" style="display:inline-block;padding:13px 22px;font-size:16px;font-weight:600;color:${C.accentInk};text-decoration:none;border-radius:10px">${escapeHtml(m.action.label)}</a></td></tr></table>
       <p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${C.muted}">Falls der Knopf nicht funktioniert, kopiere diesen Link in den Browser:<br><a href="${escapeHtml(m.action.url)}" style="color:${C.accent};word-break:break-all">${escapeHtml(m.action.url)}</a></p>`
    : '';
  const foot = m.footnote ? `<p style="margin:0;font-size:13px;line-height:1.5;color:${C.muted}">${escapeHtml(m.footnote)}</p>` : '';
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(m.subject)}</title></head>
<body style="margin:0;padding:0;background:${C.paper};font-family:'Schibsted Grotesk',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 14px;font-size:15px;font-weight:700;letter-spacing:-0.01em;color:${C.ink}">
<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${C.accent};margin-right:8px;vertical-align:middle"></span>${escapeHtml(instanceName)}</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:14px;overflow:hidden">
<div style="height:6px;background:${C.wicker};background-image:repeating-linear-gradient(135deg,${C.wicker} 0 6px,#b38b52 6px 9px)"></div>
<div style="padding:28px 28px 12px">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-0.015em;color:${C.ink}">${escapeHtml(m.heading)}</h1>
${p}${rows}${button}${foot}
</div></td></tr>
<tr><td style="padding:16px 4px;font-size:12px;line-height:1.5;color:${C.muted}">Diese Nachricht kommt von ${escapeHtml(instanceName)}, einer selbst betriebenen Einkaufslisten-App. Du bekommst sie, weil jemand deine Adresse dort angegeben hat.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    m.heading,
    '',
    ...m.paragraphs.flatMap((t) => [t, '']),
    ...(m.rows ?? []).map((r) => `- ${r.left}${r.right ? ` (${r.right})` : ''}`),
    ...(m.rows?.length ? [''] : []),
    ...(m.action ? [`${m.action.label}: ${m.action.url}`, ''] : []),
    ...(m.footnote ? [m.footnote, ''] : []),
    `-- ${instanceName}`,
  ].join('\n');
  return { html, text };
}

/** Platzhalter wie „none“ oder „-“ zählen als nicht gesetzt (das Deploy-Formular verlangt evtl. einen Wert). */
function validKey(raw: string | undefined): string | null {
  const k = (raw ?? '').trim();
  return k.length >= 10 && !/^(none|-|leer|empty)$/i.test(k) ? k : null;
}

/** Resend-Schlüssel: der im Admin-Bereich eingetragene hat Vorrang vor dem Secret RESEND_API_KEY. */
export function resendKey(env: Env, settings?: Record<string, string>): string | null {
  return validKey(settings?.resend_api_key) ?? validKey(env.RESEND_API_KEY);
}

/** Woher kommt der Resend-Schlüssel? (für die Anzeige im Admin-Bereich, ohne den Schlüssel selbst) */
export function resendKeySource(env: Env, settings: Record<string, string>): 'admin' | 'env' | null {
  return validKey(settings.resend_api_key) ? 'admin' : validKey(env.RESEND_API_KEY) ? 'env' : null;
}

/** Welche Versandart ist eingerichtet? */
export async function emailProvider(env: Env, settings?: Record<string, string>): Promise<string | null> {
  const s = settings ?? (await getSettings(env));
  const pref = s.email_provider || 'auto';
  if (pref === 'off') return null;
  if ((pref === 'resend' || pref === 'auto') && resendKey(env, s)) return 'resend';
  if ((pref === 'webhook' || pref === 'auto') && s.email_webhook_url) return 'webhook';
  if ((pref === 'cloudflare' || pref === 'auto') && env.EMAIL) return 'cloudflare';
  return null;
}

/** Versand mit Protokoll: echte Fehler (nicht „nicht eingerichtet“) landen in der Fehlerübersicht. */
export async function sendMail(env: Env, m: Mail): Promise<EmailResult> {
  const r = await sendMailRaw(env, m);
  if (!r.sent && r.reason !== 'not_configured' && r.reason !== 'no_sender') {
    const code = /^(resend|webhook)_(\d+)/.exec(r.reason);
    await recordError(env, { kind: 'email', code: code ? `${code[1]}_${code[2]}` : 'send_failed', message: r.reason, path: code?.[1] ?? 'send' });
  }
  return r;
}

async function sendMailRaw(env: Env, m: Mail): Promise<EmailResult> {
  const s = await getSettings(env);
  const provider = await emailProvider(env, s);
  if (!provider) return { sent: false, reason: 'not_configured' };
  const from = s.email_from || env.EMAIL_FROM || '';
  if (!from) return { sent: false, reason: 'no_sender' };
  const { html, text } = renderMail(m, s.instance_name || 'Kiepe');
  try {
    if (provider === 'resend') {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${resendKey(env, s)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, html, text }),
      });
      if (!r.ok) return { sent: false, reason: `resend_${r.status}: ${(await r.text()).slice(0, 200)}` };
    } else if (provider === 'webhook') {
      // Generischer HTTP-Relay (z. B. für einen eigenen SMTP-Dienst): POST JSON
      const r = await fetch(s.email_webhook_url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: m.to, subject: m.subject, html, text }),
      });
      if (!r.ok) return { sent: false, reason: `webhook_${r.status}` };
    } else if (provider === 'cloudflare' && env.EMAIL) {
      const raw = buildMime(from, m.to, m.subject, text, html);
      const { EmailMessage } = await import('cloudflare:email');
      await env.EMAIL.send(new EmailMessage(extractAddress(from), m.to, raw));
    }
    return { sent: true, provider };
  } catch (e) {
    return { sent: false, reason: String((e as Error).message ?? e) };
  }
}

function extractAddress(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return m ? m[1] : from;
}

function encodeHeader(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${btoa(unescape(encodeURIComponent(s)))}?=`;
}

function b64Lines(s: string): string {
  const b = btoa(unescape(encodeURIComponent(s)));
  return b.replace(/(.{76})/g, '$1\r\n');
}

function buildMime(from: string, to: string, subject: string, text: string, html: string): string {
  const boundary = `kiepe-${randomId(12)}`;
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    `Message-ID: <${randomId(20)}@${extractAddress(from).split('@')[1] ?? 'kiepe.local'}>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64Lines(text),
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64Lines(html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}
