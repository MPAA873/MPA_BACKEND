import express from "express";
import { submitManuscript, getMySubmissions, getAllSubmissions, assignEditor, updateSubmissionStatus, assignReviewers, getAssignedToEditor, getManuscriptById, reviseManuscript, getPublishedArticles, editManuscriptByAdmin, deleteManuscriptByAdmin, toggleEditorChoice, getPublishedYears, getLatestPublished, inviteExternalReviewer, updatePublishedPaperIssue, getPublicStats } from "./manuscript.controller.js";
import { protect } from "../../Middlewares/auth.middleware.js";
import upload from "../../Middlewares/upload.middleware.js";
import { authorizeRoles } from "../../Middlewares/role.middleware.js";
import { getCrossrefStatus, retryCrossrefDeposit } from "./crossref.controller.js";   // 👈 NAYA

const router = express.Router();

router.post("/submit", protect, upload.fields([
  { name: 'manuscriptFile', maxCount: 1 },
  { name: 'coverLetter', maxCount: 1 },
  { name: 'figures', maxCount: 10 },
  { name: 'tables', maxCount: 1 },
  { name: 'ethicalDeclaration', maxCount: 1 },
  { name: 'aiReport', maxCount: 1 },
  { name: 'manuscriptImage', maxCount: 1 },
]), submitManuscript);

router.get("/browse", getPublishedArticles);

router.get("/published", getPublishedArticles);

router.get("/my-submissions", protect, getMySubmissions);

router.get("/admin/all", protect, authorizeRoles("masterAdmin"), getAllSubmissions);

router.put("/admin/assign-editor", protect, authorizeRoles("masterAdmin"), assignEditor);

router.get("/year", getPublishedYears)

router.get("/latest", getLatestPublished);


router.get("/stats", getPublicStats);

router.put(
  "/admin/update-status",
  protect,
  authorizeRoles("masterAdmin", "editor"),
  upload.single("feedbackFile"),
  updateSubmissionStatus
);
//assign reviewer route
router.put("/admin/assign-reviewers", protect, authorizeRoles("masterAdmin", "editor"), assignReviewers)


router.post(
  "/admin/invite-reviewer",
  protect,
  authorizeRoles("masterAdmin", "editor"),
  inviteExternalReviewer
);

//Get the Manuscript assign by admin to editor
router.get(
  "/editor/assignments",
  protect,
  authorizeRoles("editor"),
  getAssignedToEditor
);


//Revise Route by ID
router.put("/revise/:id", protect, upload.fields([
  { name: 'manuscriptFile', maxCount: 1 },
  { name: 'coverLetter', maxCount: 1 },
  { name: 'figures', maxCount: 10 },
  { name: 'tables', maxCount: 1 },
  { name: 'ethicalDeclaration', maxCount: 1 },
  { name: 'reviewChecklist', maxCount: 1 },
]), reviseManuscript);

// Admin Edit Route
router.put(
  "/admin/edit/:id",
  protect,
  authorizeRoles("masterAdmin"),
  upload.fields([
    { name: "manuscriptFile", maxCount: 1 },
    { name: "coverLetter", maxCount: 1 },
    { name: "figures", maxCount: 1 },
    { name: "tables", maxCount: 1 },
    { name: "ethicalDeclaration", maxCount: 1 },
    { name: "aiReport", maxCount: 1 },
  ]),
  editManuscriptByAdmin
);

// Admin Delete Route
router.delete(
  "/admin/delete/:id",
  protect,
  authorizeRoles("masterAdmin"),
  deleteManuscriptByAdmin
);

router.get("/published/:id", getManuscriptById);
router.get("/:id", protect, getManuscriptById);

router.put("/admin/toggle-editor-choice/:id", protect, authorizeRoles("masterAdmin"), toggleEditorChoice)

router.put(
  "/update-published-paper-issue",
  protect,
  authorizeRoles("masterAdmin"),
  updatePublishedPaperIssue
);


router.route("/admin/crossref/:id")               // 👈 NAYA
  .get(protect, authorizeRoles("masterAdmin"), getCrossrefStatus)
  .post(protect, authorizeRoles("masterAdmin"), retryCrossrefDeposit);






export default router;