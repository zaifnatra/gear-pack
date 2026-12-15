import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const config = JSON.parse(readFileSync('supabase/templates/auth-config.json', 'utf8')) as Record<string, string>
describe('GearPack authentication emails', () => {
  it.each(['confirmation', 'recovery', 'magic_link', 'invite', 'email_change'])('keeps the one-time authentication link and GearPack identity for %s', name => {
    const html = readFileSync(`supabase/templates/${name}.html`, 'utf8')
    expect(html).toBe(config[`mailer_templates_${name}_content`])
    expect(config[`mailer_subjects_${name}`]).toContain('GearPack')
    expect(html).toContain('href="{{ .ConfirmationURL }}"')
    expect(html).toContain('https://gear-pack.vercel.app/signinpicture.jpeg')
    expect(html).toContain('role="presentation"')
    expect(html).not.toMatch(/<script|<form|powered by Supabase|→|↗/)
    expect(html).not.toContain('#preview-only')
  })
  it('keeps a preview link out of production templates', () => {
    expect(readFileSync('supabase/templates/recovery-preview.html', 'utf8')).toContain('#preview-only')
    expect(config.mailer_templates_recovery_content).not.toContain('#preview-only')
  })
})
