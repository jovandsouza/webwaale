import { getDb, type SQLInputValue } from '../db.js';
import type { EnquiryInput, EnquiryStatus } from '../validation/enquiryValidation.js';

export interface EnquiryRow {
  id: number;
  name: string;
  business_name: string;
  email: string;
  phone: string;
  business_type: string;
  package: string;
  message: string;
  source: string;
  notes: string;
  utm: string;
  status: EnquiryStatus;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: number;
  lead_id: number;
  channel: 'website' | 'email' | 'whatsapp' | 'manual';
  direction: 'incoming' | 'outgoing';
  content: string;
  status: string;
  external_message_id: string;
  created_at: string;
}

export interface EnquiryListOptions {
  status?: EnquiryStatus | 'all';
  search?: string;
  limit: number;
  offset: number;
}

export interface EnquiryListResult {
  items: EnquiryRow[];
  total: number;
}

export type StatusCounts = Record<EnquiryStatus | 'total', number>;

const SELECT_COLUMNS =
  'id, name, business_name, email, phone, business_type, package, message, source, notes, utm, status, created_at, updated_at';

export async function createEnquiry(input: EnquiryInput): Promise<EnquiryRow> {
  const db = getDb();
  const utm = [input.utm_source, input.utm_medium, input.utm_campaign]
    .filter((v): v is string => Boolean(v))
    .join('|');
  const result = await db.run(
    `INSERT INTO enquiries (name, business_name, email, phone, business_type, package, message, source, utm, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new') RETURNING id`,
    input.name,
    input.business_name,
    input.email,
    input.phone,
    input.business_type,
    input.package,
    input.message,
    input.source ?? 'website',
    utm,
  );
  const created = await getEnquiryById(Number(result.lastInsertRowid));
  if (!created) {
    throw new Error('Failed to read back the created enquiry.');
  }
  return created;
}

export async function getEnquiryById(id: number): Promise<EnquiryRow | null> {
  const row = await getDb().get<EnquiryRow>(`SELECT ${SELECT_COLUMNS} FROM enquiries WHERE id = ?`, id);
  return row ?? null;
}

/** Looks up a lead by exact (normalized) phone number — used by WhatsApp inbound. */
export async function findLeadByPhone(phone: string): Promise<EnquiryRow | null> {
  const row = await getDb().get<EnquiryRow>(
    `SELECT ${SELECT_COLUMNS} FROM enquiries WHERE phone = ? ORDER BY id DESC LIMIT 1`,
    phone,
  );
  return row ?? null;
}

/** Looks up a lead by exact (normalized) email — used by inbound email association. */
export async function findLeadByEmail(email: string): Promise<EnquiryRow | null> {
  const row = await getDb().get<EnquiryRow>(
    `SELECT ${SELECT_COLUMNS} FROM enquiries WHERE email = ? ORDER BY id DESC LIMIT 1`,
    email.toLowerCase().trim(),
  );
  return row ?? null;
}

export async function listEnquiries(options: EnquiryListOptions): Promise<EnquiryListResult> {
  const db = getDb();
  const where: string[] = [];
  const params: SQLInputValue[] = [];

  if (options.status && options.status !== 'all') {
    where.push('status = ?');
    params.push(options.status);
  }
  if (options.search) {
    where.push(
      '(name LIKE ? ESCAPE \'\\\' OR business_name LIKE ? ESCAPE \'\\\' OR email LIKE ? ESCAPE \'\\\' OR phone LIKE ? ESCAPE \'\\\' OR notes LIKE ? ESCAPE \'\\\')',
    );
    // Escape LIKE wildcards so searching "%" or "_" matches literally.
    const escaped = options.search.replace(/[\\%_]/g, '\\$&');
    const like = `%${escaped}%`;
    params.push(like, like, like, like, like);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM enquiries ${whereSql}`, ...params);
  const total = totalRow?.c ?? 0;
  const items = await db.all<EnquiryRow>(
    `SELECT ${SELECT_COLUMNS} FROM enquiries ${whereSql}
     ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    ...params,
    options.limit,
    options.offset,
  );

  return { items, total };
}

