# Sandarbha (सन्दर्भः) — Context-Aware Sanskrit Learning System

**अर्थः सन्दर्भे प्रकाशते।** (*Meaning becomes clear through context.*)

Sandarbha is an interactive web application designed to teach learners how surrounding words, grammatical clues, and semantic context disambiguate polysemous Sanskrit words—combining authoritative citations from **Amarakosha** and **Sanskrit WordNet (CFILT, IIT Bombay)** with 100+ verified sentence-based MCQs and detailed linguistic explanations.

*Developed by Yaska Team.*

---

## Key Features

- **Sanskrit Word Explorer**: Search and browse 14 polysemous Sanskrit headwords (`बल`, `गुरु`, `गो`, `कर`, `अक्ष`, `रस`, `शास्त्र`, `हरि`, `अर्थ`, `धर्म`, `काल`, `गुण`, `फल`, `पद`) across 115+ lexical senses with Amarakosha verse citations and Sanskrit WordNet synset IDs.
- **Learn by Context**: Inspect real Sanskrit sentences with highlighted target words, English translations, collocation clues, and morphological/grammatical explanations before taking quizzes.
- **Context Detective Quiz**: Interactive sentence-based MCQs (`Demo 10`, `All Verified MCQs`, `Difficult Words`, or `Filter by Word`) with toggleable English translation and context clue hints.
- **Answer Explanation**: Detailed linguistic breakdown explaining why the correct sense fits the sentence and why each competing option is unsuitable.
- **My Progress & Google Sign-In**: Track accuracy, completed questions, difficult words (`<70%`), and previous attempt explanations. Sign in with Google (Firebase Auth) to sync progress privately to Cloud Firestore.
- **Dataset Management (Admin)**: Protected admin portal supporting CSV/TSV & Google Sheets validation, 6-sheet relational inspection (`Words`, `Meanings`, `Sentences`, `MCQs`, `Explanations`, `Review`), and live editorial publishing.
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
- **Backend & Serverless API**: Express (`server.ts` for local/Node runtime) + Vercel Serverless Functions (`/api/*`) + isomorphic bundled dataset (`shared/data/*`)
- **Authentication & Persistence**: Firebase Authentication (Google Sign-In) & Cloud Firestore (`users/{uid}/attempts`, `admins/{uid}`, `editorial_overrides/{overrideId}`)

---

## Project Structure

```text
├── api/                     # Vercel serverless API endpoints (/api/dataset, /api/mcqs, etc.)
├── public/assets/           # Seed CSV datasets and static assets
├── server/                  # Express data store and Firebase Admin token verification helpers
├── shared/                  # Shared types, CSV/TSV parser, and bundled Sanskrit lexicon/MCQs
├── src/
│   ├── components/          # Navbar (desktop + mobile bottom bar), SentenceHighlight, ErrorBoundary
│   ├── contexts/            # Firebase Auth context & Google Sign-In state
│   ├── screens/             # 7 core screens (Home, Word Explorer, Learn, Quiz, Explanation, Progress, Admin)
│   └── utils/               # Quiz deck builder & difficult-word selectors
├── firestore.rules          # Hardened Firestore security rules
├── firebase-blueprint.json  # Firestore data model schema
├── server.ts                # Local & Node production Express server (port 3000)
└── vercel.json              # Vercel build and SPA routing configuration
```

---

## Local Development

```bash
# Install dependencies
npm install

# Start development server (Express + Vite on http://localhost:3000)
npm run dev

# Type-check and lint
npm run lint

# Build production bundle
npm run build
```

---

## Deploying to Vercel

1. Push this repository to GitHub and import it in [Vercel](https://vercel.com/).
2. Vercel automatically detects `vercel.json` (`npm run build`, output directory `dist`) and deploys `/api/*.ts` serverless routes.
3. **Important for Google Sign-In**: Add your live Vercel domain (e.g. `your-app.vercel.app`) under **Firebase Console → Authentication → Settings → Authorized domains**.
4. Review `firestore.rules` before sharing broadly with external users.

---

## Lexical Attribution

- **Amarakosha** ([sanskritkosha.com](https://sanskritkosha.com/))
- **Sanskrit WordNet** ([CFILT, IIT Bombay](https://www.cfilt.iitb.ac.in/indowordnet/))
- **Yaska Project Dataset** (`Sanskrit_Word_Dataset_Yask_Project`)
