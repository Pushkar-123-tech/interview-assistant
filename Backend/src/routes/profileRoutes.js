import express from "express";
import multer from "multer";
import { verifyToken } from "../middlewares/authMiddleware.js";
import {
  getProfile,
  upsertProfile,
  uploadProfileResume,
} from "../controllers/profileController.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.post("/resume", verifyToken, upload.single("resume"), uploadProfileResume);
router.get("/:id", verifyToken, getProfile);
router.post("/", verifyToken, upsertProfile);

export default router;
