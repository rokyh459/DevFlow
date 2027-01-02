/* Well-known services: their links are filled in, and the lines of a .env find them by how the names begin. */
export interface Known { name: string; site: string; fields: Record<'dashboard' | 'docs' | 'status', string>; prefixes: string[] }
const t = (name: string, site: string, dashboard: string, docs: string, status: string, prefixes: string): Known =>
  ({ name, site, fields: { dashboard, docs, status }, prefixes: prefixes.split(' ') })
export const SERVICES: readonly Known[] = [
  t('Stripe', 'https://stripe.com', 'https://dashboard.stripe.com', 'https://docs.stripe.com', 'https://status.stripe.com', 'STRIPE'),
  t('AWS', 'https://aws.amazon.com', 'https://console.aws.amazon.com', 'https://docs.aws.amazon.com', 'https://health.aws.amazon.com', 'AWS S3'),
  t('Cloudflare', 'https://cloudflare.com', 'https://dash.cloudflare.com', 'https://developers.cloudflare.com', 'https://www.cloudflarestatus.com', 'CLOUDFLARE CF'),
  t('Vercel', 'https://vercel.com', 'https://vercel.com/dashboard', 'https://vercel.com/docs', 'https://www.vercel-status.com', 'VERCEL'),
  t('Netlify', 'https://netlify.com', 'https://app.netlify.com', 'https://docs.netlify.com', 'https://www.netlifystatus.com', 'NETLIFY'),
  t('Supabase', 'https://supabase.com', 'https://supabase.com/dashboard', 'https://supabase.com/docs', 'https://status.supabase.com', 'SUPABASE'),
  t('Firebase', 'https://firebase.google.com', 'https://console.firebase.google.com', 'https://firebase.google.com/docs', 'https://status.firebase.google.com', 'FIREBASE'),
  t('Google Cloud', 'https://cloud.google.com', 'https://console.cloud.google.com', 'https://cloud.google.com/docs', 'https://status.cloud.google.com', 'GOOGLE GCP GCLOUD'),
  t('Resend', 'https://resend.com', 'https://resend.com/overview', 'https://resend.com/docs', 'https://resend-status.com', 'RESEND'),
  t('Twilio', 'https://twilio.com', 'https://console.twilio.com', 'https://www.twilio.com/docs', 'https://status.twilio.com', 'TWILIO'),
  t('SendGrid', 'https://sendgrid.com', 'https://app.sendgrid.com', 'https://www.twilio.com/docs/sendgrid', 'https://status.sendgrid.com', 'SENDGRID'),
  t('Sentry', 'https://sentry.io', 'https://sentry.io', 'https://docs.sentry.io', 'https://status.sentry.io', 'SENTRY'),
  t('OpenAI', 'https://openai.com', 'https://platform.openai.com', 'https://platform.openai.com/docs', 'https://status.openai.com', 'OPENAI'),
  t('Anthropic', 'https://anthropic.com', 'https://console.anthropic.com', 'https://docs.anthropic.com', 'https://status.anthropic.com', 'ANTHROPIC CLAUDE'),
  t('GitHub', 'https://github.com', 'https://github.com/settings/developers', 'https://docs.github.com', 'https://www.githubstatus.com', 'GITHUB GH'),
  t('DigitalOcean', 'https://digitalocean.com', 'https://cloud.digitalocean.com', 'https://docs.digitalocean.com', 'https://status.digitalocean.com', 'DIGITALOCEAN DO'),
]

/** What frameworks put before a name that the browser may see. */
const SHOWN = /^(NEXT_PUBLIC|VITE|REACT_APP|NUXT_PUBLIC|EXPO_PUBLIC|PUBLIC|GATSBY)_/
export const isPublicName = (name: string) => SHOWN.test(name)
export function serviceOfName(name: string): Known | undefined {
  const parts = name.toUpperCase().replace(SHOWN, '').split('_')
  return SERVICES.find(s => s.prefixes.includes(parts[0]))
}
