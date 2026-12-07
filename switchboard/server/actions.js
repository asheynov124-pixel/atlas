// A send, a payment, or a delete. Each one is proposed and then waits on the
// same approval card as a terminal command. Nothing happens before a yes.

export const ACTION_NAMES = ['request_send', 'request_payment', 'request_delete'];

export const REPORT_TOOL = {
  name: 'report_check',
  description:
    'Say whether this scheduled check needs the owner. Call it once. needs_you is false and message is empty when nothing needs him. needs_you is true only when he should read message before the next check. Do not use this to send a status update.',
  input_schema: {
    type: 'object',
    properties: {
      needs_you: { type: 'boolean', description: 'True only when something needs him.' },
      message: { type: 'string', description: 'What he should read. Empty when needs_you is false.' },
    },
    required: ['needs_you', 'message'],
    additionalProperties: false,
  },
};

export const ACTION_TOOLS = [
  {
    name: 'request_send',
    description:
      'Propose a send. It waits on his approval card and is not sent until he says yes. Use this instead of claiming you already sent it.',
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Who it would go to.' },
        what: { type: 'string', description: 'The message or document to send.' },
        reason: { type: 'string', description: 'One plain sentence: why this needs to be sent.' },
      },
      required: ['to', 'what', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'request_payment',
    description:
      'Propose a payment. It waits on his approval card. Switchboard does not move money; the card is the decision, and nothing is paid until he says yes.',
    input_schema: {
      type: 'object',
      properties: {
        amount: { type: 'string', description: 'How much, in his own words, such as "$25".' },
        payee: { type: 'string', description: 'Who would be paid.' },
        reason: { type: 'string', description: 'One plain sentence: why this payment is proposed.' },
      },
      required: ['amount', 'payee', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'request_delete',
    description:
      'Propose deleting one file in a project library. It waits on his approval card. Pass the file name exactly as it is listed. Nothing is deleted until he says yes.',
    input_schema: {
      type: 'object',
      properties: {
        what: { type: 'string', description: 'The library file name to delete.' },
        reason: { type: 'string', description: 'One plain sentence: why this file should be deleted.' },
      },
      required: ['what', 'reason'],
      additionalProperties: false,
    },
  },
];

// A routine reports once, the way a morning check does. memory is one line
// for this bot's own dated log. It is not a send.
export const ROUTINE_TOOL = {
  name: 'routine_report',
  description:
    'Report this routine. Call it once. needs_you is false and message is empty when nothing needs him. memory is one short line for this bot\'s own work log, or empty when there is nothing new to record. Do not use this to send a status update.',
  input_schema: {
    type: 'object',
    properties: {
      needs_you: { type: 'boolean', description: 'True only when something needs him.' },
      message: { type: 'string', description: 'What he should read. Empty when needs_you is false.' },
      memory: { type: 'string', description: 'One line for this bot\'s own dated work log. Empty if nothing changed.' },
    },
    required: ['needs_you', 'message'],
    additionalProperties: false,
  },
};

// The bot writes its own log while he is talking to it. Rules stay his.
export const REMEMBER_TOOL = {
  name: 'remember',
  description:
    'Append one short line to this bot\'s own dated work log. The log is not shared with other bots. This does not change the bot\'s rules, and it does not send, pay, or delete anything.',
  input_schema: {
    type: 'object',
    properties: {
      note: { type: 'string', description: 'One line to remember.' },
    },
    required: ['note'],
    additionalProperties: false,
  },
};

export function isAction(name) {
  return ACTION_NAMES.includes(name);
}

// The text the approval card shows, and the text he can edit before he says yes.
export function actionText(call) {
  const input = call?.input || {};
  if (call?.name === 'request_send') return `To: ${String(input.to || '').trim()}\n${String(input.what || '').trim()}`.trim();
  if (call?.name === 'request_payment') return `${String(input.amount || '').trim()} to ${String(input.payee || '').trim()}`.trim();
  if (call?.name === 'request_delete') return String(input.what || '').trim();
  return '';
}

export function actionReason(call) {
  return typeof call?.input?.reason === 'string' ? call.input.reason.trim() : '';
}

export function validAction(call) {
  if (!call || call.invalid || !isAction(call.name)) return false;
  const input = call.input || {};
  if (call.name === 'request_send') return text(input.to) && text(input.what) && text(input.reason);
  if (call.name === 'request_payment') return text(input.amount) && text(input.payee) && text(input.reason);
  if (call.name === 'request_delete') return text(input.what) && text(input.reason);
  return false;
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
