const clean = (v) =>
    String(v ?? "")
        .replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
        .trim();

const esc = (v) =>
    clean(v).replace(/[&<>"']/g, (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

const dateXml = (d) => {
    const x = new Date(d);
    const p = (n) => String(n).padStart(2, "0");
    return `<publication_date media_type="online"><month>${p(x.getUTCMonth() + 1)}</month><day>${p(x.getUTCDate())}</day><year>${x.getUTCFullYear()}</year></publication_date>`;
};

const personXml = (author, i) => {
    const parts = clean(author.name).split(/\s+/);
    const surname = parts.pop();
    const given = parts.join(" ");
    const affiliation = clean(author.affiliation);
    return `<person_name sequence="${i === 0 ? "first" : "additional"}" contributor_role="author">${given ? `<given_name>${esc(given)}</given_name>` : ""
        }<surname>${esc(surname)}</surname>${affiliation
            ? `<affiliations><institution><institution_name>${esc(affiliation)}</institution_name></institution></affiliations>`
            : ""
        }</person_name>`;
};

const abstractXml = (text) => {
    const paragraphs = clean(text)
        .replace(/<\/?[a-z][^>]*>/gi, " ")
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
    if (!paragraphs.length) return "";
    return `<jats:abstract>${paragraphs.map((p) => `<jats:p>${esc(p)}</jats:p>`).join("")}</jats:abstract>`;
};

export const buildCrossrefXml = ({ paper, config, doi, batchId }) => {
    const published = paper.publishedAt || paper.publishDate || new Date();
    const url = `${config.siteUrl}/articles/${paper._id}`;
    const journalId = config.issn
        ? `<issn media_type="electronic">${esc(config.issn)}</issn>`
        : `<doi_data><doi>${esc(config.prefix)}/mpa.journal</doi><resource>${esc(config.siteUrl)}</resource></doi_data>`;

    return `<?xml version="1.0" encoding="UTF-8"?>
<doi_batch version="5.4.0" xmlns="http://www.crossref.org/schema/5.4.0" xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.crossref.org/schema/5.4.0 https://www.crossref.org/schemas/crossref5.4.0.xsd">
<head>
<doi_batch_id>${esc(batchId)}</doi_batch_id>
<timestamp>${Date.now()}</timestamp>
<depositor><depositor_name>${esc(config.depositorName)}</depositor_name><email_address>${esc(config.depositorEmail)}</email_address></depositor>
<registrant>${esc(config.registrant)}</registrant>
</head>
<body>
<journal>
<journal_metadata language="en"><full_title>${esc(config.journalTitle)}</full_title>${journalId}</journal_metadata>
<journal_issue>${dateXml(published)}${paper.volume ? `<journal_volume><volume>${esc(paper.volume)}</volume></journal_volume>` : ""
        }${paper.issue ? `<issue>${esc(paper.issue)}</issue>` : ""}</journal_issue>
<journal_article publication_type="full_text">
<titles><title>${esc(paper.title)}</title></titles>
<contributors>${paper.authors.map(personXml).join("")}</contributors>
${abstractXml(paper.abstract)}
${dateXml(published)}
${paper.paperNumber ? `<publisher_item><item_number item_number_type="article_number">${esc(paper.paperNumber)}</item_number></publisher_item>` : ""}
<doi_data><doi>${esc(doi)}</doi><resource>${esc(url)}</resource></doi_data>
</journal_article>
</journal>
</body>
</doi_batch>`;
};

export const buildPendingXml = ({ paper, config, doi, batchId }) => {
    const d = new Date(paper.acceptedAt || Date.now());
    const p = (n) => String(n).padStart(2, "0");
    const authors = paper.authors.map((a, i) => {
        const parts = clean(a.name).split(/\s+/);
        const surname = parts.pop();
        const given = parts.join(" ");
        return `<person_name sequence="${i ? "additional" : "first"}" contributor_role="author">${given ? `<given_name>${esc(given)}</given_name>` : ""
            }<surname>${esc(surname)}</surname>${a.affiliation ? `<affiliation>${esc(a.affiliation)}</affiliation>` : ""
            }</person_name>`;
    }).join("");

    return `<?xml version="1.0" encoding="UTF-8"?>
<doi_batch version="4.4.2" xmlns="http://www.crossref.org/schema/4.4.2">
<head><doi_batch_id>${esc(batchId)}</doi_batch_id><timestamp>${Date.now()}</timestamp>
<depositor><depositor_name>${esc(config.depositorName)}</depositor_name><email_address>${esc(config.depositorEmail)}</email_address></depositor>
<registrant>${esc(config.registrant)}</registrant></head>
<body><pending_publication>
<contributors>${authors}</contributors>
<publication><full_title>${esc(config.journalTitle)}</full_title><doi>${esc(config.prefix)}/mpa.journal</doi></publication>
<titles><title>${esc(paper.title)}</title></titles>
<acceptance_date><month>${p(d.getUTCMonth() + 1)}</month><day>${p(d.getUTCDate())}</day><year>${d.getUTCFullYear()}</year></acceptance_date>
<doi>${esc(doi)}</doi>
</pending_publication></body>
</doi_batch>`;
};