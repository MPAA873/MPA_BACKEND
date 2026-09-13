import mongoose from "mongoose";
import Manuscript from "../manuscript/manuscript.model.js";
import PaperTracking from "../paperTracking/paperTracking.model.js";
import Review from "../review/review.model.js";

const STATUS_FLOW = [
  { key: "Submitted", label: "Submitted", step: 1, description: "Your manuscript has been successfully submitted." },
  { key: "Editor Assigned", label: "Editor Assigned", step: 2, description: "An editor has been assigned to review your paper." },
  { key: "Under Review", label: "Under Review", step: 3, description: "Your paper is currently under peer review." },
  { key: "Revision Required", label: "Revision Requested", step: 3, description: "The editor has requested changes. Please check your email for details." },
  { key: "Revision Submitted", label: "Revision Submitted", step: 3, description: "Your revised manuscript has been received and is being reviewed again." },
  { key: "Awaiting Admin Decision", label: "Final Review in Progress", step: 4, description: "The editorial board is finalizing a decision." },
  { key: "Approved", label: "Approved", step: 5, description: "Your paper has been approved." },
  { key: "Accepted", label: "Accepted", step: 5, description: "Your paper has been accepted for publication." },
  { key: "Final Script Sent", label: "Final Proofing", step: 6, description: "The formatted final copy has been sent to you for proofreading." },
  { key: "Final Author Approved", label: "Proof Approved", step: 6, description: "You have approved the final copy. Publication is in progress." },
  { key: "Published", label: "Published", step: 7, description: "Your paper has been published." },
  { key: "Rejected", label: "Not Accepted", step: 0, description: "This submission was not accepted." },
];

const TOTAL_STEPS = 7;

const getStatusMeta = (status) =>
  STATUS_FLOW.find((s) => s.key === status) || STATUS_FLOW[0];

const PUBLIC_ACTION_MAP = {
  "Paper Submitted": "Manuscript submitted",
  "Editor Assigned": "Editor assigned to your paper",
  "Reviewers Assigned": "Sent for peer review",
  "External Reviewer Invited": "Sent for peer review",
  "Revision Submitted": "Revised manuscript received",
  "Final Author Approved": "Final proof approved by you",
  "Paper Published": "Manuscript published",
  "Status Changed to Revision Required": "Revision requested",
  "Status Changed to Awaiting Admin Decision": "Under final editorial review",
  "Status Changed to Approved": "Manuscript approved",
  "Status Changed to Accepted": "Manuscript accepted",
  "Status Changed to Final Script Sent": "Final formatted copy sent for proofing",
  "Status Changed to Rejected": "Decision issued on your submission",
  "Status Changed to Published": "Manuscript published",
};

const buildSafeTimelineEvent = (log) => {
  const title = PUBLIC_ACTION_MAP[log.action];
  if (!title) return null;
  return { title, date: log.createdAt };
};

const buildFallbackTimeline = async (manuscript) => {
  const events = [];

  events.push({ title: "Manuscript submitted", date: manuscript.createdAt });

  if (manuscript.assignedEditor) {
    events.push({ title: "Editor assigned to your paper", date: manuscript.updatedAt });
  }

  const reviewCount = await Review.countDocuments({ manuscriptId: manuscript._id });
  if (reviewCount > 0) {
    events.push({ title: "Sent for peer review", date: manuscript.updatedAt });
  }

  if (manuscript.isRevised) {
    events.push({ title: "Revised manuscript received", date: manuscript.updatedAt });
  }

  if (manuscript.acceptedAt) {
    events.push({ title: "Manuscript accepted", date: manuscript.acceptedAt });
  }

  if (manuscript.publishedAt) {
    events.push({ title: "Manuscript published", date: manuscript.publishedAt });
  }

  if (manuscript.status === "Rejected") {
    events.push({ title: "Decision issued on your submission", date: manuscript.updatedAt });
  }

  return events.sort((a, b) => new Date(a.date) - new Date(b.date));
};

const formatPaperSummary = (m) => {
  const meta = getStatusMeta(m.status);
  return {
    manuscriptId: m.manuscriptId,
    title: m.title,
    discipline: m.discipline,
    manuscriptType: m.manuscriptType,
    currentStatus: meta.label,
    statusDescription: meta.description,
    progress: {
      step: meta.step,
      totalSteps: TOTAL_STEPS,
      percent: Math.round((meta.step / TOTAL_STEPS) * 100),
    },
    isRevised: m.isRevised,
    submittedOn: m.createdAt,
    lastUpdated: m.updatedAt,
    publication:
      m.status === "Published"
        ? {
            paperNumber: m.paperNumber,
            volume: m.volume,
            issue: m.issue,
            issueLabel: m.issueLabel,
            publishedAt: m.publishedAt,
          }
        : null,
  };
};

export const getMyPaperTracking = async (req, res) => {
  try {
    const manuscripts = await Manuscript.find({ submittedBy: req.user._id })
      .select(
        "manuscriptId title status discipline manuscriptType createdAt updatedAt publishDate publishedAt paperNumber volume issue issueLabel isRevised"
      )
      .sort({ createdAt: -1 });

    const papers = manuscripts.map(formatPaperSummary);

    res.status(200).json({ success: true, count: papers.length, papers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPaperTrackingDetail = async (req, res) => {
  try {
    const { manuscriptId } = req.params;

    const query = mongoose.Types.ObjectId.isValid(manuscriptId)
      ? { _id: manuscriptId }
      : { manuscriptId };

    const manuscript = await Manuscript.findOne(query).select(
      "manuscriptId title status discipline manuscriptType createdAt updatedAt publishDate publishedAt paperNumber volume issue issueLabel isRevised submittedBy assignedEditor acceptedAt"
    );

    if (!manuscript) {
      return res.status(404).json({ success: false, message: "Paper not found" });
    }

    if (manuscript.submittedBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Not authorized to view this paper" });
    }

    const logs = await PaperTracking.find({ manuscriptId: manuscript._id }).sort({ createdAt: 1 });

    const timeline =
      logs.length > 0
        ? logs.map(buildSafeTimelineEvent).filter(Boolean)
        : await buildFallbackTimeline(manuscript);

    const meta = getStatusMeta(manuscript.status);

    res.status(200).json({
      success: true,
      paper: {
        manuscriptId: manuscript.manuscriptId,
        title: manuscript.title,
        discipline: manuscript.discipline,
        manuscriptType: manuscript.manuscriptType,
        currentStatus: meta.label,
        statusDescription: meta.description,
        progress: {
          step: meta.step,
          totalSteps: TOTAL_STEPS,
          percent: Math.round((meta.step / TOTAL_STEPS) * 100),
        },
        submittedOn: manuscript.createdAt,
        lastUpdated: manuscript.updatedAt,
        publication:
          manuscript.status === "Published"
            ? {
                paperNumber: manuscript.paperNumber,
                volume: manuscript.volume,
                issue: manuscript.issue,
                issueLabel: manuscript.issueLabel,
                publishedAt: manuscript.publishedAt,
              }
            : null,
      },
      timeline,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};