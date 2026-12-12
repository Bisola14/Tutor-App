import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (message, status = 400) => { throw new AppError(status, message); };
function field(value, label, max = 120, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) fail(label + ' is invalid.');
  return value.trim();
}
const hashToken = token => createHash('sha256').update(token).digest('hex');
const publicUser = ({ id, name, role, subject, bio }) => ({ id, name, role, subject, bio });
export function createStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','tutor')),
      subject TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id), tutor_id INTEGER NOT NULL REFERENCES users(id),
      subject TEXT NOT NULL, starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending','confirmed','declined','cancelled','completed'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS tutor_slot ON bookings(tutor_id, starts_at) WHERE status IN ('pending','confirmed');
    CREATE UNIQUE INDEX IF NOT EXISTS student_slot ON bookings(student_id, starts_at) WHERE status IN ('pending','confirmed');
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), author_id INTEGER NOT NULL REFERENCES users(id),
      body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  function user(id) { const row = db.prepare('SELECT * FROM users WHERE id=?').get(id); return row && publicUser(row); }
  function register(body) {
    const name = field(body.name, 'Name', 80);
    const email = field(body.email, 'Email', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter a valid email address.');
    const password = body.password;
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) fail('Use a password of 10–128 characters.');
    const role = body.role;
    if (!['student','tutor'].includes(role)) fail('Choose student or tutor.');
    const subject = role === 'tutor' ? field(body.subject, 'Subject', 100) : '';
    if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) fail('Email already registered.', 409);
    const salt = randomBytes(16).toString('hex');
    const stored = salt + ':' + scryptSync(password, salt, 64).toString('hex');
    const { lastInsertRowid } = db.prepare('INSERT INTO users(name,email,password,role,subject) VALUES(?,?,?,?,?)').run(name,email,stored,role,subject);
    return user(Number(lastInsertRowid));
  }
  function login(email, password) {
    if (typeof email !== 'string' || typeof password !== 'string' || password.length > 128) fail('Invalid credentials.', 401);
    const row = db.prepare('SELECT * FROM users WHERE email=?').get(email.trim().toLowerCase());
    const [salt, hash] = row ? row.password.split(':') : ['dummy-salt', '00'.repeat(64)];
    const candidate = scryptSync(password, salt, 64);
    if (!row || !timingSafeEqual(candidate, Buffer.from(hash,'hex'))) fail('Invalid credentials.', 401);
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hashToken(token), row.id, Date.now()+86400000);
    return { token, user: publicUser(row) };
  }
  function session(token) {
    if (!token) return null;
    const row = db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(hashToken(token), Date.now());
    return row ? user(row.user_id) : null;
  }
  function profile(actor, body) {
    const name = field(body.name,'Name',80);
    const subject = actor.role === 'tutor' ? field(body.subject,'Subject',100) : '';
    const bio = field(body.bio || '', 'Bio', 500, 0);
    db.prepare('UPDATE users SET name=?,subject=?,bio=? WHERE id=?').run(name,subject,bio,actor.id);
    return user(actor.id);
  }
  function tutors(q='') {
    const query = '%' + String(q).slice(0,100) + '%';
    return db.prepare("SELECT id,name,role,subject,bio FROM users WHERE role='tutor' AND (name LIKE ? OR subject LIKE ?) ORDER BY name").all(query,query);
  }
  function booking(actor,id) {
    const row = db.prepare('SELECT * FROM bookings WHERE id=? AND (student_id=? OR tutor_id=?)').get(id,actor.id,actor.id);
    if (!row) fail('Booking not found.',404);
    return row;
  }
  function book(actor,body) {
    if (actor.role !== 'student') fail('Only students can request lessons.',403);
    const tutor = user(Number(body.tutorId));
    if (!tutor || tutor.role !== 'tutor') fail('Tutor not found.',404);
    const subject = field(body.subject,'Lesson topic',120);
    const starts = new Date(body.startsAt);
    if (!Number.isFinite(starts.getTime()) || starts.getTime() <= Date.now() || starts.getUTCSeconds() || starts.getUTCMilliseconds() || starts.getUTCMinutes() % 30 !== 0) fail('Choose a future hour-long slot starting on a half-hour boundary.');
    const iso = starts.toISOString();
    if (db.prepare("SELECT id FROM bookings WHERE (tutor_id=? OR student_id=?) AND starts_at>? AND starts_at<? AND status IN ('pending','confirmed')").get(tutor.id,actor.id,new Date(starts.getTime()-3600000).toISOString(),new Date(starts.getTime()+3600000).toISOString())) fail('That slot is already booked.',409);
    try {
      const { lastInsertRowid } = db.prepare('INSERT INTO bookings(student_id,tutor_id,subject,starts_at) VALUES(?,?,?,?)').run(actor.id,tutor.id,subject,iso);
      return booking(actor,Number(lastInsertRowid));
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) fail('That slot is already booked.',409);
      throw error;
    }
  }
  function listBookings(actor) {
    return db.prepare('SELECT b.*, s.name AS student_name, t.name AS tutor_name FROM bookings b JOIN users s ON s.id=b.student_id JOIN users t ON t.id=b.tutor_id WHERE b.student_id=? OR b.tutor_id=? ORDER BY starts_at').all(actor.id,actor.id);
  }
  function transition(actor,id,status) {
    const row = booking(actor,id);
    const isTutor = row.tutor_id === actor.id;
    const allowed = row.status === 'pending' ? (isTutor ? ['confirmed','declined','cancelled'] : ['cancelled']) :
      row.status === 'confirmed' ? (isTutor ? ['cancelled', ...(Date.parse(row.starts_at)+3600000 <= Date.now() ? ['completed'] : [])] : ['cancelled']) : [];
    if (!allowed.includes(status) || (status === 'confirmed' && Date.parse(row.starts_at) <= Date.now())) fail('This status change is not allowed.',409);
    db.prepare('UPDATE bookings SET status=? WHERE id=?').run(status,id);
    return booking(actor,id);
  }
  function messages(actor,id) {
    booking(actor,id);
    return db.prepare('SELECT m.id,m.body,m.created_at,u.name AS author FROM messages m JOIN users u ON u.id=m.author_id WHERE booking_id=? ORDER BY m.id').all(id);
  }
  function message(actor,id,body) {
    booking(actor,id);
    const content = field(body,'Message',1000);
    db.prepare('INSERT INTO messages(booking_id,author_id,body) VALUES(?,?,?)').run(id,actor.id,content);
    return messages(actor,id);
  }
  return { register,login,session,profile,tutors,book,listBookings,transition,messages,message,
    logout: token => { if(token) db.prepare('DELETE FROM sessions WHERE token=?').run(hashToken(token)); },
    close: () => db.close() };
}
