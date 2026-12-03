"use client";

import Papa from "papaparse";
import type { ColumnMapping } from "@/db/schema";

export interface CsvPreviewResult {
  headers: string[];
  estimatedRows: number;
  previewRows: Record<string, string>[];
}

export interface CsvParseErrorItem {
  rowNumber: number;
  message: string;
  rawSnippet?: string;
}

export interface CsvUploadProgress {
  rowsParsed: number;
  rowsUploaded: number;
  chunksSent: number;
  bytesPercent: number;
}

export interface CsvStreamUploadResult {
  headers: string[];
  totalRowsParsed: number;
  totalRowsUploaded: number;
  parseErrors: CsvParseErrorItem[];
}

function stripBom(str: string): string {
  return str.charCodeAt(0) === 0xfeff ? str.slice(1) : str;
}

export function previewCsvFile(file: File): Promise<CsvPreviewResult> {
  return new Promise((resolve, reject) => {
    const rows: string[][] = [];
    let headers: string[] = [];

    Papa.parse<string[]>(file, {
      header: false,
      preview: 6,
      skipEmptyLines: "greedy",
      complete: (results) => {
        const rawData = results.data ?? [];
        if (rawData.length === 0) {
          resolve({ headers: [], estimatedRows: 0, previewRows: [] });
          return;
        }
        headers = (rawData[0] ?? []).map((h, i) =>
          i === 0 ? stripBom(String(h ?? "")).trim() : String(h ?? "").trim(),
        );
        for (let i = 1; i < rawData.length; i++) {
          const row = rawData[i];
          if (row && row.some((cell) => String(cell ?? "").trim().length > 0)) {
            rows.push(row);
          }
        }
        const previewRows = rows.map((row) => {
          const obj: Record<string, string> = {};
          headers.forEach((h, idx) => {
            obj[h] = String(row[idx] ?? "");
          });
          return obj;
        });

        // Estimate rows from sample byte size
        const cursor = results.meta?.cursor ?? 0;
        const estimatedRows =
          cursor > 0 && rows.length > 0
            ? Math.max(rows.length, Math.round((file.size / cursor) * rows.length))
            : rows.length;

        resolve({ headers, estimatedRows, previewRows });
      },
      error: (err) => {
        reject(new Error(`Failed to preview CSV: ${err.message}`));
      },
    });
  });
}

