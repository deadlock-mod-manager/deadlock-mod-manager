import { ModFileProcessingQueue } from "@/queues/mod-file-processing-queue";
import { SourceArtifactQueue } from "@/queues/source-artifact-queue";

export const modFileProcessingQueue = new ModFileProcessingQueue();
export const sourceArtifactQueue = new SourceArtifactQueue();
