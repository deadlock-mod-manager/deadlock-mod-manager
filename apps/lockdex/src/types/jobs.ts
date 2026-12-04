export interface BaseJobData {
  metadata?: Record<string, unknown>;
}

export enum JobStatus {
  Pending = "pending",
  Processing = "processing",
  Completed = "completed",
  Failed = "failed",
}

export interface ModFileProcessingJobData extends BaseJobData {
  provider: "gamebanana";
  submissionType: "mod" | "sound";
  submissionId: string;
  fileId: string;
  upstreamUpdatedAt: string;
  url: string;
  file: string;
  size: number;
}

export interface SourceArtifactJobData extends BaseJobData {
  /** `source_directory_artifact` row ID */
  artifactId: string;
}

export interface SourceArtifactBackfillJobData extends BaseJobData {
  timestamp?: string;
}

export interface CronJobData extends BaseJobData {
  cronPattern?: string;
  timezone?: string;
  endDate?: Date;
  limit?: number;
  jobData: Record<string, unknown>;
}

export interface TempCleanupJobData extends BaseJobData {
  timestamp?: string;
}

export interface IngestionBackfillJobData extends BaseJobData {
  timestamp?: string;
}
