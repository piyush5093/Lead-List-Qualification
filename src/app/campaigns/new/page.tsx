"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
} from "lucide-react";
import type { CanonicalLeadField, ColumnMapping } from "@/db/schema";
import { AppShell } from "@/components/AppShell";
import { useToast } from "@/components/ToastProvider";
import {
  autoMapHeaders,
  CANONICAL_FIELDS,
} from "@/lib/rules/column-mapping";
import {
  previewCsvFile,
  streamAndUploadCsv,
  type CsvUploadProgress,
} from "@/lib/csv-client";

const MAX_PDF_BYTES = 4 * 1024 * 1024;

const FIELD_LABELS: Record<CanonicalLeadField, string> = {
  email: "Email *",
  first_name: "First Name",
  last_name: "Last Name",
  full_name: "Full Name",
  job_title: "Job Title",
  company_name: "Company Name",
  company_domain: "Company Domain",
  industry: "Industry",
  employee_count: "Employee Count",
  location: "Location",
  description: "Description",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CreateCampaignPage() {
  const router = useRouter();
  const { pushToast } = useToast();

  const csvInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);

  const [detectedHeaders, setDetectedHeaders] = useState<string[]>([]);
  const [estimatedRows, setEstimatedRows] = useState<number>(0);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [missingEmailError, setMissingEmailError] = useState<string | null>(null);
  const [showMappingEditor, setShowMappingEditor] = useState(false);

  const [csvDragging, setCsvDragging] = useState(false);
  const [pdfDragging, setPdfDragging] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>("");
  const [uploadProgress, setUploadProgress] = useState<CsvUploadProgress | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleCsvSelected = async (file: File | null) => {
    setFormError(null);
    setMissingEmailError(null);
    if (!file) return;

    const isCsv =
      file.name.toLowerCase().endsWith(".csv") ||
      file.type === "text/csv" ||
      file.type === "application/vnd.ms-excel";
    if (!isCsv) {
      setFormError("Please select a valid .csv file for leads.");
      return;
    }

    try {
      const preview = await previewCsvFile(file);
      if (preview.headers.length === 0) {
        setFormError("The selected CSV file has no headers.");
        return;
      }

      const mapped = autoMapHeaders(preview.headers);
      setCsvFile(file);
      setDetectedHeaders(preview.headers);
      setEstimatedRows(preview.estimatedRows);
      setMapping(mapped.mapping);

      if (mapped.missingRequired.includes("email")) {
        setMissingEmailError(
          "No email column was auto-detected. Please select an Email column below or verify your CSV headers.",
        );
        setShowMappingEditor(true);
      }
    } catch (err) {
      setFormError((err as Error).message);
    }
  };

  const handlePdfSelected = (file: File | null) => {
    setFormError(null);
    if (!file) return;

    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setFormError("Only PDF files (.pdf) are accepted for the ICP document.");
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setFormError("ICP PDF exceeds the 4 MB maximum file size.");
      return;
    }
    if (file.size === 0) {
      setFormError("ICP PDF file is empty.");
      return;
    }

    setPdfFile(file);
  };

  const handleMappingChange = (field: CanonicalLeadField, header: string) => {
    const next: ColumnMapping = {
      ...mapping,
      [field]: header || null,
    };
    setMapping(next);
    if (field === "email") {
      setMissingEmailError(header ? null : "An email column mapping is required.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Please enter a campaign name.");
      return;
    }
    if (!csvFile) {
      setFormError("Please upload a leads CSV file.");
      return;
    }
    if (!pdfFile) {
      setFormError("Please upload an ICP PDF file.");
      return;
    }
    if (!mapping.email) {
      setFormError("An Email column must be mapped before creating the campaign.");
      return;
    }

    let createdId: string | null = null;
    try {
      setSubmitting(true);
      setPhaseLabel("Creating campaign…");

      const createRes = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmedName }),
      });
      if (!createRes.ok) {
        const body = (await createRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to create campaign");
      }
      const { campaign } = (await createRes.json()) as { campaign: { id: string } };
      createdId = campaign.id;

      setPhaseLabel("Extracting ICP PDF text…");
      const formData = new FormData();
      formData.append("file", pdfFile);
      const icpRes = await fetch(`/api/campaigns/${createdId}/icp`, {
        method: "POST",
        body: formData,
      });
      if (!icpRes.ok) {
        const body = (await icpRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to upload ICP PDF");
      }

      setPhaseLabel("Streaming and uploading CSV chunks…");
      const uploadResult = await streamAndUploadCsv({
        file: csvFile,
        campaignId: createdId,
        mapping,
        chunkSizeRows: 1000,
        concurrency: 3,
        onProgress: (p) => setUploadProgress(p),
      });

      setPhaseLabel("Starting qualification pipeline…");
      const completeRes = await fetch(`/api/campaigns/${createdId}/import/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csvFilename: csvFile.name,
          csvSize: csvFile.size,
          detectedHeaders:
            uploadResult.headers.length > 0 ? uploadResult.headers : detectedHeaders,
          mapping,
          totalRows: uploadResult.totalRowsParsed,
          parseErrors: uploadResult.parseErrors,
        }),
      });
      if (!completeRes.ok) {
        const body = (await completeRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to finalize CSV import");
      }

      pushToast("Campaign created and processing started", "success");
      router.push(`/campaigns/${createdId}`);
    } catch (err) {
      const msg = (err as Error).message;
      setFormError(msg);
      pushToast(msg, "error");
      // Clean up orphaned draft if upload failed
      if (createdId) {
        void fetch(`/api/campaigns/${createdId}`, { method: "DELETE" });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const mappedEntries = CANONICAL_FIELDS.filter((f) => Boolean(mapping[f]));

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-xl shadow-2xs p-6 sm:p-8">
          <h1 className="text-xl font-semibold text-slate-900 mb-6">
            Create Campaign
          </h1>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label
                htmlFor="campaign-name"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Campaign Name
              </label>
              <input
                id="campaign-name"
                type="text"
                value={name}
                disabled={submitting}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Honeybadger – Tech Companies"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] disabled:bg-slate-50"
              />
            </div>

            {/* CSV Dropzone */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Upload Leads CSV
              </label>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                disabled={submitting}
                className="hidden"
                onChange={(e) => void handleCsvSelected(e.target.files?.[0] ?? null)}
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setCsvDragging(true);
                }}
                onDragLeave={() => setCsvDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setCsvDragging(false);
                  if (!submitting) {
                    void handleCsvSelected(e.dataTransfer.files?.[0] ?? null);
                  }
                }}
                onClick={() => !submitting && csvInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl px-6 py-7 text-center cursor-pointer transition-colors ${
                  csvDragging
                    ? "border-[#2563EB] bg-blue-50/50"
                    : csvFile
                      ? "border-emerald-300 bg-emerald-50/30"
                      : "border-slate-300 hover:border-slate-400 bg-slate-50/50"
                }`}
              >
                {csvFile ? (
                  <div className="flex flex-col items-center gap-1.5">
                    <FileSpreadsheet className="w-6 h-6 text-emerald-600" />
                    <p className="text-sm font-medium text-slate-900">{csvFile.name}</p>
                    <p className="text-xs text-slate-500">
                      {formatBytes(csvFile.size)} · ~{estimatedRows.toLocaleString()} rows ·{" "}
                      {detectedHeaders.length} columns detected
                    </p>
                    <span className="text-xs text-[#2563EB] hover:underline mt-0.5">
                      Choose a different CSV
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <Upload className="w-6 h-6 text-slate-400 mb-1" />
                    <p className="text-sm text-slate-700">
                      Drag and drop your CSV here, or{" "}
                      <span className="text-[#2563EB] font-medium hover:underline">
                        choose file
                      </span>
                    </p>
                    <p className="text-xs text-slate-400">CSV (up to ~30,000 rows)</p>
                  </div>
                )}
              </div>

              {detectedHeaders.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-slate-700">
                      Detected Column Mapping ({mappedEntries.length}/{CANONICAL_FIELDS.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMappingEditor((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      {showMappingEditor ? "Hide overrides" : "Adjust mapping"}
                    </button>
                  </div>

                  {missingEmailError && (
                    <div className="mb-2 flex items-start gap-2 rounded-md bg-rose-50 border border-rose-200 px-2.5 py-2 text-xs text-rose-700">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{missingEmailError}</span>
                    </div>
                  )}

                  {!showMappingEditor ? (
                    <div className="flex flex-wrap gap-1.5">
                      {mappedEntries.map((field) => (
                        <span
                          key={field}
                          className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-2 py-0.5 text-xs text-slate-700"
                        >
                          <span className="text-slate-400">
                            {FIELD_LABELS[field].replace(" *", "")}:
                          </span>
                          <span className="font-medium text-slate-900">
                            {mapping[field]}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2">
                      {CANONICAL_FIELDS.map((field) => (
                        <label key={field} className="block text-xs">
                          <span className="text-slate-600 font-medium block mb-1">
                            {FIELD_LABELS[field]}
                          </span>
                          <select
                            value={mapping[field] ?? ""}
                            disabled={submitting}
                            onChange={(e) => handleMappingChange(field, e.target.value)}
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                          >
                            <option value="">— Not mapped —</option>
                            {detectedHeaders.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ICP PDF Dropzone */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Upload ICP (PDF)
              </label>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                disabled={submitting}
                className="hidden"
                onChange={(e) => handlePdfSelected(e.target.files?.[0] ?? null)}
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setPdfDragging(true);
                }}
                onDragLeave={() => setPdfDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setPdfDragging(false);
                  if (!submitting) {
                    handlePdfSelected(e.dataTransfer.files?.[0] ?? null);
                  }
                }}
                onClick={() => !submitting && pdfInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl px-6 py-7 text-center cursor-pointer transition-colors ${
                  pdfDragging
                    ? "border-[#2563EB] bg-blue-50/50"
                    : pdfFile
                      ? "border-emerald-300 bg-emerald-50/30"
                      : "border-slate-300 hover:border-slate-400 bg-slate-50/50"
                }`}
              >
                {pdfFile ? (
                  <div className="flex flex-col items-center gap-1.5">
                    <FileText className="w-6 h-6 text-emerald-600" />
                    <p className="text-sm font-medium text-slate-900">{pdfFile.name}</p>
                    <p className="text-xs text-slate-500">
                      {formatBytes(pdfFile.size)} · Ready for ICP extraction
                    </p>
                    <span className="text-xs text-[#2563EB] hover:underline mt-0.5">
                      Choose a different PDF
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <Upload className="w-6 h-6 text-slate-400 mb-1" />
                    <p className="text-sm text-slate-700">
                      Drag and drop your ICP here, or{" "}
                      <span className="text-[#2563EB] font-medium hover:underline">
                        choose file
                      </span>
                    </p>
                    <p className="text-xs text-slate-400">
                      PDF (ICP / Targeting Definition, max 4 MB)
                    </p>
                  </div>
                )}
              </div>
            </div>

            {submitting && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-blue-900">
                  <span>{phaseLabel}</span>
                  {uploadProgress && (
                    <span className="tabular-nums">
                      {uploadProgress.bytesPercent}% ·{" "}
                      {uploadProgress.rowsUploaded.toLocaleString()} rows uploaded
                    </span>
                  )}
                </div>
                <div className="h-2 rounded-full bg-blue-100 overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB] transition-all duration-200"
                    style={{
                      width: `${uploadProgress ? Math.max(8, uploadProgress.bytesPercent) : 15}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {formError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <Link
                href="/"
                className={`px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 ${
                  submitting ? "pointer-events-none opacity-50" : ""
                }`}
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={submitting || !name.trim() || !csvFile || !pdfFile || !mapping.email}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-blue-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {submitting ? (
                  <span>Creating…</span>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Create Campaign</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
