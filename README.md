# certificate-management-system
A Google Apps Script-based certificate management system featuring automated PDF generation, QR code integration, and online certificate record verification.


# Certificate Generation and Verification System

A Google Apps Script project that creates certificate PDFs with QR codes and lets anyone verify them online. It needs no separate server or database.

---

## Why this project

Making certificates by hand is slow and error-prone, and a plain PDF is easy to edit. This project automates generation and gives each certificate an online record, so employers or institutions can check whether it is genuine.

---

## Features

- Issue certificates from a Google Sheets sidebar
- Sequential certificate IDs (e.g. CERT-0001)
- Automatic PDF generation from a Google Docs template
- QR code linking to the verification page
- Public verification page showing valid or revoked status
- Retry failed PDFs and regenerate existing ones
- Admin-only access to issuance functions

---

## How it works

1. An admin enters the student's details in the sidebar.
2. The record is saved in Google Sheets as PENDING.
3. The script fills a copy of the template, adds a QR code and saves a PDF to Google Drive.
4. The record becomes VALID.
5. Anyone can scan the QR code or enter the ID to verify it.

---

## Technology

- Google Apps Script
- Google Sheets, Docs and Drive
- HTML, CSS and JavaScript
- QuickChart QR code API

---

## Project files

- `Code.js`: server logic (appears as `Code.gs` in the Apps Script editor)
- `index.html`: public verification page
- `IssueForm.html`: admin issuance sidebar

---

## Setup

### 1. Create the sheet

Create a Google Sheet with a tab named `Certificates` and these headings in row 1:

| A | B | C | D | E | F | G | H |
|---|---|---|---|---|---|---|---|
| ID | Name | Program | Issue Date | Status | Email | PDF URL | Verify URL |

### 2. Create the template

Design a certificate in Google Docs containing these placeholders:

    {{ORGANIZATION_NAME}}
    {{CERTIFICATE_TITLE}}
    {{STUDENT_NAME}}
    {{PROGRAM_NAME}}
    {{COMPLETION_STATEMENT}}
    {{ISSUE_DATE}}
    {{CERTIFICATE_ID}}
    {{SIGNATORY_NAME}}
    {{SIGNATORY_TITLE}}
    {{QR_CODE}}

Put `{{QR_CODE}}` on its own line.

### 3. Create a Drive folder

This stores the generated PDFs. The template and folder IDs are the long strings in their URLs.

### 4. Add the code

In the sheet, open **Extensions > Apps Script**. Add the three files, using the exact names `index` and `IssueForm` for the HTML files.

### 5. Configure

Fill in the configuration values at the top of `Code.js`.

### 6. Add admins

In **Project Settings > Script properties**, add `ADMIN_EMAILS` with a comma-separated list of admin email addresses.

### 7. Deploy

1. Choose **Deploy > New deployment > Web app**.
2. Set **Execute as** to Me and **Who has access** to Anyone.
3. Authorize the script.
4. Copy the `/exec` URL into `WEB_APP_URL`.
5. Under **Manage deployments**, edit the deployment and select a new version.

Reload the sheet to see the **Certificate Admin** menu.

---

## Usage

- **Issue:** Certificate Admin > Issue Certificate
- **Retry a failed PDF:** Certificate Admin > Retry Pending PDF
- **Regenerate:** Certificate Admin > Regenerate PDF
- **Revoke:** change the Status cell to `REVOKED`
- **Verify:** scan the QR code or enter the ID on the web page

Admins other than the owner need edit access to the sheet, template and folder.

---

## Security and limitations

- Never commit real IDs, URLs, emails or student records.
- Certificate IDs are sequential and guessable, so names and programs can be looked up. Add a random part to IDs if this matters.
- The verification URL is sent to QuickChart to create the QR code.
- IDs stop at 9999 per prefix.
- Google Apps Script quotas apply.

---

## Troubleshooting

- **Not authorized:** check that your email is in `ADMIN_EMAILS`.
- **PDF stays PENDING:** check the template ID, folder ID and placeholders, then retry.
- **Changes not visible on the web page:** deploy a new version.

---

## Contributing

Issues and pull requests are welcome.
