/**
 * CERTIFICATE MANAGEMENT AND VERIFICATION SYSTEM
 * Google Apps Script bound to a Google Sheet.
 * Issues certificates as PDFs with QR codes and verifies them online.
 *
 * SETUP
 * 1. Create a sheet tab named "Certificates" with these headings in A-H:
 *    ID, Name, Program, Issue Date, Status, Email, PDF URL, Verify URL
 * 2. Fill in the configuration below.
 * 3. Add a Script Property ADMIN_EMAILS (comma-separated emails).
 * 4. Deploy as a web app: Execute as "Me", access "Anyone".
 * 5. Put the /exec URL in WEB_APP_URL and deploy a new version.
 *
 * To revoke a certificate, change its Status to REVOKED in the sheet.
 */

// ---------- CONFIGURATION ----------
const WEB_APP_URL = "YOUR_WEB_APP_URL";
const TEMPLATE_ID = "YOUR_TEMPLATE_ID";     // Google Docs template
const FOLDER_ID = "YOUR_FOLDER_ID";         // Drive folder for PDFs
const ORGANIZATION_NAME = "YOUR_ORGANIZATION_NAME";
const SIGNATORY_NAME = "YOUR_SIGNATORY_NAME";
const SIGNATORY_TITLE = "YOUR_SIGNATORY_TITLE";
const DEFAULT_PROGRAM = "YOUR_PROGRAM_NAME";
const ID_PREFIX = "CERT-";                  // Use uppercase. Example ID: CERT-0001

const SHEET_NAME = "Certificates";
const STATUS = { PENDING: "PENDING", VALID: "VALID", REVOKED: "REVOKED" };

// Built from ID_PREFIX, so the prefix is defined in one place only.
const ID_PATTERN = new RegExp(
  "^" + ID_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d{4})$"
);

// ---------- WEB PAGE AND MENU ----------

/** Serves the public verification page. */
function doGet(e) {
  const page = HtmlService.createTemplateFromFile("index");
  page.orgName = ORGANIZATION_NAME;
  page.initialId = (e && e.parameter && e.parameter.id) || ""; // from QR link
  return page.evaluate()
    .setTitle(ORGANIZATION_NAME + " | Certificate Verification")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/** Adds the admin menu when the spreadsheet opens. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Certificate Admin")
    .addItem("Issue Certificate", "showIssueForm")
    .addItem("Retry Pending PDF", "retryPendingPdf")
    .addItem("Regenerate PDF", "regeneratePdf")
    .addToUi();
}

/** Opens the issuance form in the sidebar. */
function showIssueForm() {
  const form = HtmlService.createTemplateFromFile("IssueForm");
  form.orgName = ORGANIZATION_NAME;
  form.defaultProgram = DEFAULT_PROGRAM;
  SpreadsheetApp.getUi()
    .showSidebar(form.evaluate().setTitle("Issue Certificate"));
}

function retryPendingPdf() { runPdfTool_(false); }
function regeneratePdf() { runPdfTool_(true); }

/** Asks for an ID, then creates or replaces its PDF. */
function runPdfTool_(regenerate) {
  assertAdmin_();
  const ui = SpreadsheetApp.getUi();
  const reply = ui.prompt("Enter certificate ID", ui.ButtonSet.OK_CANCEL);
  if (reply.getSelectedButton() !== ui.Button.OK) return;

  try {
    createPdf_(reply.getResponseText(), regenerate);
    ui.alert("PDF created.");
  } catch (error) {
    ui.alert(error.message);
  }
}

// ---------- SECURITY AND HELPERS ----------

/**
 * Blocks anyone who is not listed in ADMIN_EMAILS.
 * Essential: web visitors can call any function whose name
 * does not end in "_".
 */
function assertAdmin_() {
  const email = Session.getActiveUser().getEmail().toLowerCase();
  const admins = (PropertiesService.getScriptProperties()
    .getProperty("ADMIN_EMAILS") || "")
    .toLowerCase().split(",").map(s => s.trim()).filter(Boolean);

  if (!email || !admins.includes(email)) throw new Error("Not authorized.");
}

/** Returns the registry sheet or throws if it is missing. */
function getSheet_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet()
    .getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error("Certificates sheet not found.");
  return sheet;
}

