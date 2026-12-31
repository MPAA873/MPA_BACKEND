import sendEmail from "../../utils/sendEmail.js";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import Manuscript from "./manuscript.model.js";
import Issue from "../add-hoc-issue/issue.model.js";
import Review from "../review/review.model.js";
import User from "../user/user.model.js";
import { deleteFromCloudinary } from "../../utils/cloudinaryHelper.js";
import { buildEditorAssignmentEmail } from "../../utils/emailTemplates.js";
import {
  buildRejectionEmail,
  buildRevisionEmail,
  buildAcceptanceEmail,
  buildPublishedEmail,
  buildReviewerInvitationEmail,
  buildReviewerReReviewEmail,
  buildNewSubmissionEmail
} from "../../utils/emailTemplates.js";
import { addPaperLog } from "../../utils/paperTrackingHelper.js";
import mongoose from "mongoose";
import { queueCrossrefDeposit } from "./crossref.service.js";


const getVolumeIssue = (publishDate) => {
  const date = new Date(publishDate);
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // 1-12

  const baseYear = 2026;
  const volume = year - baseYear + 1;

  let issue = 1;
  let issueLabel = "";


  if (year === 2026) {
    if (month >= 4 && month <= 6) {
      issue = 1;
      issueLabel = "Apr–Jun";
    } else if (month >= 7 && month <= 9) {
      issue = 2;
      issueLabel = "Jul–Sep";
    } else {
      issue = 3;
      issueLabel = "Oct–Dec";
    }
  }
  else {
    if (month <= 3) {
      issue = 1;
      issueLabel = "Jan–Mar";
    } else if (month <= 6) {
      issue = 2;
      issueLabel = "Apr–Jun";
    } else if (month <= 9) {
      issue = 3;
      issueLabel = "Jul–Sep";
    } else {
      issue = 4;
      issueLabel = "Oct–Dec";
    }
  }

  return { volume, issue, issueLabel };
};

const getRegularIssueLabel = (volume, issueNumber) => {

  if (volume === 1) {
    return {
      1: "Apr-Jun",
      2: "Jul-Sep",
      3: "Oct-Dec",
    }[issueNumber];
  }

  return {
    1: "Jan-Mar",
    2: "Apr-Jun",
    3: "Jul-Sep",
    4: "Oct-Dec",
  }[issueNumber];
};

//  Paper number generate
const generatePaperNumber = async (volume, issue) => {
  const count = await Manuscript.countDocuments({
    volume,
    issue,
    status: "Published",
  });

  const sequence = count + 1;

  return {
    paperSequence: sequence,
    paperNumber: `${volume}.${issue}.${sequence}`,
  };
};

