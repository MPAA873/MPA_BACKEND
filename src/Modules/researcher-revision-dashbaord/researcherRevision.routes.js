import express from "express";
import { protect } from "../../Middlewares/auth.middleware.js";
import { authorizeRoles } from "../../Middlewares/role.middleware.js";
import {
  getMyRevisions,
  getMyRevisionCount,
  getMyRevisionDetail,
} from "./researcherRevision.controller.js";

const router = express.Router();

// List of manuscripts needing revision/action — researcher dashboard
router.get("/my-revisions", protect, authorizeRoles("researcher"), getMyRevisions);

// Count only — for a badge/notification dot
router.get("/my-revisions/count", protect, authorizeRoles("researcher"), getMyRevisionCount);

// Single manuscript detail (to prefill the revise form)
router.get("/my-revisions/:id", protect, authorizeRoles("researcher"), getMyRevisionDetail);

export default router;