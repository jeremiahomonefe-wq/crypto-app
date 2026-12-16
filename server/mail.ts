// Email through Resend. Enabled when RESEND_API_KEY and MAIL_FROM are set.
export const mailOn = () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function sendMail(to: string, subject: string, text: string, button?: { label: string; url: string }): Promise<boolean> {
  if (!mailOn()) return false;
  const html = `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:460px;margin:0 auto;padding:32px 24px;color:#14141c">
<h2 style="font-size:19px;margin:0 0 12px">${esc(subject)}</h2><p style="font-size:14px;line-height:1.6;color:#55556a">${esc(text)}</p>
${button ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="background:#1f2150;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:14px;font-weight:600">${esc(button.label)}</a></p>` : ''}
<p style="font-size:12px;color:#9a9aab">If you did not expect this email, you can ignore it.</p></div>`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, html, text: button ? `${text}\n\n${button.url}` : text }),
    });
    if (!res.ok) console.error('resend failed', res.status);
    return res.ok;
  } catch { console.error('resend unreachable'); return false; }
}
