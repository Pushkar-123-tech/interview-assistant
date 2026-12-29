import { lazy } from "react";

const InterviewSetup = lazy(() => import("./InterviewSetup"));
const ResumePracticeSetup = lazy(() => import("./ResumePracticeSetup"));

const InterviewSetupEntry = () => (
  sessionStorage.getItem("resumePracticeSetup")
    ? <ResumePracticeSetup />
    : <InterviewSetup />
);

export default InterviewSetupEntry;
