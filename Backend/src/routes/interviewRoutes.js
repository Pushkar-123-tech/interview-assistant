import express from "express";
import multer from "multer";
import {
  completeInterview,
  createInterview,
  deleteInterview,
  deleteInterviewHistory,
  getInterviewDashboardSummary,
  getInterviewHistory,
  getNextInterviewQuestion,
  getInterviewResult,
  renameInterview,
  saveInterviewAnswer,
  uploadInterviewResume,
} from "../controllers/interviewController.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.get("/summary", getInterviewDashboardSummary);
router.get("/history", getInterviewHistory);
router.delete("/history", deleteInterviewHistory);
router.post("/resume", upload.single("resume"), uploadInterviewResume);
router.post("/", createInterview);
router.patch("/:id", renameInterview);
router.delete("/:id", deleteInterview);
router.get("/:id/result", getInterviewResult);
router.post("/:id/answers", saveInterviewAnswer);
router.post("/:id/next", getNextInterviewQuestion);
router.post("/:id/complete", completeInterview);

export default router;