/** Stops user input from being run as a spreadsheet formula. */
function safeText_(value) {
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

/** Returns the next sequential ID. */
function getNextId_() {
  let highest = 0;
  getSheet_().getDataRange().getDisplayValues().forEach(row => {
    const match = String(row[0]).trim().match(ID_PATTERN);
    if (match) highest = Math.max(highest, Number(match[1]));
  });
  if (highest >= 9999) throw new Error("Certificate ID limit reached.");
  return ID_PREFIX + String(highest + 1).padStart(4, "0");
}

/** ID preview for the admin form. The ID is not reserved. */
function generateCertificateId() {
  assertAdmin_();
  return getNextId_();
}

// ---------- ISSUANCE ----------

/**
 * Saves a PENDING record, then tries to create its PDF.
 * @param {Object} data studentName, studentEmail, program, issueDate
 */
function issueCertificate(data) {
  assertAdmin_();
  data = data || {};

  const name = String(data.studentName || "").trim();
  const email = String(data.studentEmail || "").trim().toLowerCase();
  const program = String(data.program || "").trim();
  const issueDate = String(data.issueDate || "").trim();

  if (!name || !email || !program || !issueDate) {
    throw new Error("Please complete all fields.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Invalid email address.");
  }

  // Rejects wrong formats and impossible dates such as 31 February.
  const date = new Date(issueDate + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate) || isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== issueDate) {
    throw new Error("Invalid issue date.");
  }

  // The lock prevents two requests from getting the same ID.
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let id;
  try {
    id = getNextId_();
    getSheet_().appendRow([
      id,
      safeText_(name),
      safeText_(program),
      Utilities.formatDate(date, "UTC", "dd-MMM-yyyy"),
      STATUS.PENDING,
      safeText_(email),
      "",
      WEB_APP_URL + "?id=" + encodeURIComponent(id)
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  // If the PDF fails, the record stays PENDING and can be retried.
  try {
    createPdf_(id, false);
    return { certificateId: id, pdfGenerated: true };
  } catch (error) {
    console.error(error);
    return { certificateId: id, pdfGenerated: false, error: error.message };
  }
}

// ---------- PUBLIC VERIFICATION ----------

/**
 * Public on purpose. Returns limited details only (no email or PDF link).
 * Note: sequential IDs can be guessed, which exposes names and programs.
 */
function verifyCertificate(certificateId) {
  const id = String(certificateId || "").trim().toUpperCase();
  if (!ID_PATTERN.test(id)) {
    return { found: false, message: "Invalid certificate ID format." };
  }

  const row = getSheet_().getDataRange().getDisplayValues()
    .slice(1).find(r => r[0].trim().toUpperCase() === id);
  if (!row) return { found: false, message: "Certificate not found." };

  const status = row[4].trim().toUpperCase();
  if (status !== STATUS.VALID && status !== STATUS.REVOKED) {
    return { found: false, message: "This certificate is not valid yet." };
  }

  return {
    found: true,
    valid: status === STATUS.VALID,
    certificateId: id,
    studentName: row[1],
    program: row[2],
    issueDate: row[3],
    status: status
  };
}

// ---------- PDF GENERATION ----------

/**
 * Copies the template, fills it, adds a QR code and saves a PDF.
 * The template needs these placeholders: {{ORGANIZATION_NAME}},
 * {{CERTIFICATE_TITLE}}, {{STUDENT_NAME}}, {{PROGRAM_NAME}},
 * {{COMPLETION_STATEMENT}}, {{ISSUE_DATE}}, {{CERTIFICATE_ID}},
 * {{SIGNATORY_NAME}}, {{SIGNATORY_TITLE}}, {{QR_CODE}}
 */
function createPdf_(certificateId, regenerate) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let copy = null;
  let pdf = null;
  let saved = false;

  try {
    const id = String(certificateId || "").trim().toUpperCase();
    if (!ID_PATTERN.test(id)) throw new Error("Invalid certificate ID.");

    const sheet = getSheet_();
    const rows = sheet.getDataRange().getDisplayValues();
    const index = rows.findIndex((r, i) => i > 0 && r[0].trim().toUpperCase() === id);
    if (index < 0) throw new Error("Certificate record not found.");

    const record = rows[index];
    const status = record[4].trim().toUpperCase();
    const oldUrl = record[6].trim();

    // New PDFs need PENDING status; replacements need VALID status.
    const required = regenerate ? STATUS.VALID : STATUS.PENDING;
    if (status !== required) throw new Error("Record must be " + required + ".");
    if (regenerate !== Boolean(oldUrl)) {
      throw new Error(regenerate ? "No PDF to replace." : "A PDF already exists.");
    }

    const verifyUrl = WEB_APP_URL + "?id=" + encodeURIComponent(id);
    const folder = DriveApp.getFolderById(FOLDER_ID);

    // Work on a copy so the template is never changed.
    copy = DriveApp.getFileById(TEMPLATE_ID).makeCopy("Working - " + id, folder);
    const doc = DocumentApp.openById(copy.getId());
    const body = doc.getBody();

    const values = {
      ORGANIZATION_NAME: ORGANIZATION_NAME,
      CERTIFICATE_TITLE: "Certificate of Completion",
      STUDENT_NAME: record[1],
      PROGRAM_NAME: record[2],
      COMPLETION_STATEMENT: "has successfully completed the program.",
      ISSUE_DATE: record[3],
      CERTIFICATE_ID: id,
      SIGNATORY_NAME: SIGNATORY_NAME,
      SIGNATORY_TITLE: SIGNATORY_TITLE
    };
    Object.keys(values).forEach(key => {
      body.replaceText("\\{\\{" + key + "\\}\\}", values[key]);
    });

    // QuickChart (external service) receives the verification URL.
    const response = UrlFetchApp.fetch(
      "https://quickchart.io/qr?size=300&format=png&text=" +
      encodeURIComponent(verifyUrl),
      { muteHttpExceptions: true }
    );
    if (response.getResponseCode() !== 200) {
      throw new Error("QR code generation failed.");
    }

    // {{QR_CODE}} should be alone on its own line in the template.
    const match = body.findText("\\{\\{QR_CODE\\}\\}");
    if (!match) throw new Error("QR_CODE placeholder not found.");
    const text = match.getElement().asText();
    const paragraph = text.getParent().asParagraph();
    text.setText("");
    paragraph.insertInlineImage(0, response.getBlob())
      .setWidth(100).setHeight(100);
    doc.saveAndClose();

    pdf = folder.createFile(
      copy.getAs(MimeType.PDF).setName("Certificate - " + id + ".pdf")
    );

    const row = index + 1;
    sheet.getRange(row, 7, 1, 2).setValues([[pdf.getUrl(), verifyUrl]]);
    sheet.getRange(row, 5).setValue(STATUS.VALID);
    SpreadsheetApp.flush();
    saved = true;

    // Remove the old PDF only after the new one is recorded.
    const oldId = oldUrl.match(/\/d\/([\w-]+)/);
    if (regenerate && oldId) {
      try {
        DriveApp.getFileById(oldId[1]).setTrashed(true);
      } catch (error) {
        console.error(error);
      }
    }
    return pdf.getUrl();

  } finally {
    // Clean up unfinished and temporary files.
    if (pdf && !saved) pdf.setTrashed(true);
    if (copy) copy.setTrashed(true);
    lock.releaseLock();
  }
}
