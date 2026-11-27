const ticketService = require('../services/ticket.service');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

// ---- Customer: always scoped to req.user.id ----

async function createTicket(req, res) {
  const ticket = await ticketService.createTicket(req.user.id, req.validated.body, contextOf(req));
  res.status(201).json({ ticket });
}

async function listMyTickets(req, res) {
  res.status(200).json(await ticketService.listCustomerTickets(req.user.id, req.validated.query));
}

async function getMyTicket(req, res) {
  const ticket = await ticketService.getCustomerTicket(req.user.id, req.validated.params.id);
  res.status(200).json({ ticket });
}

async function listMyTicketMessages(req, res) {
  const messages = await ticketService.listCustomerMessages(req.user.id, req.validated.params.id);
  res.status(200).json({ messages });
}

async function addMyTicketMessage(req, res) {
  const message = await ticketService.addCustomerMessage(req.user.id, req.validated.params.id, req.validated.body.content);
  res.status(201).json({ message });
}

// ---- Staff ----

async function listTickets(req, res) {
  res.status(200).json(await ticketService.listTicketsForStaff(req.user.id, req.validated.query));
}

async function getTicket(req, res) {
  const ticket = await ticketService.getTicketForStaff(req.validated.params.id);
  res.status(200).json({ ticket });
}

async function updateTicket(req, res) {
  const ticket = await ticketService.updateTicket(req.user, req.validated.params.id, req.validated.body, contextOf(req));
  res.status(200).json({ ticket });
}

async function addAgentMessage(req, res) {
  const message = await ticketService.addAgentMessage(req.user, req.validated.params.id, req.validated.body);
  res.status(201).json({ message });
}

async function listNotes(req, res) {
  const notes = await ticketService.listInternalNotes(req.validated.params.id);
  res.status(200).json({ notes });
}

async function addNote(req, res) {
  const note = await ticketService.addInternalNote(req.user, req.validated.params.id, req.validated.body, contextOf(req));
  res.status(201).json({ note });
}

async function getDashboardStats(req, res) {
  res.status(200).json({ stats: await ticketService.getDashboardStats() });
}

async function listStaff(req, res) {
  res.status(200).json({ staff: await ticketService.listStaff() });
}

module.exports = {
  createTicket, listMyTickets, getMyTicket, listMyTicketMessages, addMyTicketMessage,
  listTickets, getTicket, updateTicket, addAgentMessage, listNotes, addNote, getDashboardStats, listStaff,
};
