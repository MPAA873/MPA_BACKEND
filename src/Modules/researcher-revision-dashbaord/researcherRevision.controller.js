import Manuscript from "../manuscript/manuscript.model.js";
const REVISION_STATUSES = ["Revision Required", "Final Script Sent"];

export const getMyRevisions = async (req, res) => {
  try {
    const revisions = await Manuscript.find({
      submittedBy: req.user._id,
      status: { $in: REVISION_STATUSES },
    })
      .select(
        "manuscriptId title status discipline manuscriptType revisionFeedback feedbackFile isRevised createdAt updatedAt"
      )
      .sort({ updatedAt: -1 });

    const formatted = revisions.map((m) => ({
      _id: m._id,
      manuscriptId: m.manuscriptId,
      title: m.title,
      status: m.status,
      discipline: m.discipline,
      manuscriptType: m.manuscriptType,
      revisionFeedback: m.revisionFeedback,
      feedbackFile: m.feedbackFile,
      isRevised: m.isRevised,
      actionRequired:
        m.status === "Final Script Sent"
          ? "Upload Final Approved Script"
          : "Submit Revised Manuscript",
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));

    res.status(200).json({
      success: true,
      count: formatted.length,
      revisions: formatted,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 2. Badge/count for dashboard (e.g. "3 papers need revision")
export const getMyRevisionCount = async (req, res) => {
  try {
    const count = await Manuscript.countDocuments({
      submittedBy: req.user._id,
      status: { $in: REVISION_STATUSES },
    });

    res.status(200).json({ success: true, count });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 3. Get single manuscript detail (to prefill revise form in the researcher panel)
export const getMyRevisionDetail = async (req, res) => {
  try {
    const manuscript = await Manuscript.findOne({
      _id: req.params.id,
      submittedBy: req.user._id,
      status: { $in: REVISION_STATUSES },
    });

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "No pending revision found for this manuscript",
      });
    }

    res.status(200).json({ success: true, manuscript });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};