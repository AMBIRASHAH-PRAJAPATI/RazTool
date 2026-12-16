import express from "express";
import { YoutubeController } from "../controllers/youtubeController";
import { contentInfoRateLimit, downloadRateLimit } from '../validator/validate'

const router = express.Router();

router.post("/video-info", contentInfoRateLimit, YoutubeController.getVideoInfo);
router.get("/download", downloadRateLimit, YoutubeController.downloadVideo);

export default router;