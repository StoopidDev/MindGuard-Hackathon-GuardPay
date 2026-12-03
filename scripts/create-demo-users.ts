// Creates the 4 demo logins (u15, u17, u19, reviewer) and their profiles/accounts.
// Run once after applying the migrations:  npm run seed:users
// Needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and VITE_DEMO_PASSWORD in .env (never commit .env).
import { createClient } from '@supabase/supabase-js'
import { readFileSync, existsSync } from 'node:fs'

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
}
const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const password = process.env.VITE_DEMO_PASSWORD
if (!url || !key || !password) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or VITE_DEMO_PASSWORD')
  process.exit(1)
}
const admin = createClient(url, key, { auth: { persistSession: false } })

const DEMO = ['u15', 'u17', 'u19', 'reviewer'] as const
const { data: list, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 })
if (listErr) throw listErr

for (const demoKey of DEMO) {
  const email = `${demoKey}@demo.guardpay.test`
  let user = list.users.find((u) => u.email === email)
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    user = data.user!
    console.log(`created ${email}`)
  } else {
    await admin.auth.admin.updateUserById(user.id, { password })
    console.log(`exists  ${email} (password reset to VITE_DEMO_PASSWORD)`)
  }
  const { error } = await admin.rpc('demo_attach_user', { p_uid: user.id, p_key: demoKey })
  if (error) throw error
}
console.log('done')
