# interview-assistant

See [docs/architecture.md](docs/architecture.md) for the system diagram, interview RAG/vector-search flow, resume scan workflow, data stores, and runtime boundaries.

## Local setup

1. Copy `Backend/.env.example` to `Backend/.env` and `Frontend/.env.example` to `Frontend/.env`, then set the Supabase project URL and publishable/anon key in each file. Keep secret keys out of the frontend environment.
2. In VS Code, open the Command Palette (`Ctrl+Shift+P`) and run **Tasks: Run Task**, then select **Start Full Project**. This opens separate VS Code integrated terminals for the backend API, interview worker, and frontend.

   To start the services manually in separate terminals:

   ```powershell
   cd Backend
   npm install
   npm run dev
   ```

   ```powershell
   cd Frontend
   npm install
   npm run dev
   ```

3. Resume analysis also requires the Python packages in `ml_training/resume_extraction/requirements.txt`. From the repository root on Windows:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r ml_training\resume_extraction\requirements.txt
   ```

   On other platforms, create the virtual environment with `python3 -m venv .venv` and install the same requirements using its Python executable.

## Persisting resume and job-description reviews

Run [`Backend/sql/resume_reviews.sql`](Backend/sql/resume_reviews.sql), then [`Backend/sql/resume_analysis_jobs.sql`](Backend/sql/resume_analysis_jobs.sql) in the Supabase SQL Editor. The second migration creates the private upload bucket, user-scoped durable analysis queue, worker claim function, and privacy-safe processing metrics. Scans are queued by the API, processed by the resume worker, and saved to `resume_reviews`; uploaded source files are removed after processing succeeds or reaches a terminal failure. A saved review includes extracted resume text, the submitted job description, target role, analysis result, and creation time.

## Persisting interview sessions

Run [`Backend/sql/interviews.sql`](Backend/sql/interviews.sql) and then [`Backend/sql/adaptive_interviews.sql`](Backend/sql/adaptive_interviews.sql) in the Supabase SQL Editor. Re-run `interviews.sql` to apply the owner-scoped interview deletion policy. Re-run it after dashboard summary query changes so score and category aggregates match the report data. The adaptive migration enables pgvector, stores the structured interview profile/rubric/state, creates the private per-session knowledge index, durable evaluation/report jobs, vector retrieval and worker-claim functions, plus system metrics. Interview transcripts, results, and profile data are user-scoped. Raw audio and video frames are not stored or sent to the interview LLM; camera telemetry is sampled on-device at about 1.3 FPS.

### Gemini setup and interview RAG

Create a Gemini API key at [Google AI Studio](https://aistudio.google.com/apikey), copy `Backend/.env.example` to `Backend/.env`, and set `GEMINI_API_KEY` there. Keep the key in the backend only; do not put it in `Frontend/.env` or any `VITE_*` variable. The example selects `AI_PROVIDER=gemini` and defaults to `gemini-3.5-flash-lite` for structured generation; change `GEMINI_MODEL` only to a model with quota in your project. Check [Gemini rate limits](https://aistudio.google.com/rate-limit) and [billing](https://aistudio.google.com/billing) if a request returns 429. Gemini embeddings use 1,536 dimensions to match `vector(1536)` in the adaptive-interview migration.

When adaptive question generation is enabled, the resume, optional job description, and domain/rubric context are chunked and embedded once into the private Supabase pgvector index. On later turns, only the current question and answer are embedded as a retrieval query; the top three stored chunks are sent to the adaptive interviewer. Conversation memory stays in the bounded session state and is not re-embedded on every turn.

Interview Setup and the Interview Room have temporary testing switches for **Adaptive question API** and **AI report generation**. Both default off and their choices are remembered in the browser. With question generation off, the app uses prepared questions and skips profile generation, embeddings, live drafts, and adaptive next-question requests. With report generation off, answer saves do not enqueue AI evaluations and interview completion skips the report worker; the completed interview shows a local answer-and-metrics summary instead. Interview/session and answer persistence requests still run. AI jobs already queued before switching off may finish.

To keep using an OpenAI-compatible provider instead, set `AI_PROVIDER=openai-compatible` and configure `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, and `AI_EMBEDDING_MODEL` in `Backend/.env`. Evaluations and final reports run via the durable database queue. Run the worker as a separate process:

```powershell
cd Backend
npm run worker
```

The interview and resume workers require `SUPABASE_SECRET_KEY` (the legacy `SUPABASE_SERVICE_ROLE_KEY` name is also accepted); keep this secret on the backend only. Run the resume worker in its own terminal with `node src/workers/resumeAnalysisWorker.js` from `Backend`, or use **Start Full Project** in VS Code. The Python resume parser uses the existing `.venv` and `ml_training/resume_extraction/requirements.txt`. Interview setup supports PDF and DOCX resumes.

