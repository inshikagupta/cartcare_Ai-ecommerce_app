const bcrypt = require('bcrypt');
const config = require('../config/env');
const AppError = require('../utils/AppError');
const { signAccessToken } = require('../utils/jwt');
const { ROLES, isStaff } = require('../utils/roles');
const { withTransaction } = require('../db/transaction');
const userRepository = require('../repositories/user.repository');
const auditService = require('./audit.service');

const { bcryptRounds } = config.auth;

// Compared against when the email does not exist, so a login for an unknown
// email takes the same time as a wrong password (prevents user enumeration
// by timing).
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('timing-equalizer-not-a-password', bcryptRounds);

const INVALID_CREDENTIALS = () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

/**
 * Self-registration ALWAYS creates a customer. Staff accounts are created
 * only by seed/admin tooling — the role is never taken from the request.
 */
async function register({ name, email, password }, context) {
  const passwordHash = await bcrypt.hash(password, bcryptRounds);

  const user = await withTransaction(async (client) => {
    let created;
    try {
      created = await userRepository.create({ name, email, passwordHash, role: ROLES.CUSTOMER }, client);
    } catch (err) {
      if (err.code === '23505') {
        throw AppError.conflict('An account with this email already exists', 'EMAIL_TAKEN');
      }
      throw err;
    }
    await auditService.record(
      { actorId: created.id, actorType: 'user', action: 'user.registered', entityType: 'user', entityId: created.id },
      context,
      client
    );
    return created;
  });

  return { user, token: signAccessToken(user) };
}

/**
 * @param {'customer'|'staff'} portal  which login page was used; customers
 *   cannot sign in to the staff portal and vice versa.
 */
async function login({ email, password, portal }, context) {
  const record = await userRepository.findByEmailWithPassword(email);
  const passwordMatches = await bcrypt.compare(password, record ? record.passwordHash : DUMMY_PASSWORD_HASH);

  if (!record || !passwordMatches) {
    // No email in the audit metadata (personal data); user id only if known.
    await auditService.record(
      {
        actorId: record ? record.id : null, actorType: 'user', action: 'auth.login_failed',
        entityType: 'user', entityId: record ? record.id : null,
        metadata: { reason: record ? 'wrong_password' : 'unknown_email' },
      },
      context
    );
    throw INVALID_CREDENTIALS();
  }

  if (!record.isActive) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Please contact support.');
  }

  if (portal === 'staff' && !isStaff(record.role)) {
    throw new AppError(403, 'WRONG_PORTAL', 'This account cannot sign in to the staff portal.');
  }
  if (portal === 'customer' && isStaff(record.role)) {
    throw new AppError(403, 'WRONG_PORTAL', 'Staff accounts must use the staff sign-in page.');
  }

  await userRepository.updateLastLogin(record.id);
  await auditService.record(
    { actorId: record.id, actorType: 'user', action: 'auth.login_succeeded', entityType: 'user', entityId: record.id },
    context
  );

  const { passwordHash, ...user } = record; // never return the hash
  return { user, token: signAccessToken(user) };
}

module.exports = { register, login };
