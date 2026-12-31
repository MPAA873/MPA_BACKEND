import { randomUUID } from "crypto";
import Manuscript from "./manuscript.model.js";
import { buildCrossrefXml, buildPendingXml } from "./crossref.xml.js";

export const DEPOSIT_STATUSES = ["Approved", "Final Script Sent", "Final Author Approved", "Accepted", "Published"];

const STALE_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 30 * 1000;

const getConfig = () => {
  const env = process.env.CROSSREF_ENV === "production" ? "production" : "test";
  const config = {
    env,
    host: env === "production" ? "https://doi.crossref.org" : "https://test.crossref.org",
    username: process.env.CROSSREF_USERNAME,
    password: process.env.CROSSREF_PASSWORD,
    prefix: process.env.CROSSREF_DOI_PREFIX,
    depositorName: process.env.CROSSREF_DEPOSITOR_NAME,
    depositorEmail: process.env.CROSSREF_DEPOSITOR_EMAIL,
    registrant: process.env.CROSSREF_REGISTRANT,
    journalTitle: process.env.CROSSREF_JOURNAL_TITLE,
    issn: process.env.CROSSREF_ISSN,
    siteUrl: (process.env.FRONTEND_URL || "").replace(/\/+$/, ""),
  };
  const missing = Object.entries(config)
    .filter(([key, value]) => key !== "issn" && !value)
    .map(([key]) => key);
  if (missing.length) throw new Error(`Crossref config missing: ${missing.join(", ")}`);
  return config;
};

// timestamps:false keeps updatedAt ("Decision Date" in admin UI) unchanged
const patch = (filter, fields) =>
  Manuscript.updateOne(
    filter,
    { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`crossref.${k}`, v])) },
    { timestamps: false }
  );

const post = async (url, form) => {
  const res = await fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Crossref HTTP ${res.status}`);
  return text;
};

export const resolveDoi = (paper, prefix) => {
  const own = (d) => d?.startsWith(`${prefix}/`);
  if (paper.doi && !own(paper.doi)) {
    throw new Error(`Paper already has a DOI with another prefix: ${paper.doi}`);
  }
  if (paper.doi) return paper.doi;
  if (own(paper.crossref?.doi)) return paper.crossref.doi;
  return `${prefix}/${paper.manuscriptId.toLowerCase()}`;
};

export const depositToCrossref = async (id) => {
  if (process.env.CROSSREF_ENABLED !== "true") return;

  // Atomic lock: double click or two servers cannot deposit at once
  const lock = await patch(
    {
      _id: id,
      status: { $in: DEPOSIT_STATUSES },
      $or: [
        { "crossref.status": { $ne: "submitting" } },
        { "crossref.submittedAt": { $lt: new Date(Date.now() - STALE_MS) } },
      ],
    },
    { status: "submitting", submittedAt: new Date(), message: "" }
  );
  if (!lock.modifiedCount) return;

  try {
    const config = getConfig();
    const paper = await Manuscript.findById(id).lean();
    const doi = resolveDoi(paper, config.prefix);
    const batchId = `mpa-${randomUUID()}`;
    const build = paper.status === "Published" ? buildCrossrefXml : buildPendingXml;
    const xml = build({ paper, config, doi, batchId });

    const form = new FormData();
    form.append("operation", "doMDUpload");
    form.append("login_id", config.username);
    form.append("login_passwd", config.password);
    form.append("fname", new Blob([xml], { type: "application/xml" }), `${batchId}.xml`);

    const reply = await post(`${config.host}/servlet/deposit`, form);
    if (!/SUCCESS/i.test(reply)) throw new Error("Crossref did not accept the file. Check credentials.");

    await patch({ _id: id }, { status: "submitted", doi, batchId, env: config.env });
  } catch (error) {
    console.error("CROSSREF DEPOSIT ERROR:", id.toString(), error.message);
    await patch({ _id: id }, { status: "failed", message: error.message });
  }
};

// Fire and forget: publishing never waits for, or fails because of, Crossref
export const queueCrossrefDeposit = (id) => {
  depositToCrossref(id).catch((e) => console.error("CROSSREF QUEUE ERROR:", e.message));
};

export const parseResult = (xml) => {
  if (!/<doi_batch_diagnostic[^>]*status="completed"/.test(xml)) return null; // still in queue
  const failed =
    /<record_diagnostic[^>]*status="Failure"/.test(xml) || /<failure_count>\s*[1-9]/.test(xml);
  const message = [...xml.matchAll(/<msg>([\s\S]*?)<\/msg>/g)].map((m) => m[1]).join("; ").slice(0, 500);
  return { failed, message };
};

export const refreshCrossrefStatus = async (paper) => {
  const info = paper.crossref;
  if (info?.status !== "submitted") return;

  const config = getConfig();
  if (info.env !== config.env) return;

  const form = new FormData();
  form.append("usr", config.username);
  form.append("pwd", config.password);
  form.append("doi_batch_id", info.batchId);
  form.append("type", "result");

  const result = parseResult(await post(`${config.host}/servlet/submissionDownload`, form));
  if (!result) return;

  const filter = { _id: paper._id, "crossref.batchId": info.batchId };
  await patch(filter, {
    status: result.failed ? "failed" : "registered",
    message: result.message,
    ...(!result.failed && { registeredAt: new Date() }),
  });

  // Test DOIs never reach the live article page
  if (!result.failed && config.env === "production") {
    await Manuscript.updateOne(
      { ...filter, doi: { $in: ["", null] } },
      { $set: { doi: info.doi } },
      { timestamps: false }
    );
  }
};