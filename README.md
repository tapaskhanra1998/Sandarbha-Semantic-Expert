# Sandarbha (सन्दर्भः) — Context-Aware Sanskrit Learning System

**अर्थः सन्दर्भे प्रकाशते।** (*Meaning becomes clear through context.*)

Sandarbha is an interactive web application designed to teach learners how surrounding words, grammatical clues, and semantic context disambiguate polysemous Sanskrit words—combining authoritative citations from **Amarakosha** and **Sanskrit WordNet (CFILT, IIT Bombay)** with 100+ verified sentence-based MCQs and detailed linguistic explanations.

*Developed by Yaska Team.*

---

## Key Features

- **Sanskrit Word Explorer**: Search and browse 8,500+ polysemous Sanskrit headwords across 27,000+ lexical senses from **Amarakosha** (with Kāṇḍa.Varga.Verse citations & ślokas) and **Sanskrit WordNet** (with verified synset IDs).
- **Indic Voice Pronunciation**: Listen to any Sanskrit headword, citation form, or example sentence in authentic Indic accent (`sa-IN` / `hi-IN` / `en-IN` offline device voice or server-side Gemini HD Indic TTS when `GEMINI_API_KEY` is configured), with `1×` and `0.75× Slow` learner speed controls.
- **Learn by Context**: Inspect real Sanskrit sentences and verses with highlighted target words, translations, collocation clues, and morphological/grammatical explanations before taking quizzes.
- **Context Detective Quiz**: Interactive sentence-based MCQs (`Demo 10`, `All Verified MCQs`, `Difficult Words`, or `Filter by Word`) with toggleable English translation/clues and strict cross-source deduplication so questions never repeat across dictionaries.
- **Answer Explanation**: Detailed linguistic breakdown explaining why the correct sense fits the sentence and why each competing option is unsuitable.
- **My Progress & Google Sign-In**: Track accuracy, completed questions, difficult words (`<70%`), and previous attempt explanations. Sign in with Google (Firebase Auth) to sync progress privately to Cloud Firestore.
- **Dataset Management (Admin)**: Protected admin portal supporting CSV/TSV, Google Sheets, WordNet TSV, and Sanskrit-Kosha `.txt` (SLP1) validation, 6-sheet relational inspection (`Words`, `Meanings`, `Sentences`, `MCQs`, `Explanations`, `Review`), and live editorial publishing.
- **Mobile-First Experience**: Thumb-friendly bottom navigation bar, horizontal word selectors, responsive progress cards, and large touch targets.

---

## How to Use (Quick Guide)

1. **Explore Words**: Search a Sanskrit word in Devanagari or IAST/transliteration (e.g., `बल`, `guru`, `रस`) to view all Amarakosha and Sanskrit WordNet senses.
2. **Learn by Context**: Open **Learn by Context** to see how case endings, compound structures, and neighboring words determine the exact meaning in a sentence.
3. **Play Context Detective**: Tap the highlighted **Quiz** button, choose the meaning that fits the sentence, and tap **Check Answer** (use *Hide Translation* for an extra challenge).
4. **Review & Track Progress**: Read the option-by-option explanation after each answer, and sign in with Google to save your progress and drill difficult words.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend & Serverless API**: Express (`server.ts` for local/Node runtime) + Vercel Serverless Functions (`/api/*`) + isomorphic bundled dataset (`shared/data/*` + `public/data/*`)
- **Authentication & Persistence**: Firebase Authentication (Google Sign-In) & Cloud Firestore (`users/{uid}/attempts`, `admins/{uid}`, `editorial_overrides/{overrideId}`)

---

## Project Structure

```text
├── api/                     # Vercel serverless API endpoints (/api/dataset, /api/mcqs, /api/tts, etc.)
├── public/
│   ├── assets/              # Seed CSV, WordNet TSV, and Amarakosha SLP1 source files
│   └── data/                # Compact WordNet & Amarakosha polysemous JSON bundles
├── scripts/                 # Lexicon ingestion scripts (ingest-wordnet.ts, ingest-amarakosha.ts)
├── server/                  # Express data store, Gemini Indic TTS helper, and Firebase Admin verification
├── shared/                  # Shared types, SLP1/Devanagari & phonetic helpers, deduplication, and loaders
├── src/
│   ├── components/          # Navbar, PronounceButton (Indic voice), SentenceHighlight, ErrorBoundary
│   ├── contexts/            # Firebase Auth context & Google Sign-In state
│   ├── screens/             # 7 core screens (Home, Word Explorer, Learn, Quiz, Explanation, Progress, Admin)
│   └── utils/               # Indic speech engine (sanskritSpeech.ts) & quiz deck builder
├── firestore.rules          # Hardened Firestore security rules
├── firebase-blueprint.json  # Firestore data model schema
├── server.ts                # Local & Node production Express server (port 3000)
└── vercel.json              # Vercel build and SPA routing configuration
```

---

## Run Sandarbha-Semantic-Expert Locally on Mac and Windows

You can run the same GitHub project on both operating systems. **Node.js + npm** is recommended as the common method because it works reliably across macOS and Windows without extra runtime setup issues.

