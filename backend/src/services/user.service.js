const bcrypt = require('bcrypt');
const config = require('../config/env');
const userRepository = require('../repositories/user.repository');
const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/transaction');
const auditService = require('./audit.service');

async function getById(id) {
  const user = await userRepository.findById(id);
  if (!user) throw AppError.notFound('User not found', 'USER_NOT_FOUND');
  return user;
}

async function listUsers({ role, page, limit }) {
  const { items, total } = await userRepository.list({ role, limit, offset: (page - 1) * limit });
  return {
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/**
 * Creates a staff (agent/admin) account. Public registration can only ever
 * create customers, so this admin-only path is the only way to add staff.
 * @param {object|null} actor  admin performing it (null = setup command)
 */
async function createStaffAccount(actor, { name, email, password, role }, context = {}) {
  if (!['agent', 'admin'].includes(role)) throw AppError.badRequest('Staff role must be agent or admin');
  const passwordHash = await bcrypt.hash(password, config.auth.bcryptRounds);

  return withTransaction(async (client) => {
    let user;
    try {
      user = await userRepository.create({ name, email, passwordHash, role }, client);
    } catch (err) {
      if (err.code === '23505') throw AppError.conflict('An account with this email already exists', 'EMAIL_TAKEN');
      throw err;
    }
    await auditService.record(
      { actorId: actor?.id || null, actorType: actor ? 'user' : 'system', action: 'user.staff_created', entityType: 'user', entityId: user.id,
        metadata: { role } },
      context,
      client
    );
    return user;
  });
}

/** Activate / deactivate an account. Deactivated users are logged out on their next request. */
async function setActive(adminUser, userId, isActive, context = {}) {
  if (userId === adminUser.id && !isActive) {
    throw AppError.unprocessable('You cannot deactivate your own account.', 'CANNOT_DEACTIVATE_SELF');
  }
  return withTransaction(async (client) => {
    const user = await userRepository.setActive(userId, isActive, client);
    if (!user) throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    await auditService.record(
      { actorId: adminUser.id, actorType: 'user', action: isActive ? 'user.activated' : 'user.deactivated', entityType: 'user', entityId: userId },
      context,
      client
    );
    return user;
  });
}

module.exports = { getById, listUsers, createStaffAccount, setActive };
