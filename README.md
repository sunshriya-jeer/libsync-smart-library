# LibSync – Smart Library Management System

**Live Deployment:** https://libsync-smart-library-zmvm.vercel.app  
**GitHub Repository:** https://github.com/sunshriya-jeer/libsync-smart-library

---

## Problem Statement

Campus libraries often rely on manual sign-in sheets or disconnected tools for tracking student entry, seat availability, and reading-room occupancy. Without real-time visibility, students waste time searching for free seats while librarians lack accurate attendance, session duration, and peak-hour analytics.

## Solution

**LibSync** is a responsive smart library management system that connects barcode-based entry/exit scanning, live seat occupancy tracking, 30-minute student seat reservations, and role-based operational dashboards into a unified web application backed by Supabase.

---

## Key Features

- **Barcode Check-In / Check-Out:** Fast entry/exit scanning with automatic active-session detection and seat assignment/release.
- **Seat Reservations:** Students can browse sections (`A`–`D`), reserve an available seat for 30 minutes, and view live countdowns.
- **Live Occupancy Tracking:** Real-time seat map (`free`, `occupied`, `reserved`, `maintenance`) and inside-library student counts.
- **Student Portal:** Dedicated mobile-friendly portal with digital library pass, live session status, seat reservation, and visit history.
- **Role-Based Dashboards:** Tailored experiences for **Admin**, **Librarian**, and **Student** roles.
- **Reports & Analytics:** Peak-hour trends, section usage, visit charts, and average session duration metrics across configurable time periods.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Backend & Auth:** Supabase (PostgreSQL, Row Level Security, Supabase Auth, RPC functions)

---

## Temporary Hackathon Evaluation Mode

> **Important Notice:** For hackathon judging, LibSync is currently configured in a **temporary authentication-free evaluation mode**.
> - Judges can open the deployed site directly without entering an email or password and switch between **Admin**, **Librarian**, and **Student** views using the `Eval:` role switcher in the header.
> - In this mode, the app uses **safe, non-sensitive in-memory mock data** (`src/services/evaluationStore.ts`) and does **not** expose real student records or administrative database operations.
> - This mode is **not** production authentication. All original Supabase authentication flows (`src/hooks/useAuth.ts`) and PostgreSQL Row Level Security (RLS) policies (`supabase/*.sql`) remain completely preserved.

### Restoring Normal Authentication

To restore normal Supabase authentication and RLS-backed database access:

1. Open `src/config/evaluationMode.ts` and set:
   ```ts
   export const HACKATHON_EVALUATION_MODE = false
   ```
   *(Or set `VITE_HACKATHON_EVALUATION_MODE=false` in your environment variables.)*
2. Rebuild and redeploy the application:
   ```bash
   npm run build
   ```

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js 18+ and `npm`
- A Supabase project (if running with normal authentication enabled)

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Variables
Create a local `.env` file in the project root (never commit `.env` to Git):

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
# Optional: set to "false" to disable temporary hackathon evaluation mode
# VITE_HACKATHON_EVALUATION_MODE=false
```

### 4. Run Locally
```bash
npm run dev
```

### 5. Lint & Production Build
```bash
npm run lint
npm run build
```