Resume analysis uses a durable job flow:

| Route | Purpose |
| --- | --- |
| `POST /api/resume/analyze` | Securely upload a PDF/DOCX and enqueue a scan; returns `202` with a job ID. |
| `GET /api/resume/analysis-jobs/active` | Return the signed-in user's most recent queued or running scan. |
| `GET /api/resume/analysis-jobs/:id` | Return scan status and, on completion, its saved review. |
| `GET /api/resume/reviews?limit=20&offset=0` | Return paginated saved scans. |
| `DELETE /api/resume/reviews/:id` | Permanently delete one saved scan and its extracted resume text. |
| `DELETE /api/resume/reviews` | Permanently delete all saved scans for the signed-in user. |

ATS match is a job-specific skills estimate, not a universal ATS guarantee. A numeric match is returned only when the supplied job description yields recognizable skills; otherwise the report explains why a score is unavailable.

Each analysis report records `report.model.analyzerVersion` and `report.model.skillModel`. Bump `ANALYZER_VERSION` in `ml_training/resume_extraction/resume_analyzer.py` when parser, scoring, or model behavior changes so saved reports retain their producing pipeline version.

### Adaptive interview API

All routes below require the signed-in user's bearer token:

| Route | Purpose |
| --- | --- |
| `POST /api/interviews` | Persist initial session state and questions. `enableQuestionApi: false` skips AI profile generation and knowledge embeddings. |
| `POST /api/interviews/:id/answers` | Save transcript, duration and compact audio/video telemetry. `evaluateAnswer: false` skips asynchronous AI answer evaluation. |
| `POST /api/interviews/:id/next` | With `previewOnly: true`, draft once after at least eight spoken words without changing session state. The final call retrieves up to three pre-indexed chunks and generates the definitive question from the complete answer, optionally using the draft as a hint. Returns a closing instruction when question/time limits are reached. |
| `POST /api/interviews/:id/complete` | Persist base session metrics. `generateReport: false` marks the interview complete with a local summary and does not queue the report worker. |
| `GET /api/interviews/:id/result` | Return session/result state and saved answers; the client polls while report processing runs. |
| `GET /api/interviews/history?limit=20&offset=0` | Return a user-scoped, paginated list of saved interviews and their statuses for dashboard history. |
| `PATCH /api/interviews/:id` | Rename an interview by setting `displayName` in its configuration. |
| `DELETE /api/interviews/:id` | Permanently delete one owned interview and its cascading answers, jobs, and report data. |
| `DELETE /api/interviews/history` | Permanently delete all interviews owned by the signed-in user. |

The dashboard history panel supports per-interview rename/delete and confirmed clear-all, with a fixed-height scroll area. The score card and Weekly Goal card are omitted to give history more width.

The current speech transport uses browser SpeechRecognition/SpeechSynthesis with a silence-based turn end and typed-answer fallback. Camera frames never leave the client; MediaPipe is sampled at roughly 1.3 FPS and only compact normalized telemetry is sent. Face and cell-phone detection run on-device; the phone detector uses `Frontend/public/models/mediapipe/efficientdet_lite0.tflite`. Phone detection is advisory and never ends the interview. Report processing shows worker stages, elapsed time, and approximate progress/remaining time based on recent report durations. This implementation does not expose a server WebSocket or provider-specific streamed-audio endpoint; those require selecting and configuring a realtime STT/TTS vendor. The HTTP turn contract is designed so that transport can be added without changing persisted session state or evaluation jobs.

Completed reports include overall/category scores, per-question answer/evaluation history and telemetry, camera/audio summaries, and a seven-day plan. Past reports can be reopened from the dashboard's interview history. Scores based on visual telemetry are treated as estimates, not personality or emotional diagnoses.

Run backend tests with `npm test` from `Backend`. Run the frontend checks with `npm run lint` and `npm run build` from `Frontend`. The GitHub Actions workflow runs these checks plus Python parser syntax validation on pushes and pull requests.

## GitHub Pages frontend deployment

GitHub Pages hosts a free frontend-only preview. Until `VITE_API_URL` is set to a publicly reachable HTTPS backend origin, the preview displays a notice and sign-in, resume scanning, interviews, and saved history are unavailable. The Express API and both workers must be hosted separately; free Render plans do not support background worker services. The workflow uses nonfunctional placeholder Supabase settings unless `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` repository variables are configured. For a full deployment, configure those variables plus `VITE_API_URL`, then configure Supabase Auth redirects and backend CORS for the Pages origin. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.