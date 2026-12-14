import { pgTable, serial, text, integer, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const neuroEvaluationsTable = pgTable("neuro_evaluations", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  paperUrl: text("paper_url"),
  pdfFilename: text("pdf_filename"),
  extractedText: text("extracted_text"),
  status: text("status").notNull().default("pending"), // pending | analyzing | complete | error

  // 7-dimension neuro rubric scores (0-100 normalized)
  overallScore: real("overall_score"),
  // Dim 1: Data & Stimulus Disclosure (weight 0.15)
  dataStimulusScore: real("data_stimulus_score"),
  // Dim 2: Dataset/Model Resolvability (weight 0.12)
  modelResolvabilityScore: real("model_resolvability_score"),
  // Dim 3: Simulator & Code Availability (weight 0.12)
  simulatorCodeScore: real("simulator_code_score"),
  // Dim 4: Model-to-Code Traceability (weight 0.15)
  modelTraceabilityScore: real("model_traceability_score"),
  // Dim 5: Neural Model Spec Clarity (weight 0.14)
  modelSpecScore: real("model_spec_score"),
  // Dim 6: Reproducibility Package Quality (weight 0.07)
  reproPackageScore: real("repro_package_score"),
  // Dim 7: Neural-Coding / Information-Theoretic Rigor (weight 0.25)
  neuralCodingScore: real("neural_coding_score"),

  // Rubric version that produced the scores above (e.g. "0.1.0").
  rubricVersion: text("rubric_version"),

  summary: text("summary"),
  dataSourcesFound: integer("data_sources_found"),
  datasetsFound: integer("datasets_found"),
  citationsFound: integer("citations_found"),
  findings: text("findings"),
  gaps: text("gaps"),
  recommendations: text("recommendations"),

  // Structured evidence from multi-agent pipeline
  accessions: text("accessions"),       // JSON: ResolvedAccession[]
  evidenceItems: text("evidence_items"), // JSON: EvidenceItem[]
  codeRepoUrl: text("code_repo_url"),   // Detected code repository URL
  // Structured single-neuron Model Sheet (JSON: ModelSheet) — populated only when
  // the paper builds/uses a morphologically-detailed neuron model.
  modelSheet: text("model_sheet"),
  // Structured Recording & Metrics Sheet (JSON: RecordingMetricsSheet) — recording
  // specificity (electrodes/units/region), per-neuron stats, computation metrics.
  recordingMetrics: text("recording_metrics"),
  // Structured biohybrid/wetware Source-Data Sheet (JSON: SourceDataSheet) — MEA
  // electrode disambiguation, cell source, cultures; null for pure simulation papers.
  sourceData: text("source_data"),

  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertNeuroEvaluationSchema = createInsertSchema(neuroEvaluationsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertNeuroEvaluation = z.infer<typeof insertNeuroEvaluationSchema>;
export type NeuroEvaluation = typeof neuroEvaluationsTable.$inferSelect;
