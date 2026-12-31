# Community Hero — Civic Issue Reporting App

A lightweight, full-stack hyperlocal civic issue reporting web app where residents can report neighborhood problems with photos, auto-classify issues using multimodal AI, upvote existing reports, and track live resolution progress.

**Live Demo:** https://community-hero-seven.vercel.app
**Source Code:** https://github.com/Stymshrsh/community-hero

---

## Screenshots

| Live Feed | Report Issue + AI Triage | Admin (Demo) |
| :---: | :---: | :---: |
| ![Feed View](screenshots/feed.png) | ![AI Triage Form](screenshots/report-ai.png) | ![Admin Panel](screenshots/admin.png) |

---

## Key Features

- **Live Civic Feed & KPIs:** Real-time counters for `Total`, `Reported`, `In Progress`, and `Resolved` issues, backed by Supabase PostgreSQL.
- **Search, Filter & Sort:** Filter by status and category pills (`Roads`, `Water`, `Waste`, `Streetlights`, `Other`), search across title/description/location, and sort by **Newest first** or **Most supported**.
- **Multimodal AI Triage:** Upload a photo and/or description and click **Analyze with AI** to auto-fill the title, category, and severity using Gemini (`gemini-3.5-flash-lite`).
- **Persistent Upvoting & Integrity:** One-click support votes tied to persistent browser IDs (`localStorage`), enforced at the database layer with a `UNIQUE (report_id, client_id)` constraint and self-upvote blocking (`creator_client_id`).
- **Admin (Demo) Workflow:** Test the full `Reported → In Progress → Resolved` lifecycle live with instant UI and KPI updates.
- **Light / Dark Mode:** Respects system preference on first load and persists user choice with an anti-flash inline script in `<head>`.

---

## Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **Database & Storage:** Supabase (PostgreSQL, Row Level Security, Storage bucket `report-photos`)
- **Serverless API:** Vercel Serverless Functions (`api/suggest-category.js`)
- **AI Integration:** Google Gen AI SDK (`@google/genai` with `gemini-3.5-flash-lite`)

---

## Engineering Highlights

- **API Key Isolation:** The Gemini API key is stored only in Vercel environment variables and called via `/api/suggest-category`—never exposed in browser code.
- **Client-Side Image Resizing:** Photos are resized on an offscreen HTML `<canvas>` (`resizeImageToBase64`) before being sent to the AI endpoint, keeping requests fast while uploading the original photo untouched to Supabase Storage.
- **Database-Enforced Voting Rules:** Duplicate votes are rejected by PostgreSQL with error code `23505` (handled gracefully in the UI), and authors are blocked from upvoting their own reports.
- **Orphan File Cleanup:** If a photo uploads to Storage successfully but the subsequent database insert fails, `removeOrphan()` deletes the unused file automatically.
- **Resilience & Security:** Uses `escapeHtml()` to prevent XSS, `AbortController` timeouts on AI calls, race-condition guards (`latestLoad` & `aiEditedDuringRequest`), and graceful error fallbacks.

---

## Future Improvements

- **Admin (Demo) Mode:** Status updates are intentionally open in demo mode so reviewers can test the full workflow without signing in. In production, `UPDATE` access on `reports` would be restricted to authenticated admins via Supabase Auth and role-based RLS.
- **Client Identity:** Upvotes and ownership use a `localStorage` client ID rather than user accounts; production would migrate to `auth.uid()` and server-side rate limiting.

---

## Local Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/Stymshrsh/community-hero.git
   cd community-hero
   ```

2. **Configure Supabase**
   - Create a Supabase project with `reports` and `report_supports` tables (including `UNIQUE (report_id, client_id)` and RLS policies) and a public Storage bucket named `report-photos`.
   - Add your public `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `js/config.js`.

3. **Environment Variables**
   - Copy `.env.example` to `.env` (never commit `.env`) and add:
     ```env
     GEMINI_API_KEY=your_gemini_api_key
     ```

4. **Run / Deploy**
   - Deploy to **Vercel** (so `/api/suggest-category` runs as a serverless function) and add `GEMINI_API_KEY` in **Vercel → Project Settings → Environment Variables**.