Repository: [Sandarbha-Semantic-Expert](https://github.com/tapaskhanra1998/Sandarbha-Semantic-Expert)

**What you need:**
- macOS (Apple Silicon or Intel) or Windows 10 / 11
- Git + Node.js LTS + npm
- Browser (Chrome recommended)

### Part A. Install the Prerequisites

#### 1. Install Git

**Mac:** Open Terminal and check if Git is installed:

```bash
git --version
```

If Git is missing, install Apple's command-line tools:

```bash
xcode-select --install
```

**Windows:** Download and install [Git for Windows](https://git-scm.com/downloads). After installation, open Git Bash or PowerShell.

#### 2. Install Node.js and npm

Download the LTS installer from the [Official Node.js download page](https://nodejs.org/en/download/).

Choose the appropriate installer:

| Computer           | Download          |
| ------------------ | ----------------- |
| Mac M1/M2/M3/M4/M5 | macOS ARM64       |
| Mac Intel          | macOS x64         |
| Windows Intel/AMD  | Windows x64 MSI   |
| Windows ARM        | Windows ARM64 MSI |

Install using the default settings, then verify in **Mac Terminal / Windows PowerShell**:

```bash
node -v
npm -v
git --version
```

You should see version numbers for all three.

---

### Part B. Run on macOS

Open Terminal and execute the following commands:

**Step 1 — Clone the repository**

```bash
git clone https://github.com/tapaskhanra1998/Sandarbha-Semantic-Expert.git
```

**Step 2 — Enter the project**

```bash
cd Sandarbha-Semantic-Expert
```

**Step 3 — Install dependencies**

```bash
npm install
```

Wait until the installation finishes.

**Step 4 — Start the application**

```bash
npm run dev
```

**Step 5 — Open in browser**

Open the local URL printed in Terminal (usually `http://localhost:3000`). Do not close Terminal while using the application.

---

### Part C. Run on Windows

Open PowerShell and execute the following commands:

**Step 1 — Clone the repository**

```powershell
git clone https://github.com/tapaskhanra1998/Sandarbha-Semantic-Expert.git
```

**Step 2 — Enter the project**

```powershell
cd Sandarbha-Semantic-Expert
```

**Step 3 — Install dependencies**

```powershell
npm install
```

**Step 4 — Start the application**

```powershell
npm run dev
```

**Step 5 — Open in Chrome**

Open the local URL displayed in PowerShell (usually `http://localhost:3000`).

---

### Part D. Optional: Use Bun Instead of npm

If you prefer Bun, you can install it separately.

**Mac:**

```bash
curl -fsSL https://bun.com/install | bash
```

If an SSL error occurs, install via npm after installing Node.js:

```bash
npm install -g bun
```

**Windows PowerShell:**

```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

Verify and run inside the repository:

```bash
bun --version
bun install
bun run dev
```

Official instructions: [Bun installation guide](https://bun.com/docs/installation).

---

### Part E. Common Errors and Solutions

| Error                        | What to do                                          |
| ---------------------------- | --------------------------------------------------- |
| `node: command not found`    | Install Node.js LTS and reopen Terminal/PowerShell  |
| `npm: command not found`     | Reinstall Node.js LTS                               |
| `git: command not found`     | Install Git                                         |
| `Missing script: dev`        | Verify you are inside `Sandarbha-Semantic-Expert`   |
| `Cannot find module`         | Run `npm install` again                             |
| Firebase configuration error | Check `firebase-applet-config.json` & auth domain   |
| Port already in use          | Stop the other process using port 3000 and retry    |

---

### Part F. Stop and Restart the Application

To stop the local server, press:

```text
Ctrl + C
```

To start it again later, enter the project directory and run `npm run dev` (you do not need to clone or install again).

---

### Part G. Useful Commands for Future Use

| Task                    | Command         |
| ----------------------- | --------------- |
| Start application       | `npm run dev`   |
| Install dependencies    | `npm install`   |
| Build application       | `npm run build` |
| Start production server | `npm run start` |
| Type-check / lint       | `npm run lint`  |
| Update dependencies     | `npm update`    |
| Check Node version      | `node -v`       |

**Important:** Always use the exact local URL displayed in your terminal (typically `http://localhost:3000`).

### Recommended Cross-Platform Workflow

- **MacBook (npm)**: Terminal → Clone → Install → Run
- **Windows (npm)**: PowerShell → Clone → Install → Run
- Keep both computers synchronized via GitHub by committing and pushing changes from one machine and running `git pull` on the other.

---

## Deploying to Vercel

1. Push this repository to GitHub and import it in [Vercel](https://vercel.com/).
2. Vercel automatically detects `vercel.json` (`npm run build`, output directory `dist`) and deploys `/api/*.ts` serverless routes.
3. **Important for Google Sign-In**: Add your live Vercel domain (e.g. `your-app.vercel.app`) and `localhost` under **Firebase Console → Authentication → Settings → Authorized domains**.
4. Review `firestore.rules` before sharing broadly with external users.

---

## Lexical Attribution

- **Amarakosha** ([sanskritkosha.com](https://sanskritkosha.com/))
- **Sanskrit WordNet** ([CFILT, IIT Bombay](https://www.cfilt.iitb.ac.in/indowordnet/))
- **Yaska Project Dataset** (`Sanskrit_Word_Dataset_Yask_Project`)
