# Tutor App — Student & Tutor Portal

A full-stack tutoring and lesson-management prototype. This repository began as a project concept in 2024 during the AIMlearning period at Centria University of Applied Sciences. In December 2026, the concept was implemented as a new, self-contained portfolio application.

Students can discover tutors, request lessons and communicate with their assigned tutors. Tutors can manage their teaching profiles and respond to lesson requests. Both roles have a dashboard to track lesson progress.

## Features

- Student and tutor registration, sign-in and sign-out.
- Individual profiles, searchable tutor directory and teaching subjects.
- One-hour lesson scheduling with overlapping-slot conflict checks.
- Role-based booking workflow: request, confirm, decline, cancel and complete.
- Private booking-specific message threads.
- Dashboard counts for pending, confirmed and completed lessons.
- SQLite persistence, parameterized queries, salted scrypt password hashes and expiring cookie sessions.
- Responsive HTML/CSS/JavaScript interface and JSON REST API.
- Automated database and HTTP integration tests.

## Technology stack

Node.js 24+ · SQLite (node:sqlite) · JavaScript ES modules · HTML · CSS · Node.js Test Runner

This implementation uses Node's built-in HTTP server and SQLite module, so no third-party packages or external database accounts are required.

## Run locally

Requirements: Node.js 24 or later.

```bash
git clone https://github.com/Bisola14/Tutor-App.git
cd Tutor-App
npm start
```

Open http://127.0.0.1:3000.

The application creates its SQLite database at `data/tutor.sqlite` on first launch. Set `TUTOR_DB` for an alternate database path or `PORT` for another local port.

### Try the booking workflow

1. Register a fictitious tutor account, enter a teaching subject, sign in and update the tutor biography.
2. Sign out and register a fictitious student account with a different email address.
3. Sign in as the student, search for the tutor and request a future one-hour lesson. Slots start on 30-minute boundaries; times are entered in the browser's local timezone and stored in UTC.
4. Sign back in as the tutor and confirm the request.
5. Open Messages under the lesson to exchange a message between the two accounts. Use Refresh to retrieve new messages.
6. Cancel a lesson if needed; confirmed lessons can be marked complete by the tutor after the scheduled hour has elapsed.

No real student information is required. This app does not send emails or external notifications.

## Architecture

```text
Browser UI (public/)
        |
        | JSON / HTTP
        v
server.js — routes, authentication, request handling
        |
        v
store.js — validation, business logic, SQLite queries
        |
        v
SQLite — users, sessions, bookings, messages
```

## API overview

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | /api/register | Register a student or tutor |
| POST | /api/login | Start a session |
| POST | /api/logout | End the session |
| GET, PATCH | /api/me | Read or edit own profile |
| GET | /api/tutors?q=Python | Find tutors by subject/name |
| GET, POST | /api/bookings | List own lessons or request a lesson |
| PATCH | /api/bookings/:id | Change lesson status |
| GET, POST | /api/bookings/:id/messages | Read or send lesson messages |

Protected routes require a valid session cookie; booking data and messages are restricted to the participating tutor and student. Writes use JSON requests.

## Tests

```bash
npm test
```

Tests cover registration, authentication, session invalidation, search, scheduling conflicts, permissions, booking transitions, message access, SQLite persistence and HTTP endpoints. They use temporary or in-memory databases.

## Scope and next steps

This is a functional local portfolio prototype, not an official student service. It uses local password authentication rather than Google OAuth and SQLite rather than MongoDB. It does not implement administrator accounts, real-time messaging or email notifications. Public deployment would require HTTPS, secure cookies, authentication rate limits, account recovery, privacy controls, backups and a deployment review.
