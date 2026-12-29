# System architecture

This document describes the architecture implemented in this repository. It distinguishes runtime services from offline model-training assets and shows the synchronous API, durable job, RAG, and browser-media flows.

## 1. System / container view

```mermaid
flowchart LR
    Candidate([Candidate])

    subgraph Browser["Browser: React 19 + Vite SPA"]
        SPA["React Router application<br/>Auth, dashboard, resume, interview"]
        SupabaseJS["Supabase JS Auth client<br/>public anon key"]
        WebSpeech["Browser speech APIs<br/>recognition and synthesis"]
        MediaPipe["On-device MediaPipe<br/>face and phone signals"]
        BrowserModels["Browser model assets<br/>FaceLandmarker and EfficientDet"]
    end

    subgraph AppServices["Application services"]
        API["Express 5 API<br/>routes, controllers, validation,<br/>CORS, Helmet and rate limits"]
        RLSClient["Request-scoped Supabase client<br/>user access token; RLS applies"]
        ResumeWorker["Resume analysis worker<br/>durable queue consumer"]
        InterviewWorker["Interview worker<br/>evaluation and report consumer"]
        PythonAnalyzer["Python analyzer subprocess<br/>pypdf, python-docx, PyTorch, Transformers"]
    end

    subgraph Supabase["Supabase project"]
        Auth["Supabase Auth"]
        Postgres[("Postgres / PostgREST<br/>sessions, answers, reviews,<br/>queues and metrics")]
        PGVector["pgvector index<br/>interview_knowledge_chunks<br/>1536 dimensions; cosine/HNSW"]
        PrivateStorage[("Private Storage buckets<br/>resume-analysis-uploads<br/>interview-resumes")]
    end

    subgraph AIProvider["Configured external AI provider"]
        LLM["Gemini or OpenAI-compatible API<br/>generation and embeddings"]
    end

    ModelArtifacts[("Server-side local artifacts<br/>ml_models/skill_ner_model<br/>master_skill_vocabulary.csv")]
    MediaPipeCDN["MediaPipe WASM CDN"]
    OfflineTraining["Offline model experimentation<br/>not a request-time service"]

    Candidate --> SPA
    SPA --> SupabaseJS
    SupabaseJS -->|sign-in and session| Auth
    SPA -->|HTTPS REST + Bearer JWT| API
    API -->|verify token with getUser| Auth
    API --> RLSClient
    RLSClient -->|user-scoped queries and RPCs| Postgres
    API -->|user-scoped upload/download| PrivateStorage

    API -->|optional profile, embeddings,<br/>adaptive question generation| LLM
    API -->|enqueue interview jobs| Postgres

    ResumeWorker -->|claim_resume_analysis_job<br/>and persist results; service role| Postgres
    ResumeWorker -->|download and remove scan uploads| PrivateStorage
    ResumeWorker -->|spawn local subprocess| PythonAnalyzer
    PythonAnalyzer -->|load weights and vocabulary| ModelArtifacts

    InterviewWorker -->|claim jobs and persist evaluation/report<br/>with service role| Postgres
    InterviewWorker -->|answer evaluation and report generation| LLM

    Postgres --- PGVector
    API -->|embed and retrieve interview context| PGVector

    SPA --> WebSpeech
    SPA --> MediaPipe
    MediaPipe --> BrowserModels
    MediaPipe -. loads WASM .-> MediaPipeCDN
    SPA -->|transcript text and compact telemetry;<br/>not raw camera frames| API

    OfflineTraining -. produces artifacts manually .-> ModelArtifacts
```

### Runtime boundaries

- The frontend is a browser SPA. It uses Supabase Auth for sign-in and sends the resulting access token to the API.
- The Express API is the synchronous application boundary. It validates tokens, applies request limits, and uses a user-scoped Supabase client for normal user data access.
- The interview and resume workers are separate Node.js processes. They claim jobs from Postgres rather than from Redis or another queue service.
- The resume worker starts Python as a local child process. There is no separate Python HTTP server.
- Interview generation and embeddings use the configured AI provider when those options are enabled. Resume ATS analysis runs in the local Python analyzer and does not call the interview LLM.
- Browser speech recognition/synthesis and camera analysis are separate from server processing. The app sends transcript text and compact metrics, not raw camera frames.
- Offline training notebooks and datasets are not called in the live request path. The current analyzer loads the checked-in `ml_models/skill_ner_model` artifact and `master_skill_vocabulary.csv`.

## 2. Interview RAG and vector-search flow

The interview RAG pipeline indexes role context once per interview, then retrieves a small set of relevant chunks for each adaptive turn.