export interface EnquiryUpdate {
  status?: EnquiryStatus;
  notes?: string;
}

export async function updateEnquiry(id: number, update: EnquiryUpdate): Promise<EnquiryRow | null> {
  const db = getDb();
  const sets: string[] = [];
  const params: SQLInputValue[] = [];
  if (update.status !== undefined) {
    sets.push('status = ?');
    params.push(update.status);
  }
  if (update.notes !== undefined) {
    sets.push('notes = ?');
    params.push(update.notes.slice(0, 5000));
  }
  if (sets.length === 0) return getEnquiryById(id);
  sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");
  const result = await db.run(`UPDATE enquiries SET ${sets.join(', ')} WHERE id = ?`, ...params, id);
  if (result.changes === 0) return null;
  return getEnquiryById(id);
}

export async function getStatusCounts(): Promise<StatusCounts> {
  const rows = await getDb().all<{ status: EnquiryStatus; c: number }>(
    'SELECT status, COUNT(*) AS c FROM enquiries GROUP BY status',
  );
  const counts: StatusCounts = {
    total: 0,
    new: 0,
    contacted: 0,
    qualified: 0,
    proposal_sent: 0,
    won: 0,
    lost: 0,
    archived: 0,
  };
  for (const row of rows) {
    counts[row.status] = row.c;
    counts.total += row.c;
  }
  return counts;
}

// --- Messages (unified conversation log) -----------------------------------

export async function listMessages(leadId: number): Promise<MessageRow[]> {
  return getDb().all<MessageRow>(
    'SELECT * FROM messages WHERE lead_id = ? ORDER BY created_at ASC, id ASC',
    leadId,
  );
}

export interface NewMessage {
  channel: MessageRow['channel'];
  direction: MessageRow['direction'];
  content: string;
  status?: string;
  external_message_id?: string;
}

/**
 * True when a message with this provider id already exists for the lead.
 * Webhook providers (WhatsApp, inbound email) retry failed deliveries, so the
 * same provider message id can arrive more than once — dedupe by it instead
 * of storing duplicate conversation entries.
 */
export async function messageExistsByExternalId(leadId: number, externalMessageId: string): Promise<boolean> {
  if (!externalMessageId) return false;
  const row = await getDb().get<{ id: number }>(
    'SELECT id FROM messages WHERE lead_id = ? AND external_message_id = ? LIMIT 1',
    leadId,
    externalMessageId,
  );
  return Boolean(row);
}

export async function addMessage(leadId: number, message: NewMessage): Promise<MessageRow> {
  const db = getDb();
  const result = await db.run(
    `INSERT INTO messages (lead_id, channel, direction, content, status, external_message_id)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    leadId,
    message.channel,
    message.direction,
    message.content.slice(0, 10000),
    message.status ?? 'sent',
    message.external_message_id ?? '',
  );
  const row = await db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', Number(result.lastInsertRowid));
  if (!row) throw new Error('Failed to read back the created message.');
  return row;
}

// --- CSV export --------------------------------------------------------------

/** Builds a CSV string of all leads. Escapes quotes, commas and newlines. */
export async function exportEnquiriesCsv(): Promise<string> {
  const rows = await getDb().all<EnquiryRow>(
    `SELECT ${SELECT_COLUMNS} FROM enquiries ORDER BY created_at DESC, id DESC`,
  );

  const escape = (value: string | number): string => {
    let s = String(value);
    // Spreadsheet formula injection guard: cells starting with = + - @ (or
    // tab/CR) would execute as formulas in Excel/Sheets. Prefix with a single
    // quote so they render as plain text.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    s = s.replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? `"${s}"` : s;
  };

  const header = [
    'id',
    'name',
    'business_name',
    'email',
    'phone',
    'business_type',
    'package',
    'source',
    'status',
    'message',
    'notes',
    'created_at',
    'updated_at',
  ];
  const lines = [header.map(escape).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.id,
        row.name,
        row.business_name,
        row.email,
        row.phone,
        row.business_type,
        row.package,
        row.source,
        row.status,
        row.message,
        row.notes,
        row.created_at,
        row.updated_at,
      ]
        .map(escape)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
