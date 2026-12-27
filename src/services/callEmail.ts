import type { CallRow } from '../types/call.js';
import { formatDateTime, formatDuration, formatPhone } from '../utils/format.js';

const NOT_PROVIDED = 'Not provided';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** One line, limited length: safe for an email subject. */
const subjectPart = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 80);

const isHttps = (url: string) => URL.canParse(url) && new URL(url).protocol === 'https:';

/**
 * Build the notification from a saved row only. Missing values are labelled
 * "Not provided". Output is deterministic, which Resend idempotency relies on.
 */
export function buildCallEmail(call: CallRow, opts: { timeZone: string; includeRecordingLink: boolean }) {
  const urgent = /^\s*(urgent|high|critical|emergency)\b/i.test(call.urgency ?? '');
  const recording =
    opts.includeRecordingLink && call.recording_url && isHttps(call.recording_url) ? call.recording_url : null;

  const rows: [string, string | null][] = [
    ['Customer name', call.customer_name],
    ['Callback number', formatPhone(call.callback_number)],
    ['Called from', formatPhone(call.caller_number)],
    ['Customer email', call.customer_email],
    ['Property / hotel', call.property_name],
    ['Property address', call.property_address],
    ['Request type', call.request_type],
    ['Urgency', call.urgency],
    ['Call date and time', formatDateTime(call.call_started_at, opts.timeZone)],
    ['Call duration', formatDuration(call.duration)],
    ['JD Telecom line called', formatPhone(call.called_number)],
  ];
  const sections: [string, string | null][] = [
    ['Call summary', call.call_summary ?? call.request_summary],
    ['Issue description', call.issue_description],
    ['Full transcript', call.full_transcript],
  ];

  const subject =
    `New Customer Call – ${subjectPart(call.customer_name ?? 'Name not provided')}` +
    ` – ${subjectPart(call.request_type ?? 'Request type not provided')}`;

  const text = [
    'NEW CUSTOMER CALL',
    '',
    ...rows.map(([label, value]) => `${label}: ${value ?? NOT_PROVIDED}`),
    ...sections.flatMap(([label, value]) => ['', label.toUpperCase(), value ?? NOT_PROVIDED]),
    ...(recording ? ['', `RECORDING (confidential): ${recording}`] : []),
    '',
    `Retell call ID: ${call.retell_call_id}`,
  ].join('\n');

  const show = (value: string | null) =>
    value ? escapeHtml(value) : `<span style="color:#6b7280;font-style:italic">${NOT_PROVIDED}</span>`;
  const cell = 'padding:9px 0;border-bottom:1px solid #e5e7eb;vertical-align:top;font-size:14px';

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb">
<tr><td style="padding:20px 24px;background:#12304f;color:#ffffff">
<div style="font-size:13px">JD Telecom AI receptionist</div>
<div style="font-size:20px;font-weight:bold;margin-top:4px">New customer call</div>
</td></tr>
${urgent ? `<tr><td style="padding:12px 24px;background:#fef2f2;color:#991b1b;font-size:14px;font-weight:bold">Urgent request: ${escapeHtml(call.urgency!)}</td></tr>` : ''}
<tr><td style="padding:12px 24px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows.map(([label, value]) => `<tr><td style="${cell};width:38%;color:#4b5563">${label}</td><td style="${cell};font-weight:bold">${show(value)}</td></tr>`).join('\n')}
</table>
${sections.map(([label, value]) => `<h2 style="font-size:15px;margin:24px 0 6px">${label}</h2>\n<div style="font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word">${show(value)}</div>`).join('\n')}
${recording ? `<p style="margin:24px 0 0;font-size:14px"><a href="${escapeHtml(recording)}" style="color:#1d4ed8">Listen to the recording</a> (confidential, do not forward)</p>` : ''}
<p style="margin:24px 0 0;font-size:12px;color:#6b7280">Retell call ID: ${escapeHtml(call.retell_call_id)}</p>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}