```mermaid
flowchart TD
    Setup["Interview setup<br/>role, experience, domain"]
    Resume["Optional private resume upload"]
    JD["Optional job description"]
    Profile["API prepares profile, topics and rubric<br/>when AI question features are enabled"]
    Sources["Context sources<br/>resume text, job description, domain and rubric"]
    Chunk["Normalize and split text<br/>900-character chunks; 120-character overlap"]
    EmbedDocs["Embedding provider<br/>RETRIEVAL_DOCUMENT"]
    Store[("Supabase interview_knowledge_chunks<br/>source, content, user/session IDs,<br/>vector(1536); HNSW cosine index")]
    Answer["Current question + candidate answer"]
    EmbedQuery["Embedding provider<br/>RETRIEVAL_QUERY"]
    Search["match_interview_knowledge_chunks<br/>user/session-scoped cosine search;<br/>up to 3 results"]
    Prompt["Adaptive prompt<br/>answer, state, rubric, telemetry,<br/>recent bounded history and retrieved chunks"]
    Generate["AI provider returns validated<br/>next question, topic, decision and difficulty"]
    Persist["API saves next question and session state"]
    Room["Browser interview room"]

    Setup --> Profile
    Resume --> Profile
    JD --> Profile
    Profile --> Sources --> Chunk --> EmbedDocs --> Store
    Room --> Answer --> EmbedQuery --> Search
    Store --> Search
    Search --> Prompt --> Generate --> Persist --> Room
```

The index is per interview and owned by the authenticated user. Context is embedded at setup; the current answer/question is embedded as a retrieval query. The API retrieves no more than three chunks and sends those with the adaptive prompt. Embedding dimensions must match the database's `vector(1536)` column. With question generation disabled, setup skips profile generation and knowledge indexing; the app uses prepared questions instead.

## 3. Resume analysis workflow

```mermaid
flowchart TD
    User([Candidate]) --> UI["Resume analyzer<br/>PDF/DOCX + optional target role/JD"]
    UI -->|POST /api/resume/analyze + JWT| API["Express API"]
    API --> Validate["Authenticate, validate extension and size"]
    Validate -->|user-scoped upload| Bucket[("Private resume-analysis-uploads bucket")]
    Validate -->|insert status=queued| Jobs[("resume_analysis_jobs")]
    API -->|202 Accepted + jobId| UI

    Worker["Resume analysis worker"] -->|claim_resume_analysis_job RPC| Jobs
    Worker -->|download to OS temporary file| Bucket
    Worker -->|spawn with --file and --job-description| Python["resume_analyzer.py"]
    Python --> Extract["pypdf / python-docx extraction<br/>text normalization and section detection"]
    Extract --> Skills["Local skill NER model<br/>+ master vocabulary"]
    Skills --> Match["Match resume skills to JD skills<br/>required weight 2; preferred weight 1"]
    Match --> Report["Report: score or N/A, skill gaps,<br/>sections, evidence and recommendations"]
    Report -->|save extracted text and analysis| Reviews[("resume_reviews")]
    Report -->|completed, progress 100| Jobs
    Worker -->|remove original upload on terminal state| Bucket

    UI -->|poll active/job endpoint| API
    API -->|status and saved review| UI
    UI --> History["Separate resume history page"]
    History -->|delete one or clear history| API
    History -->|practice missing skills| Practice["Resume-to-interview setup"]

    Python -. unreadable file: fail without retry .-> Failed["Terminal failure and cleanup"]
    Python -. transient error: retry with backoff .-> Jobs
```

### Resume score interpretation

The score is a job-specific, vocabulary-based skills estimate:

`(2 × matched required skills + matched preferred skills) / (2 × required skills + preferred skills) × 100`

If there is no job description or no recognized job-description skills, role-specific ATS scoring is unavailable (`N/A`). Education is reported separately and does not change this score. It is not a guarantee of how an external applicant-tracking system will rank a resume.

The saved `resume_reviews` row includes extracted resume text, job description, target role, analysis, and report metadata. Users can delete saved reviews; scan uploads are removed by the worker after success or terminal failure. The analyzer/model label is included in reports to identify the producing pipeline.

## 4. Interview lifecycle

```mermaid
sequenceDiagram
    actor Candidate
    participant SPA as React SPA
    participant API as Express API
    participant Auth as Supabase Auth
    participant DB as Supabase Postgres + pgvector
    participant Storage as Supabase private Storage
    participant AI as Configured AI provider
    participant Worker as Interview worker

    Candidate->>SPA: Sign in and configure role/interview
    SPA->>Auth: Supabase JS sign-in
    SPA->>API: POST /api/interviews with Bearer access token
    API->>Auth: Validate token with getUser
    opt Resume supplied
        SPA->>API: POST /api/interviews/resume
        API->>Storage: Store private user-scoped resume
        API->>Storage: Download for text extraction during setup
    end
    opt AI question preparation enabled
        API->>AI: Profile/rubric generation and document embeddings
        API->>DB: Save session and embedded context chunks
    end
    API->>DB: Save session/questions/configuration/state
    API-->>SPA: Interview ID and start state

    loop Each interview turn
        Candidate->>SPA: Speak or type answer
        SPA->>SPA: Browser speech APIs; on-device camera analysis
        SPA->>API: POST answer + transcript + compact telemetry
        API->>DB: Upsert interview_answers
        opt Per-answer evaluation enabled
            API->>DB: Enqueue evaluate_turn job
            Worker->>DB: Claim job and load answer/session
            Worker->>AI: Evaluate answer against rubric
            Worker->>DB: Save evaluation/state and complete job
        end
        opt Adaptive question generation enabled
            SPA->>API: POST /next with current answer
            API->>AI: Embed retrieval query
            API->>DB: Retrieve up to 3 RAG chunks
            API->>AI: Generate structured next question
            API->>DB: Persist question and updated state
            API-->>SPA: Next question
        end
    end

    Candidate->>SPA: Finish interview
    SPA->>API: POST /complete
    API->>DB: Save metrics, mark processing, enqueue final_report
    SPA->>API: Poll GET /result
    Worker->>DB: Claim final_report after pending turn jobs
    Worker->>AI: Generate validated report and 7-day plan
    Worker->>DB: Save report, mark completed, record metrics
    API-->>SPA: Completed report
    SPA-->>Candidate: Show report and interview history
```

