#!/usr/bin/env node
/**
 * Creates the first ADMIN account in the database from .env:
 *   ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD
 *
 *   npm run admin:create                      # create (safe to re-run)
 *   npm run admin:create -- --reset-password  # update the existing admin's password
 *
 * Self-registration can only create customers, so this command (and then the
 * admin console's "Add staff" form) is the only way to get staff accounts.
 * The password is hashed with bcrypt; it is never printed or logged.
 */
const { z } = require('zod');

const schema = z.object({
  ADMIN_NAME: z.string().trim().min(2, 'must be at least 2 characters').max(100),
  ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email('must be a valid email address')),
  ADMIN_PASSWORD: z
    .string()
    .min(12, 'must be at least 12 characters')
    .max(72)
    .regex(/[A-Za-z]/, 'must contain a letter')
    .regex(/[0-9]/, 'must contain a number')
    .refine((p) => !/replace_with|change_me|your_/i.test(p), 'must be replaced with a real password'),
});

async function createAdmin({ name, email, password, resetPassword = false, log = console.log }) {
  const bcrypt = require('bcrypt');
  const config = require('../src/config/env');
  const userRepository = require('../src/repositories/user.repository');
  const userService = require('../src/services/user.service');

  const existing = await userRepository.findByEmailWithPassword(email);
  if (existing) {
    if (existing.role !== 'admin') {
      // Never silently promote an existing customer/agent to admin.
      throw new Error(`${email} already belongs to a ${existing.role} account. Use a different ADMIN_EMAIL.`);
    }
    if (resetPassword) {
      await userRepository.updatePassword(existing.id, await bcrypt.hash(password, config.auth.bcryptRounds));
      log(`  ✔ Password updated for admin ${email}`);
      return { created: false, updated: true, id: existing.id };
    }
    log(`  ✔ Admin ${email} already exists — nothing to do (use --reset-password to change the password).`);
    return { created: false, updated: false, id: existing.id };
  }

  const user = await userService.createStaffAccount(null, { name, email, password, role: 'admin' });
  log(`  ✔ Admin account created: ${user.email} (id ${user.id})`);
  return { created: true, updated: false, id: user.id };
}

module.exports = { createAdmin };

if (require.main === module) {
  const config = require('../src/config/env'); // loads .env
  const { closePool } = require('../src/db/pool');

  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    console.error('✖ Set these in .env before running admin:create:');
    for (const issue of parsed.error.issues) console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    process.exit(1);
  }

  console.log(`Creating admin in "${config.db.name}"`);
  createAdmin({
    name: parsed.data.ADMIN_NAME,
    email: parsed.data.ADMIN_EMAIL,
    password: parsed.data.ADMIN_PASSWORD,
    resetPassword: process.argv.includes('--reset-password'),
  })
    .then(() => closePool())
    .catch(async (err) => {
      console.error(`✖ ${err.message}`);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