// Submit new manuscript
export const submitManuscript = async (req, res) => {

  console.log("HEADERS:", req.headers);
  console.log("BODY:", req.body);
  console.log("FILES:", req.files);
  try {
    // Check required main file
    if (!req.files?.manuscriptFile) {
      return res.status(400).json({
        success: false,
        message: "Manuscript file upload failed or too large",
      });
    }

    const { title, abstract, keywords, authors, discipline, manuscriptType } = req.body;
    let parsedAuthors;

    try {
      parsedAuthors = JSON.parse(authors);
    } catch (err) {
      return res.status(400).json({
        success: false,
        message: "Invalid authors format (must be JSON)",
      });
    }

    // Must be array
    if (!Array.isArray(parsedAuthors)) {
      return res.status(400).json({
        success: false,
        message: "Authors must be an array",
      });
    }

    // Min / Max validation
    if (parsedAuthors.length < 1) {
      return res.status(400).json({
        success: false,
        message: "At least 1 author is required",
      });
    }

    if (parsedAuthors.length > 15) {
      return res.status(400).json({
        success: false,
        message: "Maximum 15 authors allowed",
      });
    }

    // Validate each author
    for (const author of parsedAuthors) {
      if (!author.name || !author.email) {
        return res.status(400).json({
          success: false,
          message: "Each author must have name and email",
        });
      }

      const emailRegex = /^\S+@\S+\.\S+$/;
      if (!emailRegex.test(author.email)) {
        return res.status(400).json({
          success: false,
          message: `Invalid email for ${author.name}`,
        });
      }
    }

    // Duplicate email check
    const emails = parsedAuthors.map(a => a.email.toLowerCase());

    if (new Set(emails).size !== emails.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate author emails are not allowed",
      });
    }
    // Validate required fields
    if (
      !req.body.title ||
      !req.body.abstract ||
      !req.body.authors ||
      !req.body.discipline ||
      !req.body.manuscriptType
    ) {
      return res.status(400).json({
        success: false,
        message: "Required fields missing",
      });
    }

    // Generate manuscript id
    const count = await Manuscript.countDocuments();
    const mId = `MPA-${new Date().getFullYear()}-${1000 + count + 1}`;

    const baseSlug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    let slug = baseSlug;
    let slugCount = 1;
    while (await Manuscript.findOne({ slug })) {
      slug = `${baseSlug}-${slugCount++}`;
    }

    //  manuscript file URL (Cloudinary se)
    const manuscriptUrl =
      req.files?.manuscriptFile?.[0]?.path || null;



    // Create manuscript
    const newManuscript = await Manuscript.create({
      manuscriptId: mId,
      slug,
      title,
      discipline,
      abstract,
      manuscriptType,
      keywords: keywords ? keywords.split(",") : [],
      authors: parsedAuthors,
      submittedBy: req.user._id,
      files: {
        manuscriptFile: req.files?.manuscriptFile
          ? {
            url: req.files.manuscriptFile[0].path,
            publicId: req.files.manuscriptFile[0].filename,
          }
          : null,

        coverLetter: req.files?.coverLetter
          ? {
            url: req.files.coverLetter[0].path,
            publicId: req.files.coverLetter[0].filename,
          }
          : null,

        ethicalDeclaration: req.files?.ethicalDeclaration
          ? {
            url: req.files.ethicalDeclaration[0].path,
            publicId: req.files.ethicalDeclaration[0].filename,
          }
          : null,

        aiReport: req.files?.aiReport
          ? {
            url: req.files.aiReport[0].path,
            publicId: req.files.aiReport[0].filename,
          }
          : null,

        tables: req.files?.tables
          ? {
            url: req.files.tables[0].path,
            publicId: req.files.tables[0].filename,
          }
          : null,

        figures: req.files?.figures
          ? req.files.figures.map(file => ({
            url: file.path,
            publicId: file.filename,
          }))
          : [],

        manuscriptImage: req.files?.manuscriptImage
          ? req.files.manuscriptImage[0].path
          : null,
      },
    });

    await addPaperLog({
      manuscriptId: newManuscript._id,
      action: "Paper Submitted",
      user: req.user
    });

    //Send Email to Admin if Any ManuScript Submitted
    const admin = await User.findOne({ role: "masterAdmin" });
    if (admin) {
      const html = buildNewSubmissionEmail(
        admin.name,
        mId,
        title,
        parsedAuthors[0]?.name || "Unknown Author"
      );

      await sendEmail({
        email: admin.email,
        subject: `New Manuscript Submmited ${mId}`,
        html,
      })
    }

    res.status(201).json({
      success: true,
      message: "Manuscript Submitted",
      manuscriptId: mId,
      manuscript: newManuscript,
    });
  } catch (error) {
    console.error("FULL ERROR:", error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Get submissions of logged-in researcher
export const getMySubmissions = async (req, res) => {
  try {
    const submissions = await Manuscript.find({ submittedBy: req.user._id }).populate("issueId");

    res.status(200).json({
      success: true,
      submissions,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Get all submissions for admin with pagination
export const getAllSubmissions = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const total = await Manuscript.countDocuments();

    const submissions = await Manuscript.find()
      .populate("submittedBy", "name email")
      .populate("assignedEditor", "name email")
      .populate("issueId")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      total,
      page,
      pages: Math.ceil(total / limit),
      count: submissions.length,
      submissions,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Assign editor to manuscript
export const assignEditor = async (req, res) => {
  try {
    const { manuscriptId, editorId } = req.body;

    const manuscript = await Manuscript.findById(manuscriptId);

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "Manuscript not found",
      });
    }

    if (["Published", "Rejected"].includes(manuscript.status)) {
      return res.status(400).json({
        success: false,
        message: `Action Denied: This manuscript has already been ${manuscript.status} and cannot be assigned to reviewers.`
      });
    }

    manuscript.assignedEditor = editorId;
    manuscript.status = "Editor Assigned";



    await manuscript.save();

    await addPaperLog({
      manuscriptId: manuscript._id,
      action: "Editor Assigned",
      user: req.user,
      meta: {
        editorId
      }
    });

    const editor = await User.findById(editorId);
    if (editor) {
      const admin = await User.findOne({ role: "masterAdmin" });
      const html = buildEditorAssignmentEmail(
        editor.name,
        manuscript.manuscriptId,
        manuscript.title,
        admin?.name
      );
      await sendEmail({
        email: editor.email,
        subject: `Editor Assignment: ${manuscript.manuscriptId}`,
        html,
      });
    }

    res.status(200).json({
      success: true,
      message: "Editor Assigned Successfully",
      manuscript,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


export const updateSubmissionStatus = async (req, res) => {
  try {
    const {
      manuscriptId,
      status,
      feedback,
      publishDate,
      issueId
    } = req.body;

    const userRole = req.user.role;
    const file = req.file ? req.file.path : null;


    const manuscript = await Manuscript.findById(manuscriptId).populate(
      "submittedBy",
      "name email"
    );

    if (!manuscript) {
      return res.status(404).json({ success: false, message: "Manuscript not found" });
    }

    const finalizedStatus = ["Rejected", "Published"];

    if (
      finalizedStatus.includes(manuscript.status)
    ) {
      return res.status(400).json({
        success: false,
        message:
          `Modification Denied: This manuscript is already ${manuscript.status}`
      });
    }

    // --- Editor Logic (Same as before) ---
    if (userRole === "editor") {
      if (status === "Revision Required") {
        manuscript.status = "Revision Required";
        manuscript.revisionFeedback = feedback || "";
        manuscript.isRevised = false;
        if (file) manuscript.feedbackFile = file;
        await manuscript.save();
        const researcher = manuscript.submittedBy;
        const revisionToken = jwt.sign({ id: researcher._id }, process.env.JWT_SECRET, { expiresIn: "30d" });
        const revisionUrl = `${process.env.FRONTEND_URL}/revise-manuscript/${manuscript._id}?token=${revisionToken}`;
        const html = buildRevisionEmail(researcher.name, manuscript.manuscriptId, feedback, revisionUrl);
        await sendEmail({ email: researcher.email, subject: `Revision Required: ${manuscript.manuscriptId}`, html, attachments: file ? [{ filename: "Editor-Comments.pdf", path: file }] : [] }).catch(err => console.error(err));
        return res.status(200).json({ success: true, message: "Revision request sent.", manuscript });
      } else {
        manuscript.status = "Awaiting Admin Decision";
        manuscript.editorInternalComments = feedback;
        if (file) manuscript.feedbackFile = file;
        await manuscript.save();
        return res.status(200).json({ success: true, message: "Recommendation sent to Admin.", manuscript });
      }
    }

    // --- Master Admin Logic (Main Changes Here) ---
    if (userRole === "masterAdmin") {

      // 1. New Logic: Sending Final Script to Author
      if (status === "Final Script Sent") {
        if (!file) return res.status(400).json({ success: false, message: "Please upload the templated manuscript file." });

        manuscript.status = "Final Script Sent";
        manuscript.feedbackFile = file; // Store templated file
        await manuscript.save();

        await addPaperLog({
          manuscriptId: manuscript._id,
          action: `Status Changed to ${status}`,
          user: req.user,
          remarks: feedback
        });

        const researcher = manuscript.submittedBy;
        const revisionToken = jwt.sign({ id: researcher._id }, process.env.JWT_SECRET, { expiresIn: "30d" });
        const revisionUrl = `${process.env.FRONTEND_URL}/revise-manuscript/${manuscript._id}?token=${revisionToken}`;

        const html = `
          <div style="font-family: Arial, sans-serif; color: #333;">
            <h2>Action Required: Final Proof Review</h2>
            <p>Dear ${researcher.name},</p>
            <p>Your manuscript <b>${manuscript.manuscriptId}</b> is approved. We have prepared the final version in our template.</p>
              <p>Once You Accept and upload the proofread document, we will notify you with the issue and volumne and published details</p>
            <p>Please download the attachment, review it, and re-upload it via the link below to confirm.</p>
          
            <a href="${revisionUrl}" style="background: #10B981; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; display: inline-block; margin-top: 10px;">Upload Final Script</a>
          </div>
        `;

        await sendEmail({
          email: researcher.email,
          subject: `Final Proofreading: ${manuscript.manuscriptId}`,
          html,
          attachments: [
            {
              filename: req.file.originalname,
              path: req.file.path,
              contentType: req.file.mimetype,
            },
          ]
        });

        return res.status(200).json({ success: true, message: "Final script sent to author for proofreading." });
      }

      // 2. Lock: Cannot Publish unless Author Approved
      if (status === "Published" && manuscript.status !== "Final Author Approved") {
        return res.status(400).json({
          success: false,
          message: "Action Blocked: Author must approve the Final Templated Script before you can Publish.",
        });
      }

      // --- Normal Admin Status Handling ---
      if (status === "Rejected") {
        manuscript.status = "Rejected";
        manuscript.rejectionFeedback = feedback || "";

        const researcher = manuscript.submittedBy;

        const html = buildRejectionEmail(
          researcher.name,
          manuscript.manuscriptId,
          feedback,
          !!file   // true if admin uploaded a supporting document
        );

        await sendEmail({
          email: researcher.email,
          subject: `Manuscript Update: ${manuscript.manuscriptId}`,
          html,
          attachments: file ? [{ filename: "Rejection-Document.pdf", path: file }] : [],
        });
      }




      else if (status === "Revision Required") {
        manuscript.status = "Revision Required";
        manuscript.revisionFeedback = feedback || "";
        manuscript.isRevised = false;
        const researcher = manuscript.submittedBy;
        const revisionToken = jwt.sign({ id: researcher._id }, process.env.JWT_SECRET, { expiresIn: "30d" });
        const revisionUrl = `${process.env.FRONTEND_URL}/revise-manuscript/${manuscript._id}?token=${revisionToken}`;
        const html = buildRevisionEmail(researcher.name, manuscript.manuscriptId, feedback, revisionUrl);
        await sendEmail({ email: researcher.email, subject: `Revision Required: ${manuscript.manuscriptId}`, html, attachments: file ? [{ filename: "Revision.pdf", path: file }] : [] });
      } else if (status === "Approved") {
        manuscript.status = "Approved";
        manuscript.acceptedAt = new Date();
      } else if (status === "Accepted") {
        if (!publishDate) return res.status(400).json({ success: false, message: "Publish date required" });
        manuscript.status = "Accepted";
        manuscript.acceptedAt = new Date();
        manuscript.publishDate = new Date(publishDate);
      }

      else if (status === "Published") {
        if (!file) return res.status(400).json({ success: false, message: "Final layout PDF is required for publication." });

        manuscript.status = "Published";
        manuscript.publishedAt = new Date();
        if (!manuscript.publishDate) {
          manuscript.publishDate = manuscript.publishedAt;
        }

        let volume;
        let issue;
        let issueLabel;

        if (issueId) {

          // Ad-Hoc Issue
          if (mongoose.Types.ObjectId.isValid(issueId)) {

            const selectedIssue = await Issue.findOne({
              _id: issueId,
              status: "Active"
            });

            if (!selectedIssue) {
              return res.status(404).json({
                success: false,
                message: "Issue not found"
              });
            }

            volume = selectedIssue.volume;
            issue = selectedIssue.issueNumber;
            issueLabel = selectedIssue.label;
          }

          // Regular Issue (1-4)
          else {
            issue = Number(issueId);

            const result = getVolumeIssue(
              manuscript.publishDate || manuscript.publishedAt || new Date()
            );

            volume = result.volume;

            issueLabel = getRegularIssueLabel(volume, issue);

            if (![1, 2, 3, 4].includes(issue)) {
              return res.status(400).json({
                success: false,
                message: "Invalid issue selected"
              });
            }

          }

        }
        else {

          const result = getVolumeIssue(
            manuscript.publishDate || manuscript.publishedAt || new Date()
          );

          volume = result.volume;
          issue = result.issue;
          issueLabel = result.issueLabel;

        }
        const {
          paperSequence,
          paperNumber
        } = await generatePaperNumber(
          volume,
          issue
        );

        manuscript.issueId =
          issueId && mongoose.Types.ObjectId.isValid(issueId)
            ? issueId
            : null;
        manuscript.volume = volume;
        manuscript.issue = issue;
        manuscript.issueLabel = issueLabel;
        manuscript.paperSequence = paperSequence;
        manuscript.paperNumber = paperNumber;

        // Set the uploaded file as the main Manuscript PDF
        manuscript.files.manuscriptFile = {
          url: file,
          publicId: req.file.filename
        };

        await manuscript.save();

        queueCrossrefDeposit(manuscript._id);

        await addPaperLog({
          manuscriptId: manuscript._id,
          action: "Paper Published",
          user: req.user,
          meta: {
            volume,
            issue,
            paperNumber
          }
        });

        // --- Production Level Beautiful Email ---
        const researcher = manuscript.submittedBy;
        const websiteUrl = `${process.env.FRONTEND_URL}/articles/${manuscript._id}`;

        const html = `
          <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f4f7f9; padding: 50px 20px;">
            <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.05);">
              <div style="background: linear-gradient(135deg, #059669 0%, #0d9488 100%); padding: 60px 40px; text-align: center;">
                <h1 style="color: #ffffff; margin: 0; font-size: 32px; font-weight: 900; letter-spacing: -0.02em;">Congratulations!</h1>
                <p style="color: rgba(255,255,255,0.9); margin-top: 10px; font-size: 18px;">Your Research is Officially Published</p>
              </div>
              <div style="padding: 40px; color: #1e293b;">
                <p style="font-size: 16px; line-height: 1.6;">Dear <b>${researcher.name}</b>,</p>
                <p style="font-size: 16px; line-height: 1.6;">We are proud to inform you that your manuscript has been successfully archived in the <b>MPA Research Journal</b>.</p>
                
                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 25px; margin: 30px 0;">
                  <p style="margin: 0 0 10px; font-size: 14px; color: #64748b; font-weight: 700; text-transform: uppercase;">Publication Details</p>
                  <p style="margin: 0 0 12px; font-size: 18px; color: #0f172a; font-weight: 800;">${manuscript.title}</p>
  <p style="margin: 5px 0; font-size: 15px; color: #334155;">
  <b>Citation:</b>
  Volume ${volume} (${issueLabel})
</p>
                </div>

                <div style="text-align: center; margin-top: 40px;">
                  <a href="${websiteUrl}" style="background: #0f172a; color: #ffffff; padding: 20px 40px; border-radius: 14px; text-decoration: none; font-weight: 800; display: inline-block; box-shadow: 0 10px 20px rgba(15,23,42,0.2);">View Published Article</a>
                </div>
              </div>
              <div style="background: #f1f5f9; padding: 30px; text-align: center; color: #94a3b8; font-size: 13px;">
                © ${new Date().getFullYear()} MPA Research Editorial Team. All rights reserved.
              </div>
            </div>
          </div>
        `;

        await sendEmail({
          email: researcher.email,
          subject: `OUT NOW: Your Article is Published - ${manuscript.manuscriptId}`,
          html,
        });

        return res.status(200).json({ success: true, message: `Manuscript ${paperNumber} is now Live!`, manuscript });
      }

      if (file && status !== "Final Script Sent") manuscript.feedbackFile = file;
      await manuscript.save();

      await addPaperLog({
        manuscriptId: manuscript._id,
        action: `Status Changed to ${status}`,
        user: req.user,
        remarks: feedback
      });

      return res.status(200).json({ success: true, message: `Status updated to ${status}`, manuscript });
    }

    return res.status(403).json({ success: false, message: "Unauthorized" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};



export const assignReviewers = async (req, res) => {
  try {
    const { manuscriptId, reviewerIds } = req.body;

    // Check status before assigning
    const manuscriptCheck = await Manuscript.findById(manuscriptId);
    if (["Published", "Rejected"].includes(manuscriptCheck.status)) {
      return res.status(400).json({
        success: false,
        message: `Action Denied: This manuscript has already been ${manuscriptCheck.status} and cannot be assigned to reviewers.`
      });
    }

    if (!reviewerIds || reviewerIds.length <= 0) {
      return res.status(400).json({
        success: false,
        message: "Minimum 2 reviewers are required",
      });
    }
    const manuscript = await Manuscript.findByIdAndUpdate(
      manuscriptId,
      {
        $addToSet: { assignedReviewers: { $each: reviewerIds } },
        status: "Under Review"
      },
      { new: true }
    );

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "Manuscript not found",
      });
    }

    for (const rId of reviewerIds) {
      const existingReview = await Review.findOne({
        manuscriptId,
        reviewerId: rId,
      });

      if (!existingReview) {
        await Review.create({
          manuscriptId,
          reviewerId: rId,
          invitationStatus: "Pending",
        });

        const reviewer = await User.findById(rId);

        if (reviewer) {
          const defaultPassword = "Welcome@123";

          const html = buildReviewerInvitationEmail(
            reviewer.name,
            manuscript.title,
            reviewer.email,
            defaultPassword
          );
          await sendEmail({
            email: reviewer.email,
            subject: "New Manuscript Review Invitation",
            html,
          }).catch(console.error);
        }
      } else {
        // CASE 2: Iterative Review (Re-assigning for the next round)
        if (existingReview.reviewStatus === "Completed") {

          // Step A: Save old review to history
          existingReview.history = existingReview.history || [];
          existingReview.history.push({
            scores: existingReview.scores,
            commentsToAuthor: existingReview.commentsToAuthor,
            commentsToEditor: existingReview.commentsToEditor,
            annotatedFile: existingReview.annotatedFile,
            recommendation: existingReview.recommendation,
            reviewedAt: existingReview.updatedAt
          });

          existingReview.invitationStatus = "Pending";
          existingReview.reviewStatus = "Pending";
          existingReview.recommendation = null;
          existingReview.scores = { originality: null, clarity: null, methodology: null, contribution: null };
          existingReview.commentsToAuthor = "";
          existingReview.commentsToEditor = "";
          existingReview.annotatedFile = null;

          await existingReview.save();

          const reviewer = await User.findById(rId);
          if (reviewer) {
            const html = buildReviewerReReviewEmail(
              reviewer.name,
              manuscript.title,
              reviewer.email,
              "https://admin.mparesearch.com"
            );

            await sendEmail({
              email: reviewer.email,
              subject: "Revised Manuscript Review Request",
              html,
            }).catch(console.error);
          }
        }
      }
    }

    await addPaperLog({
      manuscriptId: manuscript._id,
      action: "Reviewers Assigned",
      user: req.user,
      meta: {
        reviewerIds
      }
    });
    res.status(200).json({
      success: true,
      message: "Reviewers Assigned & Notified",
      manuscript,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};



export const inviteExternalReviewer = async (req, res) => {
  try {
    const { manuscriptId, name, email, institution } = req.body;

    if (!name || !email) {
      return res.status(400).json({
        success: false,
        message: "Name and email required",
      });
    }

    const manuscript = await Manuscript.findById(manuscriptId);

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "Manuscript not found",
      });
    }

    let reviewer = await User.findOne({ email });

    const defaultPassword = "Welcome@123";

    if (!reviewer) {
      const hashedPassword = await bcrypt.hash(defaultPassword, 10);

      reviewer = await User.create({
        name,
        email,
        password: hashedPassword,
        role: "reviewer",
        isVerified: true,
      });
    }

    const alreadyAssigned = manuscript.assignedReviewers.some(
      (id) => id.toString() === reviewer._id.toString()
    );

    if (!alreadyAssigned) {
      manuscript.assignedReviewers.push(reviewer._id);
    }

    manuscript.externalReviewers.push({
      name,
      email,
      institution,
      invitedBy: req.user._id,
      invitationStatus: "Accepted",
      invitedAt: new Date(),
    });

    manuscript.status = "Under Review";

    await manuscript.save();

    await addPaperLog({
      manuscriptId: manuscript._id,
      action: "External Reviewer Invited",
      user: req.user,
      meta: {
        reviewerName: name,
        reviewerEmail: email
      }
    });

    const existingReview = await Review.findOne({
      manuscriptId,
      reviewerId: reviewer._id,
    });

    if (!existingReview) {
      await Review.create({
        manuscriptId,
        reviewerId: reviewer._id,
        invitationStatus: "Pending",
      });
    }

    const loginUrl = `https://admin.mparesearch.com`;

    const html = `
<!DOCTYPE html>
<html lang="en">

<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MPA Research Reviewer Invitation</title>
</head>

<body style="
  margin:0;
  padding:0;
  background:#f1f5f9;
  font-family:Arial,sans-serif;
">

  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 15px;">
    <tr>
      <td align="center">

        <!-- MAIN CONTAINER -->
        <table width="680" cellpadding="0" cellspacing="0" style="
          background:#ffffff;
          border-radius:24px;
          overflow:hidden;
          box-shadow:0 8px 30px rgba(0,0,0,0.08);
        ">

          <!-- HEADER -->
          <tr>
            <td style="
              background:linear-gradient(135deg,#2563eb,#1d4ed8);
              padding:55px 40px;
              text-align:center;
            ">

              <h1 style="
                margin:0;
                font-size:38px;
                font-weight:800;
                color:#ffffff;
                letter-spacing:1px;
              ">
                MPA Research
              </h1>

              <p style="
                margin:14px 0 0;
                color:rgba(255,255,255,0.88);
                font-size:15px;
                line-height:1.6;
              ">
                Editorial & Peer Review Management System
              </p>

            </td>
          </tr>

          <!-- BODY -->
          <tr>
            <td style="padding:50px 42px;">

              <h2 style="
                margin-top:0;
                margin-bottom:24px;
                color:#0f172a;
                font-size:30px;
                font-weight:800;
              ">
                Reviewer Invitation
              </h2>

              <p style="
                color:#475569;
                font-size:16px;
                line-height:1.9;
                margin:0 0 20px;
              ">
                Hello <strong>${name}</strong>,
              </p>

              <p style="
                color:#475569;
                font-size:16px;
                line-height:1.9;
                margin:0;
              ">
                You have been officially invited to join the
                <strong>MPA Research Editorial Review Panel</strong>
                as a reviewer for the following manuscript.
              </p>

              <!-- MANUSCRIPT CARD -->
              <table width="100%" cellpadding="0" cellspacing="0" style="
                margin-top:35px;
                background:#f8fafc;
                border:1px solid #e2e8f0;
                border-radius:18px;
              ">
                <tr>
                  <td style="padding:28px;">

                    <p style="
                      margin:0 0 10px;
                      color:#64748b;
                      font-size:12px;
                      font-weight:700;
                      text-transform:uppercase;
                      letter-spacing:1px;
                    ">
                      Assigned Manuscript
                    </p>

                    <h3 style="
                      margin:0;
                      color:#0f172a;
                      font-size:22px;
                      line-height:1.6;
                    ">
                      ${manuscript.title}
                    </h3>

                  </td>
                </tr>
              </table>

              <!-- LOGIN CARD -->
              <table width="100%" cellpadding="0" cellspacing="0" style="
                margin-top:35px;
                background:linear-gradient(135deg,#eff6ff,#dbeafe);
                border:1px solid #bfdbfe;
                border-radius:20px;
              ">
                <tr>
                  <td style="padding:30px;">

                    <h3 style="
                      margin-top:0;
                      margin-bottom:25px;
                      color:#1d4ed8;
                      font-size:22px;
                    ">
                      Reviewer Login Credentials
                    </h3>

                    <!-- EMAIL -->
                    <table width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="
                          padding:12px 0;
                          color:#334155;
                          font-weight:700;
                          width:130px;
                          vertical-align:top;
                        ">
                          Email
                        </td>

                        <td style="
                          padding:12px 0;
                          color:#0f172a;
                          font-weight:600;
                        ">
                          ${email}
                        </td>
                      </tr>

                      <!-- PASSWORD -->
                      <tr>
                        <td style="
                          padding:12px 0;
                          color:#334155;
                          font-weight:700;
                          vertical-align:top;
                        ">
                          Password
                        </td>

                        <td style="padding:12px 0;">

                          <div style="
                            background:#ffffff;
                            border:1px solid #cbd5e1;
                            border-radius:14px;
                            padding:14px 18px;
                            color:#0f172a;
                            font-weight:700;
                            letter-spacing:1px;
                            display:inline-block;
                          ">
                            Welcome@123
                          </div>

                        </td>
                      </tr>
                    </table>

                  </td>
                </tr>
              </table>

              <!-- BUTTON -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:45px;">
                <tr>
                  <td align="center">

                    
                      href="${loginUrl}"
                      style="
                        display:inline-block;
                        background:linear-gradient(135deg,#2563eb,#1d4ed8);
                        color:#ffffff;
                        text-decoration:none;
                        padding:18px 40px;
                        border-radius:14px;
                        font-size:16px;
                        font-weight:700;
                        box-shadow:0 10px 20px rgba(37,99,235,0.25);
                      "
                    >
                      Access Reviewer Dashboard
                    </a>

                  </td>
                </tr>
              </table>

              <!-- SECURITY -->
              <table width="100%" cellpadding="0" cellspacing="0" style="
                margin-top:45px;
                background:#fff7ed;
                border:1px solid #fed7aa;
                border-radius:18px;
              ">
                <tr>
                  <td style="padding:24px;">

                    <h4 style="
                      margin-top:0;
                      margin-bottom:12px;
                      color:#c2410c;
                      font-size:18px;
                    ">
                      Security Recommendation
                    </h4>

                    <p style="
                      margin:0;
                      color:#7c2d12;
                      font-size:14px;
                      line-height:1.8;
                    ">
                      For account security, please change your password immediately after your first login to the reviewer dashboard.
                    </p>

                  </td>
                </tr>
              </table>

              <!-- FOOTER -->
              <table width="100%" cellpadding="0" cellspacing="0" style="
                margin-top:45px;
                border-top:1px solid #e2e8f0;
              ">
                <tr>
                  <td style="padding-top:28px;">

                    <p style="
                      margin:0;
                      color:#64748b;
                      font-size:14px;
                      line-height:1.9;
                    ">
                      Regards,<br />

                      <strong style="color:#0f172a;">
                        MPA Research Editorial Office
                      </strong>
                    </p>

                  </td>
                </tr>
              </table>

            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>

</body>
</html>
`;


    await sendEmail({
      email,
      subject: "Reviewer Invitation",
      html,
    });

    res.status(200).json({
      success: true,
      message: "Reviewer invited successfully",
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Get manuscripts assigned to logged-in editor
export const getAssignedToEditor = async (req, res) => {
  try {
    const manuscripts = await Manuscript.find({
      assignedEditor: req.user._id,
    })
      .populate("submittedBy", "name email")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: manuscripts.length,
      manuscripts,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Get single manuscript by id
export const getManuscriptById = async (req, res) => {
  try {
    const identifier = req.params.id;
    const query = mongoose.Types.ObjectId.isValid(identifier)
      ? { _id: identifier }
      : { slug: identifier };

    const manuscript = await Manuscript.findOne(query)
      .populate("submittedBy", "name affiliation email");

    if (!manuscript) {
      return res.status(404).json({ success: false, message: "Manuscript not found" });
    }

    console.log("==================================");
    console.log("Submitted By :", manuscript.submittedBy._id.toString());
    console.log("Logged User :", req.user?._id?.toString());
    console.log("Role :", req.user?.role);
    console.log("==================================");

    //For views
    if (manuscript.status === "Published") {
      manuscript.views += 1;
      await manuscript.save();
    }

    // Logic: If it's published, anyone can see it. 
    // If not published, only the owner or admins can see it.
    if (
      manuscript.status !== "Published" &&
      req.user &&
      req.user.role === "researcher" &&
      manuscript.submittedBy._id.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to view this yet",
      });
    }

    // res.status(200).json({
    //   success: true,
    //   manuscript, // This key MUST match what your frontend expects
    // });


    // Hide internal editorial data from public/unauthenticated response
    const manuscriptObj = manuscript.toObject();
    delete manuscriptObj.editorInternalComments;
    delete manuscriptObj.editorRecommendation;
    delete manuscriptObj.assignedEditor;
    delete manuscriptObj.assignedReviewers;
    delete manuscriptObj.externalReviewers;
    delete manuscriptObj.rejectionFeedback;
    delete manuscriptObj.revisionFeedback;
    delete manuscriptObj.feedbackFile;
    delete manuscriptObj.submittedBy;
    if (manuscriptObj.files) {
      delete manuscriptObj.files.reviewChecklist;
      delete manuscriptObj.files.coverLetter;
      delete manuscriptObj.files.ethicalDeclaration;
      delete manuscriptObj.files.aiReport;
      delete manuscriptObj.files.tables;
    }

    res.status(200).json({
      success: true,
      manuscript: manuscriptObj, // This key MUST match what your frontend expects
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Submit revised manuscript
export const reviseManuscript = async (req, res) => {
  try {
    const manuscript = await Manuscript.findById(req.params.id);

    if (!manuscript) {
      return res.status(404).json({ success: false, message: "Manuscript not found" });
    }

    if (manuscript.submittedBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }


    if (manuscript.status === "Final Script Sent") {
      manuscript.status = "Final Author Approved";
    } else {
      manuscript.status = "Revision Submitted"; // Normal Revision
    }


    if (req.files) {
      if (req.files.manuscriptFile) {
        manuscript.files.manuscriptFile = { url: req.files.manuscriptFile[0].path, publicId: req.files.manuscriptFile[0].filename };
      }
      if (req.files.coverLetter) {
        manuscript.files.coverLetter = { url: req.files.coverLetter[0].path, publicId: req.files.coverLetter[0].filename };
      }
      if (req.files.ethicalDeclaration) {
        manuscript.files.ethicalDeclaration = { url: req.files.ethicalDeclaration[0].path, publicId: req.files.ethicalDeclaration[0].filename };
      }
      if (req.files.aiReport) {
        manuscript.files.aiReport = { url: req.files.aiReport[0].path, publicId: req.files.aiReport[0].filename };
      }
      if (req.files.figures) {
        manuscript.files.figures = req.files.figures.map((file) => ({ url: file.path, publicId: file.filename }));
      }
      if (req.files.tables) {
        manuscript.files.tables = { url: req.files.tables[0].path, publicId: req.files.tables[0].filename };
      }
      if (req.files.reviewChecklist) {
        manuscript.files.reviewChecklist = { url: req.files.reviewChecklist[0].path, publicId: req.files.reviewChecklist[0].filename };
      }
    }

    manuscript.isRevised = true;
    await manuscript.save();

    await addPaperLog({
      manuscriptId: manuscript._id,
      action:
        manuscript.status === "Final Author Approved"
          ? "Final Author Approved"
          : "Revision Submitted",
      user: req.user
    });

    res.status(200).json({ success: true, message: "Manuscript updated and submitted successfully.", manuscript });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


//Get Publish Article For Website(Home Page API)
export const getPublishedArticles = async (req, res) => {
  try {
    const { search, discipline, page = 1, limit = 10, type, year } = req.query;
    const skip = (page - 1) * limit;

    // 1. Logic for specialized sections (Home Page)
    if (type === "homepage") {
      const editorChoice = await Manuscript.find({
        status: "Published",
        isEditorChoice: true
      })
        .populate("issueId")
        .limit(3)
        .sort({ publishedAt: -1 });


      const { volume: currentVol, issue: currentIss } = getVolumeIssue(new Date());

      const currentIssue = await Manuscript.find({
        status: "Published",
        volume: currentVol,
        issue: currentIss,
      })
        .populate("issueId")
        .sort({ publishedAt: -1 });

      // NEW: Current Volume — saare Published papers jo is current volume ke
      // andar aate hain (chahe kisi bhi issue ke ho), latest-first.
      const currentVolumePapers = await Manuscript.find({
        status: "Published",
        volume: currentVol,
      })
        .populate("issueId")
        .sort({ publishedAt: -1 });


      const adHocIssues = await Manuscript.aggregate([
        {
          $match: {
            status: "Published",
            issueId: { $ne: null }
          }
        },
        {
          $lookup: {
            from: "issues",
            localField: "issueId",
            foreignField: "_id",
            as: "issue"
          }
        },
        {
          $unwind: "$issue"
        },
        {
          $match: {
            "issue.isAdHoc": true,
            "issue.status": "Active"
          }
        },
        {
          $sort: {
            publishedAt: -1
          }
        },
        {
          $group: {
            _id: "$issueId",
            issue: { $first: "$issue" },
            papers: { $push: "$$ROOT" }
          }
        }
      ]);


      const mostViewed = await Manuscript.find({
        status: "Published"
      })
        .populate("issueId")
        .limit(5)
        .sort({ views: -1 });

      return res.status(200).json({
        success: true,
        data: {
          editorChoice,
          currentIssue,
          currentVolume: currentVolumePapers,
          currentVolumeNumber: currentVol,
          adHocIssues,
          mostViewed,
        },
      });
    }

    // 2. Logic for "View All" / Search / Filter
    let query = { status: "Published" };

    if (search) {
      query.$or = [
        { title: { $regex: search, $options: "i" } },
        { keywords: { $regex: search, $options: "i" } },
        { abstract: { $regex: search, $options: "i" } },
        { "authors.name": { $regex: search, $options: "i" } }
      ];
    }

    if (year) {
      query.publishedAt = {
        $gte: new Date(`${year}-01-01`),
        $lte: new Date(`${year}-12-31`)
      };
    }

    if (discipline) {
      query.discipline = discipline;
    }

    const total = await Manuscript.countDocuments(query);
    const articles = await Manuscript.find(query)
      .populate("issueId")
      .sort({ publishedAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success: true,
      total,
      page: Number(page),
      totalPages: Math.ceil(total / limit),
      articles,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPublishedYears = async (req, res) => {
  try {
    const years = await Manuscript.aggregate([
      {
        $match: { status: "Published", publishedAt: { $ne: null } }
      },
      {
        $group: {
          _id: { $year: "$publishedAt" }
        }
      },
      {
        $sort: { _id: -1 }
      }
    ]);

    const formattedYears = years.map(y => y._id);

    res.status(200).json({
      success: true,
      years: formattedYears
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const editManuscriptByAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      abstract,
      keywords,
      authors,
      discipline,
      manuscriptType,
      doi,
    } = req.body;

    const manuscript = await Manuscript.findById(id);

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "Manuscript not found",
      });
    }

    // Parse authors if provided
    let parsedAuthors = manuscript.authors;

    if (authors) {
      try {
        parsedAuthors = JSON.parse(authors);

        if (
          !Array.isArray(parsedAuthors) ||
          parsedAuthors.length < 1 ||
          parsedAuthors.length > 15
        ) {
          return res.status(400).json({
            success: false,
            message: "Authors must be an array (1-15 authors)",
          });
        }
      } catch (err) {
        return res.status(400).json({
          success: false,
          message: "Invalid authors format",
        });
      }
    }

    // Preserve old files
    const updatedFiles = {
      manuscriptFile: manuscript.files?.manuscriptFile
        ? {
          url: manuscript.files.manuscriptFile.url,
          publicId: manuscript.files.manuscriptFile.publicId,
        }
        : null,

      coverLetter: manuscript.files?.coverLetter
        ? {
          url: manuscript.files.coverLetter.url,
          publicId: manuscript.files.coverLetter.publicId,
        }
        : null,

      ethicalDeclaration: manuscript.files?.ethicalDeclaration
        ? {
          url: manuscript.files.ethicalDeclaration.url,
          publicId: manuscript.files.ethicalDeclaration.publicId,
        }
        : null,

      aiReport: manuscript.files?.aiReport
        ? {
          url: manuscript.files.aiReport.url,
          publicId: manuscript.files.aiReport.publicId,
        }
        : null,

      tables: manuscript.files?.tables
        ? {
          url: manuscript.files.tables.url,
          publicId: manuscript.files.tables.publicId,
        }
        : null,

      reviewChecklist: manuscript.files?.reviewChecklist
        ? {
          url: manuscript.files.reviewChecklist.url,
          publicId: manuscript.files.reviewChecklist.publicId,
        }
        : null,

      figures: manuscript.files?.figures || [],
      manuscriptImage: manuscript.files?.manuscriptImage || null,
    };

    // Replace only uploaded files
    if (req.files?.manuscriptFile) {
      updatedFiles.manuscriptFile = {
        url: req.files.manuscriptFile[0].path,
        publicId: req.files.manuscriptFile[0].filename,
      };
    }

    if (req.files?.coverLetter) {
      updatedFiles.coverLetter = {
        url: req.files.coverLetter[0].path,
        publicId: req.files.coverLetter[0].filename,
      };
    }

    if (req.files?.ethicalDeclaration) {
      updatedFiles.ethicalDeclaration = {
        url: req.files.ethicalDeclaration[0].path,
        publicId: req.files.ethicalDeclaration[0].filename,
      };
    }

    if (req.files?.aiReport) {
      updatedFiles.aiReport = {
        url: req.files.aiReport[0].path,
        publicId: req.files.aiReport[0].filename,
      };
    }

    if (req.files?.tables) {
      updatedFiles.tables = {
        url: req.files.tables[0].path,
        publicId: req.files.tables[0].filename,
      };
    }

    if (req.files?.reviewChecklist) {
      updatedFiles.reviewChecklist = {
        url: req.files.reviewChecklist[0].path,
        publicId: req.files.reviewChecklist[0].filename,
      };
    }

    if (req.files?.figures) {
      updatedFiles.figures = req.files.figures.map((file) => ({
        url: file.path,
        publicId: file.filename,
      }));
    }

    // Update data
    manuscript.title = title || manuscript.title;
    manuscript.abstract = abstract || manuscript.abstract;
    manuscript.discipline = discipline || manuscript.discipline;
    manuscript.manuscriptType =
      manuscriptType || manuscript.manuscriptType;
    manuscript.keywords = keywords
      ? keywords.split(",")
      : manuscript.keywords;
    manuscript.authors = parsedAuthors;

    manuscript.authors = parsedAuthors;

    if (doi !== undefined) {
      manuscript.doi = doi.trim();
    }

    // IMPORTANT
    manuscript.set("files", updatedFiles);

    await manuscript.save();

    res.status(200).json({
      success: true,
      message: "Manuscript updated successfully by Admin",
      manuscript,
    });
  } catch (error) {
    console.error("ADMIN EDIT ERROR:", error);

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Admin: Delete Manuscript Completely
export const deleteManuscriptByAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const manuscript = await Manuscript.findById(id);

    if (!manuscript) {
      return res.status(404).json({ success: false, message: "Manuscript not found" });
    }

    // Delete all associated files from Cloudinary
    const fileFields = ["manuscriptFile", "ethicalDeclaration", "aiReport", "tables", "figures", "coverLetter"];
    for (const field of fileFields) {
      if (manuscript.files[field]) {
        const file = manuscript.files[field];

        if (file?.publicId) {
          await deleteFromCloudinary(file.publicId, "raw");
        }
      }
    }

    // Delete from Database
    await Manuscript.findByIdAndDelete(id);

    await Review.deleteMany({ manuscriptId: id });

    res.status(200).json({
      success: true,
      message: "Manuscript and associated files deleted successfully",
    });
  } catch (error) {
    console.error("ADMIN DELETE ERROR:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};


// toggleEditorChoice
export const toggleEditorChoice = async (req, res) => {
  try {
    const manuscript = await Manuscript.findById(req.params.id);

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "Manuscript not found",
      });
    }

    if (manuscript.status !== "Published") {
      return res.status(400).json({
        success: false,
        message: "Only published manuscripts allowed",
      });
    }

    // Optional limit (max 3)
    if (!manuscript.isEditorChoice) {
      const count = await Manuscript.countDocuments({
        isEditorChoice: true,
        status: "Published",
      });

      if (count >= 3) {
        return res.status(400).json({
          success: false,
          message: "Max 3 Editor Choice allowed",
        });
      }
    }

    manuscript.isEditorChoice = !manuscript.isEditorChoice;

    await manuscript.save();

    res.status(200).json({
      success: true,
      manuscript,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getLatestPublished = async (req, res) => {
  try {
    const article = await Manuscript.findOne({
      status: "Published",
      publishedAt: { $ne: null }
    })
      .sort({ publishedAt: -1 });

    res.status(200).json({
      success: true,
      article,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};



//For issue edit
export const updatePublishedPaperIssue = async (req, res) => {
  try {

    const { manuscriptId, issueId } = req.body;

    const manuscript = await Manuscript.findById(manuscriptId);

    if (!manuscript) {
      return res.status(404).json({
        success: false,
        message: "Paper not found"
      });
    }

    if (manuscript.status !== "Published") {
      return res.status(400).json({
        success: false,
        message: "Only published papers can be edited"
      });
    }

    // Ad-Hoc Issue
    if (mongoose.Types.ObjectId.isValid(issueId)) {

      const issue = await Issue.findById(issueId);

      if (!issue) {
        return res.status(404).json({
          success: false,
          message: "Issue not found"
        });
      }

      manuscript.issueId = issue._id;
      manuscript.volume = issue.volume;
      manuscript.issue = issue.issueNumber;
      manuscript.issueLabel = issue.label;
    }

    // Regular Issue
    else {

      const issueNumber = Number(issueId);

      manuscript.issueId = null;
      manuscript.issue = issueNumber;

      manuscript.issueLabel = getRegularIssueLabel(
        manuscript.volume,
        issueNumber
      );
    }

    await manuscript.save();

    return res.status(200).json({
      success: true,
      message: "Issue updated successfully",
      manuscript
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      message: error.message
    });

  }
};



// Public Stats for Homepage (Real-time from DB)
export const getPublicStats = async (req, res) => {
  try {
    const [publishedArticles, reviewers, researchers, viewsAgg, disciplines] =
      await Promise.all([
        Manuscript.countDocuments({ status: "Published" }),
        User.countDocuments({ role: "reviewer" }),
        User.countDocuments({ role: "researcher" }),
        Manuscript.aggregate([
          { $match: { status: "Published" } },
          { $group: { _id: null, total: { $sum: "$views" } } },
        ]),
        Manuscript.distinct("discipline", { status: "Published" }),
      ]);

    res.status(200).json({
      success: true,
      stats: {
        publishedArticles,
        reviewers,
        researchers,
        totalViews: viewsAgg[0]?.total || 0,
        disciplines: disciplines.length,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};