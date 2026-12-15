import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templates = {
  confirmation: { subject: 'Confirm your GearPack account', title: 'Confirm your email', copy: 'Save trips and share gear with your friends.', button: 'Confirm email', note: 'If you didn’t sign up for GearPack, you can ignore this email.' },
  recovery: { subject: 'Reset your GearPack password', title: 'Reset your password', copy: 'Choose a new password for your GearPack account.', button: 'Reset password', note: 'If you didn’t request a reset, you can ignore this email. Your password will stay the same.' },
  magic_link: { subject: 'Your GearPack sign-in link', title: 'Sign in to GearPack', copy: 'Your friends, gear, and next trip are waiting.', button: 'Sign in', note: 'If you didn’t request this link, you can ignore this email.' },
  invite: { subject: 'You’re invited to GearPack', title: 'Join GearPack', copy: 'Browse your friends’ closets and plan your next trip together.', button: 'Accept invitation', note: 'If you weren’t expecting this invitation, you can ignore this email.' },
  email_change: { subject: 'Confirm your new GearPack email', title: 'Confirm your new email', copy: 'Confirm this email address for your GearPack account.', button: 'Confirm email', note: 'If you didn’t request this change, keep your existing email and review your account security.' },
};

function render({ title, copy, button, note }, link = '{{ .ConfirmationURL }}') {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f5f7f5;color:#202822;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${copy}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="520" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:520px;background:#ffffff;">
      <tr><td style="padding:28px 32px;font-size:22px;font-weight:bold;letter-spacing:-0.5px;">GearPack</td></tr>
      <tr><td><img src="https://gear-pack.vercel.app/signinpicture.jpeg" width="520" height="180" alt="Mountains and an open trail" style="display:block;width:100%;height:180px;object-fit:cover;border:0;"></td></tr>
      <tr><td style="padding:32px;">
        <h1 style="margin:0 0 16px;font-size:28px;line-height:1.2;letter-spacing:-0.6px;">${title}</h1>
        <p style="margin:0 0 28px;font-size:16px;line-height:1.6;color:#58635b;">${copy}</p>
        <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#065f46" style="border-radius:4px;"><a href="${link}" style="display:inline-block;padding:15px 24px;font-size:16px;line-height:1.2;font-weight:bold;color:#ffffff;text-decoration:none;">${button}</a></td></tr></table>
        <p style="margin:28px 0 0;font-size:13px;line-height:1.6;color:#667269;">${note}</p>
      </td></tr>
      <tr><td style="padding:20px 32px;border-top:1px solid #e8ede9;font-size:12px;line-height:1.6;color:#667269;">GearPack · Friends, gear, and trips.</td></tr>
    </table>
  </td></tr></table>
</body></html>
`;
}

await mkdir(path.join(root, 'supabase/templates'), { recursive: true });
const config = {};
for (const [name, template] of Object.entries(templates)) {
  const html = render(template);
  await writeFile(path.join(root, `supabase/templates/${name}.html`), html);
  config[`mailer_subjects_${name}`] = template.subject;
  config[`mailer_templates_${name}_content`] = html;
}
await writeFile(path.join(root, 'supabase/templates/auth-config.json'), JSON.stringify(config, null, 2) + '\n');
await writeFile(path.join(root, 'supabase/templates/recovery-preview.html'), render(templates.recovery, '#preview-only'));
console.log('Generated five GearPack auth templates and a local recovery preview.');
