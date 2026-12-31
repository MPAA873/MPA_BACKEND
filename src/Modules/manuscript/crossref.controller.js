import mongoose from "mongoose";
import Manuscript from "./manuscript.model.js";
import { queueCrossrefDeposit, refreshCrossrefStatus, resolveDoi, DEPOSIT_STATUSES } from "./crossref.service.js";

const load = (id) => Manuscript.findById(id).select("+crossref.batchId +crossref.message");

export const getCrossrefStatus = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid id" });
        }
        let paper = await load(req.params.id);
        if (!paper) return res.status(404).json({ success: false, message: "Manuscript not found" });

        if (paper.crossref?.status === "submitted") {
            // A temporary Crossref outage keeps the status as "submitted"
            await refreshCrossrefStatus(paper).catch((e) => console.error("CROSSREF STATUS:", e.message));
            paper = await load(req.params.id);
        }

        const { status = "not_submitted", doi, env, message, submittedAt } = paper.crossref || {};
        const stale = status === "submitting" && Date.now() - submittedAt > 5 * 60 * 1000;

        let plannedDoi, doiError;
        try {
            const prefix = process.env.CROSSREF_DOI_PREFIX;
            if (!prefix) throw new Error("CROSSREF_DOI_PREFIX is not set on the server");
            plannedDoi = resolveDoi(paper, prefix);
        } catch (e) {
            doiError = e.message;
        }

        res.json({
            success: true,
            plannedDoi,
            doiError,
            mode: process.env.CROSSREF_ENV === "production" ? "production" : "test",
            enabled: process.env.CROSSREF_ENABLED === "true",
            crossref: { status: stale ? "failed" : status, doi, env, message: stale ? "Upload was interrupted. Send again." : message },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const retryCrossrefDeposit = async (req, res) => {
    try {
        if (process.env.CROSSREF_ENABLED !== "true") {
            return res.status(400).json({ success: false, message: "Crossref is disabled" });
        }
        const exists =
            mongoose.isValidObjectId(req.params.id) &&
            (await Manuscript.exists({ _id: req.params.id, status: { $in: DEPOSIT_STATUSES } }));
        if (!exists) {
            return res.status(400).json({ success: false, message: "Only approved or published papers can be sent" });
        }
        queueCrossrefDeposit(req.params.id);
        res.status(202).json({ success: true, message: "Upload started" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};