The API uses HTTP request/response calls and polling; no WebSocket or realtime audio transport is implemented. If AI report generation is switched off, completion uses the local answer/metrics summary and does not enqueue a final report.

## 5. Main data stores

| Store | Main records | Purpose |
|---|---|---|
| Supabase Auth | User identities and access tokens | Sign-in and API token verification. |
| `user_profiles` | User profile and profile resume metadata | Onboarding and profile pages. |
| `resume_analysis_jobs` | Owner, storage path, status, stage, attempts, review reference | Durable resume scan queue and progress. |
| `resume_reviews` | Extracted text, job description, target role and analysis JSON | Saved resume analysis/history. |
| `resume_analysis_logs` | Job reference, latency, analysis/save durations, safe error code | Resume processing metrics. |
| `interview_sessions` | Configuration, questions, profile, rubric, session state, result/status | Interview lifecycle and final report. |
| `interview_answers` | Interview ID, question index, answer and duration | Saved answer transcripts. |
| `interview_jobs` | Job type, dedupe key, payload, retry/lease state | Durable answer evaluation and final report queue. |
| `interview_knowledge_chunks` | Interview/user IDs, source, text chunk, 1536-D vector | Interview RAG index. |
| `interview_system_logs` | Job type, latency, token usage and safe error code | AI/job processing metrics. |
| Supabase Storage | Private `resume-analysis-uploads` and `interview-resumes` buckets | Resume uploads; storage object policies scope paths by user ID. |

## 6. API/process map

- **API routes:** `/api/auth`, `/api/profile`, `/api/resume`, `/api/interviews`.
- **Resume scan:** `POST /api/resume/analyze`; poll `/api/resume/analysis-jobs/active` or `/api/resume/analysis-jobs/:id`; review list/detail and delete routes under `/api/resume/reviews`.
- **Interview:** create session, upload optional resume, save answers, request next question, complete, poll result, and manage history under `/api/interviews`.
- **Background processes:** Express API, interview worker (`npm run worker`), resume worker (`node src/workers/resumeAnalysisWorker.js`), and Python subprocess invoked only by the resume worker.
- **Local development:** VS Code's **Start Full Project** task starts the frontend, API, and both workers.

## 7. Security, privacy, and known lifecycle notes

- Browser keys are public Supabase anon/publishable keys. Supabase service/secret keys belong only in backend and worker environments.
- API requests carry the user's bearer token. Normal database operations use a user-scoped client so RLS applies; workers use service-role credentials for trusted job processing.
- Both resume buckets are private and use user-ID-prefixed storage paths. Upload limits and endpoint rate limits are enforced by the API.
- Raw camera frames remain in the browser. The application stores/sends compact telemetry. Answer transcripts and, when enabled, resume/JD context can be sent to the configured AI provider for interview features.
- Resume scan uploads are cleaned up by the resume worker after terminal processing. Saved extracted resume text remains in `resume_reviews` until user deletion.
- **Known storage cleanup gap:** interview history deletion removes database records, but the current deletion handler does not explicitly remove the corresponding `interview-resumes` storage object. Treat this as a lifecycle issue to address before promising complete interview-resume deletion.
- Apply Supabase migrations in order: `resume_reviews.sql`, then `resume_analysis_jobs.sql`; and `interviews.sql`, then `adaptive_interviews.sql`. Source code does not apply these migrations automatically.

## 8. Source map

- Frontend routes: `Frontend/src/App.jsx`
- API setup and rate limits: `Backend/src/app.js`
- Interview controller and routes: `Backend/src/controllers/interviewController.js`, `Backend/src/routes/interviewRoutes.js`
- Interview AI, RAG, validation and embeddings: `Backend/src/services/interviewAI.js`
- Interview worker: `Backend/src/workers/interviewWorker.js`
- Resume job controller and worker: `Backend/src/controllers/resumeAnalysisJobController.js`, `Backend/src/workers/resumeAnalysisWorker.js`
- Resume parser and scoring: `ml_training/resume_extraction/resume_analyzer.py`
- Supabase schema and policies: `Backend/sql/*.sql`
- Local startup tasks: `.vscode/tasks.json`
