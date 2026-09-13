import express from "express";
import { getMyPaperTracking, getPaperTrackingDetail } from "./ResearcherPaperTracking.controller.js";
import { protect } from "../../Middlewares/auth.middleware.js";
import { authorizeRoles } from "../../Middlewares/role.middleware.js";

const router = express.Router();

router.get("/my-papers", protect, authorizeRoles("researcher"), getMyPaperTracking);
router.get("/:manuscriptId", protect, authorizeRoles("researcher"), getPaperTrackingDetail);

export default router;