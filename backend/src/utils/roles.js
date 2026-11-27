const ROLES = Object.freeze({
  CUSTOMER: 'customer',
  AGENT: 'agent',
  ADMIN: 'admin',
});

const STAFF_ROLES = Object.freeze([ROLES.AGENT, ROLES.ADMIN]);

const isStaff = (role) => STAFF_ROLES.includes(role);

module.exports = { ROLES, STAFF_ROLES, isStaff };
