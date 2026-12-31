import mongoose from "mongoose";


const authorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, "Invalid email format"],
    },
    affiliation: {
      type: String,
      trim: true,
      maxlength: 200,
    },
  },
  { _id: false }
);

const manuscriptSchema = new mongoose.Schema(
  {
    manuscriptId: {
      type: String,
      unique: true,
      index: true,
      trim: true,
    },

    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },

    discipline: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    abstract: {
      type: String,
      required: true,
      trim: true,
    },

    manuscriptType: {
      type: String,
      enum: [
        "Review Article",
        "Mini Review",
        "Systematic Review",
        "Research Article",
        "Short Communication",
        "Case Report",
        "Editorial"
      ],
      required: true,
    },

    keywords: [
      {
        type: String,
        trim: true,
      },
    ],

    authors: {
      type: [authorSchema],
      validate: [
        {
          validator: function (value) {
            return value.length >= 1;
          },
          message: "At least 1 author is required",
        },
        {
          validator: function (value) {
            return value.length <= 15;
          },
          message: "Maximum 15 authors allowed",
        },
      ],
    },

    files: {
      manuscriptFile: {
        url: { type: String },
        publicId: { type: String },
      },
      coverLetter: {
        url: { type: String },
        publicId: { type: String },
      },
      ethicalDeclaration: {
        url: { type: String },
        publicId: { type: String },
      },
      aiReport: {
        url: { type: String },
        publicId: { type: String },
      },
      figures: [
        {
          url: { type: String },
          publicId: { type: String },
        }
      ],
      tables: {
        url: { type: String },
        publicId: { type: String },
      },
      reviewChecklist: {
        url: { type: String },
        publicId: { type: String },
      },
      manuscriptImage: { type: String, default: null },
    },

    status: {
      type: String,
      enum: [
        "Submitted",
        "Editor Assigned",
        "Under Review",
        "Revision Required",
        "Revision Submitted",
        "Awaiting Admin Decision",
        "Approved",
        "Final Script Sent",
        "Final Author Approved",
        "Accepted",
        "Rejected",
        "Published",
      ],
      default: "Submitted",
      index: true,
    },

    editorRecommendation: {
      type: String,
      enum: ["Recommend Acceptance", "Recommend Rejection", "Recommend Revision", null],
      default: null
    },

    editorInternalComments: {
      type: String,
      default: ""
    },

    assignedEditor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    externalReviewers: [
      {
        name: {
          type: String,
          trim: true,
        },

        email: {
          type: String,
          lowercase: true,
          trim: true,
        },

        institution: {
          type: String,
          trim: true,
          default: "",
        },

        invitedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },

        invitationStatus: {
          type: String,
          enum: ["Pending", "Accepted"],
          default: "Pending",
        },

        invitedAt: {
          type: Date,
          default: Date.now,
        },

        token: String,
      }
    ],

    assignedReviewers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    rejectionFeedback: {
      type: String,
      default: "",
      trim: true,
    },

    revisionFeedback: {
      type: String,
      default: "",
      trim: true,
    },

    feedbackFile: {
      type: String,
      default: "",
    },

    isRevised: {
      type: Boolean,
      default: false,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    publishDate: {
      type: Date,
      default: null,
      index: true,
    },

    publishedAt: {
      type: Date,
      default: null,
    },

    emailSentAt: {
      type: Date,
      default: null,
    },

    lastEmailError: {
      type: String,
      default: null,
    },

    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Issue",
      default: null,
    },

    volume: {
      type: Number,
      default: null,
    },

    issue: {
      type: Number,
      default: null,
    },

    issueLabel: {
      type: String,
      default: "",
    },

    paperSequence: {
      type: Number,
      default: null,
    },

    paperNumber: {
      type: String,
      default: "",
    },
    doi: {
      type: String,
      default: "",
      trim: true,
    },



    crossref: {                                   // 👈 NAYA (yahan se)
      status: {
        type: String,
        enum: ["not_submitted", "submitting", "submitted", "registered", "failed"],
        default: "not_submitted",
      },
      doi: String,
      env: String,
      batchId: { type: String, select: false },
      message: { type: String, select: false },
      submittedAt: Date,
      registeredAt: Date,
    }, 

    views: {
      type: Number,
      default: 0,
      index: true,
    },
    isEditorChoice: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

//Index for good performance of Assign volume and issue
manuscriptSchema.index({ volume: 1, issue: 1 });

// Important compound index for publish cron performance
manuscriptSchema.index({ status: 1, publishDate: 1, publishedAt: 1 });

manuscriptSchema.index({ views: -1 });

const Manuscript = mongoose.model("Manuscript", manuscriptSchema);

export default Manuscript;