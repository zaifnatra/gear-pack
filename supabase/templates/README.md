# GearPack authentication emails

These are email-safe HTML templates using GearPack’s original outdoor photo, plain typography, forest-green buttons, and concise copy. `auth-config.json` contains only the five subjects and bodies, not credentials or unrelated authentication settings. Every production button preserves Supabase’s `{{ .ConfirmationURL }}` so the normal one-time token and configured redirect continue working.

Regenerate with `node scripts/build-auth-email-templates.mjs`. `recovery-preview.html` uses a nonfunctional preview link and must not be published as an authentication template.

To apply, open the existing Supabase project’s **Authentication → Email Templates**, select each template, and paste its matching HTML and subject from `auth-config.json`. Save and request another email from GearPack. Browser access to the dashboard was denied during this task, so these files have not been applied to the hosted project.

The built-in mail service controls its sender and may append Supabase branding. A GearPack sender address requires custom SMTP and a verified domain; no sender address or SMTP credentials were invented or configured. Supabase’s newer Free-plan projects require custom SMTP, a Send Email hook, or a paid plan to edit templates; older projects can still edit them. See [email template documentation](https://supabase.com/docs/guides/auth/auth-email-templates) and [custom SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp).
