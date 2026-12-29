import express from "express";
import multer from "multer";
import {
  enqueueResumeAnalysis,
  deleteAllResumeReviews,
  deleteResumeReview,
  getActiveResumeAnalysisJob,
  getResumeAnalysisJob,
} from "../controllers/resumeAnalysisJobController.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.get("/analysis-jobs/active", getActiveResumeAnalysisJob);
router.get("/analysis-jobs/:id", getResumeAnalysisJob);
router.post("/analyze", upload.single("resume"), enqueueResumeAnalysis);
router.delete("/reviews", deleteAllResumeReviews);
router.delete("/reviews/:id", deleteResumeReview);

export default router;
