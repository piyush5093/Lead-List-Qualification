import type {
  CampaignStats,
  CampaignStatus,
  ColumnMapping,
  IcpSegment,
  LeadStatus,
  PipelineStage,
} from "@/db/schema";

export interface CampaignDetail {
  id: string;
  name: string;
  status: CampaignStatus;
  stage: PipelineStage;
  icpFilename: string | null;
  icpSize: number | null;
  icpText: string | null;
  csvFilename: string | null;
  csvSize: number | null;
  detectedHeaders: string[];
  columnMapping: ColumnMapping;
  totalRowsReceived: number;
  icpSummary: string | null;
  icpSegments: IcpSegment[];
  companyFitPrompt: string | null;
  titleFitPrompt: string | null;
  originalCompanyFitPrompt: string | null;
  originalTitleFitPrompt: string | null;
  promptsStale: boolean;
  usedCompanyFitPrompt: string | null;
  usedTitleFitPrompt: string | null;
  stats: CampaignStats | null;
  stageDone: number;
  stageTotal: number;
  pauseRequested: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface CampaignResponse {
  campaign: CampaignDetail;
  stats: CampaignStats;
  progressPercent: number;
}

export interface LeadItem {
  id: number;
  rowNumber: number;
  email: string;
  firstName: string;
  rawFirstName: string;
  lastName: string;
  jobTitle: string;
  companyName: string;
  rawCompanyName: string;
  companyDomain: string;
  companyFit: "fit" | "no_fit" | null;
  companyFitReason: string | null;
  matchedSegment: string | null;
  titleFit: "fit" | "no_fit" | null;
  titleFitReason: string | null;
  status: LeadStatus;
  dropReason: string | null;
}