async function uploadChunkWithRetry(
  campaignId: string,
  chunkIndex: number,
  rows: Array<{ rowNumber: number; cells: Record<string, string> }>,
  mapping: ColumnMapping,
): Promise<void> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(`/api/campaigns/${campaignId}/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chunkIndex, rows, mapping }),
    });

    if (res.ok) return;

    const text = await res.text();
    let message = `Chunk ${chunkIndex} failed (${res.status})`;
    try {
      const json = JSON.parse(text) as { error?: string };
      if (json.error) message = json.error;
    } catch {
      // ignore non-json
    }

    if (res.status < 500 && res.status !== 429) {
      throw new Error(message);
    }

    if (attempt === maxAttempts) {
      throw new Error(message);
    }
    await new Promise((r) => setTimeout(r, 400 * 2 ** (attempt - 1)));
  }
}

export async function streamAndUploadCsv(options: {
  file: File;
  campaignId: string;
  mapping: ColumnMapping;
  chunkSizeRows?: number;
  concurrency?: number;
  onProgress?: (progress: CsvUploadProgress) => void;
}): Promise<CsvStreamUploadResult> {
  const {
    file,
    campaignId,
    mapping,
    chunkSizeRows = 1000,
    concurrency = 3,
    onProgress,
  } = options;

  let headers: string[] = [];
  let headerSeen = false;
  let dataRowCounter = 0;
  let rowsUploaded = 0;
  let chunksSent = 0;
  let chunkIndexCounter = 0;
  let lastCursor = 0;

  const parseErrors: CsvParseErrorItem[] = [];
  let pendingRows: Array<{ rowNumber: number; cells: Record<string, string> }> = [];

  // Bounded 3-way parallel upload queue
  let activeUploads = 0;
  const uploadQueue: Array<() => Promise<void>> = [];
  let uploadError: Error | null = null;
  let drainResolvers: Array<() => void> = [];

  const pumpQueue = () => {
    while (!uploadError && activeUploads < concurrency && uploadQueue.length > 0) {
      const task = uploadQueue.shift();
      if (!task) break;
      activeUploads++;
      task()
        .catch((err) => {
          if (!uploadError) {
            uploadError = err instanceof Error ? err : new Error(String(err));
          }
        })
        .finally(() => {
          activeUploads--;
          pumpQueue();
          if (activeUploads === 0 && uploadQueue.length === 0) {
            const resolvers = drainResolvers;
            drainResolvers = [];
            resolvers.forEach((r) => r());
          }
        });
    }
  };

  const enqueueChunk = (
    chunkRows: Array<{ rowNumber: number; cells: Record<string, string> }>,
  ) => {
    if (chunkRows.length === 0) return;
    const chunkIdx = chunkIndexCounter++;
    uploadQueue.push(async () => {
      await uploadChunkWithRetry(campaignId, chunkIdx, chunkRows, mapping);
      rowsUploaded += chunkRows.length;
      chunksSent++;
      onProgress?.({
        rowsParsed: dataRowCounter,
        rowsUploaded,
        chunksSent,
        bytesPercent:
          file.size > 0 ? Math.min(99, Math.round((lastCursor / file.size) * 100)) : 99,
      });
    });
    pumpQueue();
  };

  const waitForUploads = () =>
    new Promise<void>((resolve, reject) => {
      if (uploadError) {
        reject(uploadError);
        return;
      }
      if (activeUploads === 0 && uploadQueue.length === 0) {
        resolve();
        return;
      }
      drainResolvers.push(() => {
        if (uploadError) reject(uploadError);
        else resolve();
      });
    });

  await new Promise<void>((resolve, reject) => {
    const parseWithWorker = (useWorker: boolean) => {
      try {
        Papa.parse<string[]>(file, {
          header: false,
          worker: useWorker,
          skipEmptyLines: "greedy",
          chunkSize: 1024 * 512,
          chunk: (results, parser) => {
            if (uploadError) {
              parser.abort();
              return;
            }
            lastCursor = results.meta?.cursor ?? lastCursor;

            const chunkData = results.data ?? [];
            const errorByLocalIdx = new Map<number, string>();
            for (const err of results.errors ?? []) {
              if (typeof err.row === "number") {
                errorByLocalIdx.set(err.row, err.message);
              }
            }

            for (let i = 0; i < chunkData.length; i++) {
              const rawRow = chunkData[i];
              if (!rawRow) continue;

              if (!headerSeen) {
                headerSeen = true;
                headers = rawRow.map((h, idx) =>
                  idx === 0 ? stripBom(String(h ?? "")).trim() : String(h ?? "").trim(),
                );
                continue;
              }

              // Skip completely empty rows silently
              if (rawRow.every((cell) => String(cell ?? "").trim().length === 0)) {
                continue;
              }

              dataRowCounter++;
              const rowErr = errorByLocalIdx.get(i);
              if (rowErr || rawRow.length !== headers.length) {
                const msg =
                  rowErr ??
                  `Expected ${headers.length} columns but found ${rawRow.length}`;
                if (parseErrors.length < 5000) {
                  parseErrors.push({
                    rowNumber: dataRowCounter,
                    message: msg,
                    rawSnippet: rawRow.join(",").slice(0, 240),
                  });
                }
                continue;
              }

              const cells: Record<string, string> = {};
              for (let c = 0; c < headers.length; c++) {
                const headerName = headers[c];
                if (headerName !== undefined) {
                  cells[headerName] = String(rawRow[c] ?? "");
                }
              }

              pendingRows.push({ rowNumber: dataRowCounter, cells });
              if (pendingRows.length >= chunkSizeRows) {
                enqueueChunk(pendingRows);
                pendingRows = [];
              }
            }

            onProgress?.({
              rowsParsed: dataRowCounter,
              rowsUploaded,
              chunksSent,
              bytesPercent:
                file.size > 0
                  ? Math.min(98, Math.round((lastCursor / file.size) * 100))
                  : 98,
            });
          },
          complete: () => {
            if (pendingRows.length > 0) {
              enqueueChunk(pendingRows);
              pendingRows = [];
            }
            waitForUploads().then(resolve).catch(reject);
          },
          error: (err) => {
            reject(new Error(`CSV parsing failed: ${err.message}`));
          },
        });
      } catch (err) {
        if (useWorker) {
          parseWithWorker(false);
        } else {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    parseWithWorker(true);
  });

  onProgress?.({
    rowsParsed: dataRowCounter,
    rowsUploaded,
    chunksSent,
    bytesPercent: 100,
  });

  return {
    headers,
    totalRowsParsed: dataRowCounter,
    totalRowsUploaded: rowsUploaded,
    parseErrors,
  };
}
