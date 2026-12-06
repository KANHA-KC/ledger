import fs from 'fs'
import path from 'path'
import pg from 'pg'

const { Client } = pg

// Read .env.local
const envPath = path.resolve(process.cwd(), '.env.local')
if (!fs.existsSync(envPath)) {
  console.error('Error: .env.local file not found!')
  process.exit(1)
}

const envContent = fs.readFileSync(envPath, 'utf8')
const match = envContent.match(/DATABASE_URL=(.+)/)
if (!match) {
  console.error('Error: DATABASE_URL not found in .env.local!')
  process.exit(1)
}

const connectionString = match[1].trim()

if (/:\[[^\]]*\]@/.test(connectionString)) {
  console.error('\n⚠️ The password in DATABASE_URL (app/.env.local) is still wrapped in [ ] brackets.')
  console.error('   Remove the brackets: postgresql://postgres:MyPassword@db.xxx.supabase.co:5432/postgres\n')
  process.exit(1)
}

if (connectionString.includes('[YOUR-PASSWORD]')) {
  console.error('\n⚠️ Please replace [YOUR-PASSWORD] in app/.env.local with your real Supabase database password before running migrations.\n')
  process.exit(1)
}

console.log('Connecting to Supabase Postgres...')

const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
})

async function run() {
  try {
    await client.connect()
    console.log('✓ Successfully connected to Supabase Postgres!')

    // Usage: npm run db:migrate -- ../supabase/migrations/<file>.sql [--force]
    const args = process.argv.slice(2)
    const force = args.includes('--force')
    const file = args.find((a) => !a.startsWith('--')) || '../supabase/migrations/20261116000000_initial_schema.sql'
    const migrationFile = path.resolve(process.cwd(), file)
    if (!fs.existsSync(migrationFile)) {
      throw new Error(`Migration file not found at ${migrationFile}`)
    }
    const name = path.basename(migrationFile)

    // Ledger of what ran, so an old file is never run again by mistake. (Running
    // 20261205010000_streamline_txns_schema.sql a second time once put back an old sync_push
    // without the per-register permission checks.)
    await client.query(`
      create schema if not exists ops;
      revoke all on schema ops from public;
      create table if not exists ops.applied_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      );`)
    const done = await client.query('select name from ops.applied_migrations order by name')
    const names = done.rows.map((r) => r.name)
    const newest = names[names.length - 1]
    if (!force && names.includes(name)) {
      throw new Error(`${name} already ran on this database. Pass --force to run it again.`)
    }
    if (!force && newest && name < newest) {
      throw new Error(`${name} is older than ${newest}, which already ran. Running it now could undo newer changes. Pass --force if you are sure.`)
    }

    const sql = fs.readFileSync(migrationFile, 'utf8')
    console.log(`Applying ${name}...`)
    // One transaction: either the whole file and its ledger row are saved, or nothing.
    await client.query('begin')
    try {
      await client.query(sql)
      await client.query('insert into ops.applied_migrations (name) values ($1) on conflict (name) do update set applied_at = now()', [name])
      await client.query('commit')
    } catch (e) {
      await client.query('rollback')
      throw e
    }
    console.log('✓ Migration executed successfully!')

    console.log('\nVerifying created tables:')
    const res = await client.query(`
      select table_name 
      from information_schema.tables 
      where table_schema = 'public' 
      order by table_name;
    `)
    const tables = res.rows.map((r) => r.table_name)
    console.log('Created tables:', tables.join(', '))

    console.log('\nVerifying stored procedures:')
    const funcs = await client.query(`
      select routine_name 
      from information_schema.routines 
      where routine_schema = 'public' and routine_name in ('create_org', 'accept_invite', 'sync_push', 'sync_pull', 'my_businesses', 'claim_my_invites');
    `)
    console.log('Created functions:', funcs.rows.map((r) => r.routine_name).join(', '))

    console.log('\n🎉 Backend database is fully operational!')
  } catch (err) {
    console.error('Migration failed:', err)
    process.exitCode = 1
  } finally {
    await client.end()
  }
}

run()
